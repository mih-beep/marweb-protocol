/**
 * The peers the user invited: who they are, what is exchanged with each, and the
 * sealed protocol between the two machines. No directory and no profile: an
 * identifier passed by hand, and the consent of both. See docs/PEERING.md.
 */
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PEER_ADDRESS } from './announce.js';
import type { PageEntry, PageInput } from './format.js';
import {
  fingerprintOf, loadIdentity, MAX_ADDRESSES, open, readIdentifier, seal, writeIdentifier, type Identity, type PublicIdentity,
} from './identity.js';
import { createClient, FetchError, type ClientOptions } from './net.js';
import type { SitemapEntry } from './sitemap.js';
import { FROM_PEER, PEER_PATH, takePages, type CheckedHolder, type RemoteHolder } from './swarm.js';
import { sourceCheck, verifyHolder, type Holder } from './verify-copy.js';

export const PRIVATE_PATH = `${PEER_PATH}/private`;
export const PENDING_MAX = 50;
/** An unanswered request, and the notice of a revocation, are not kept forever. */
const KEPT_MS = 30 * 86_400_000;
/** How far a message may be dated from my clock. */
const SKEW_MS = 10 * 60_000;
/** A page is taken from an invited peer only if that peer read it this recently. */
const FRESH_MS = 7 * 86_400_000;
const ADDRESSES_KEPT = 5;
const HOLDERS = 3;
const SITES_PER_PEER = 200;
const LABEL_LENGTH = 60;
const REPLY_BYTES = 64 * 1024;
const INDEX_BYTES = 16 * 2 ** 20;
const PAGE_BYTES = 2 * 2 ** 20;
const COPY_BYTES = 256 * 2 ** 20;
const COPY_TIMEOUT_MS = 10 * 60_000;

/**
 * `invited`: I gave my agreement and wait for theirs. `asked`: they wait for
 * mine. `revoked`: I ended it and they do not know yet. `ended`: they did.
 */
export type FriendStatus = 'invited' | 'asked' | 'refused' | 'trusted' | 'revoked' | 'ended';

export interface Friend {
  /** Fingerprint of both public keys. */
  peerId: string;
  signKey: string;
  boxKey: string;
  /** A note the user writes for themselves. Never sent. */
  label: string;
  status: FriendStatus;
  since: string;
  acceptedAt: string | null;
  lastSeen: string | null;
  /** `direct`: typed by the user or seen arriving, so it may be on the local network. */
  addresses: { address: string; direct: boolean }[];
  /** Sites I share with this peer, and sites it shares with me. */
  mine: string[];
  theirs: string[];
  /** Time of the last message taken from this peer, and of the last one sent to it. */
  heard: number;
  sent: number;
}

export class FriendError extends Error {
  constructor(
    readonly code: 'bad_identifier' | 'own_identifier' | 'unknown_peer',
    message: string = code,
  ) {
    super(message);
    this.name = 'FriendError';
  }
}

export interface FriendsOptions {
  dir: string;
  enabled: () => boolean;
  /** Where this machine can be reached, best first. */
  addresses: () => string[];
  /** The copy of a site that may be served, or null. */
  copyOf: (sitemapUrl: string) => { file: string; holder: () => Holder } | null;
  network?: Omit<ClientOptions, 'signal'>;
  now: () => Date;
}

const siteList = (value: unknown): string[] =>
  Array.isArray(value)
    ? [...new Set(value.filter((v): v is string => typeof v === 'string' && v.length <= 2048))].slice(0, SITES_PER_PEER)
    : [];

const label = (value: string): string => value.replace(/\s+/g, ' ').trim().slice(0, LABEL_LENGTH);

export class Friends {
  private friends: Friend[] = [];
  private identity: Identity | null = null;
  /** Messages to one peer go one after the other: their times must grow. */
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(private readonly options: FriendsOptions) {
    this.load();
  }

  list(): Friend[] {
    this.prune();
    return structuredClone(this.friends);
  }

  /** Null while this machine has no address to give. */
  identifier(): { identifier: string; peerId: string; addresses: string[] } | null {
    const addresses = this.options.addresses().slice(0, MAX_ADDRESSES);
    if (addresses.length === 0) return null;
    const me = this.me();
    return { identifier: writeIdentifier(me, addresses), peerId: fingerprintOf(me), addresses };
  }

  /** Pasting an identifier is agreeing: the other side still has to. */
  invite(identifier: string, note = ''): Friend {
    const invitation = readIdentifier(identifier);
    if (!invitation) throw new FriendError('bad_identifier', 'not a whole MARWEB identifier');
    if (invitation.sign === this.me().sign) throw new FriendError('own_identifier', 'this is your own identifier');
    const peerId = fingerprintOf(invitation);
    let friend = this.friends.find((f) => f.peerId === peerId);
    if (!friend) this.friends.push((friend = this.blank(invitation, 'invited')));
    else if (friend.status === 'asked' || friend.status === 'refused') this.become(friend, 'trusted');
    else if (friend.status === 'ended' || friend.status === 'revoked') this.become(friend, 'invited');
    const typed = invitation.addresses.map((address) => ({ address, direct: true }));
    friend.addresses = [...typed, ...friend.addresses.filter((a) => !invitation.addresses.includes(a.address))].slice(0, ADDRESSES_KEPT);
    if (label(note)) friend.label = label(note);
    this.save();
    return structuredClone(friend);
  }

  accept(peerId: string): void {
    const friend = this.find(peerId);
    if (friend.status !== 'asked' && friend.status !== 'refused') return;
    this.become(friend, 'trusted');
    this.save();
  }

  /** The other side is not told: it keeps waiting. */
  refuse(peerId: string): void {
    const friend = this.find(peerId);
    if (friend.status !== 'asked') return;
    this.become(friend, 'refused');
    this.save();
  }

  /** Stops the exchange at once. The other side learns it when the two machines next meet. */
  revoke(peerId: string): void {
    const friend = this.find(peerId);
    if (friend.status !== 'trusted' && friend.status !== 'invited') return;
    this.become(friend, 'revoked');
    this.save();
  }

  /** Takes a closed entry off the list. */
  forget(peerId: string): void {
    const friend = this.find(peerId);
    if (friend.status !== 'ended' && friend.status !== 'refused') return;
    this.friends = this.friends.filter((f) => f !== friend);
    this.save();
  }

  rename(peerId: string, note: string): void {
    this.find(peerId).label = label(note);
    this.save();
  }

  /** The sites I share with this peer, all of them at once. */
  share(peerId: string, sitemapUrls: readonly string[]): void {
    const friend = this.find(peerId);
    if (friend.status !== 'trusted') return;
    friend.mine = siteList(sitemapUrls);
    this.save();
  }

  /** A site that is no longer followed is no longer offered to anyone. */
  drop(sitemapUrl: string): void {
    let changed = false;
    for (const friend of this.friends) {
      if (!friend.mine.includes(sitemapUrl)) continue;
      friend.mine = friend.mine.filter((s) => s !== sitemapUrl);
      changed = true;
    }
    if (changed) this.save();
  }

  /** The peers with whom this site is exchanged: both ticked it. */
  exchanged(sitemapUrl: string): Friend[] {
    if (!this.options.enabled()) return [];
    return this.friends.filter((f) => f.status === 'trusted' && f.mine.includes(sitemapUrl) && f.theirs.includes(sitemapUrl));
  }

  /** Tells every peer what is pending and learns its answer. Peers that are away are tried again later. */
  async syncAll(signal?: AbortSignal): Promise<void> {
    this.prune();
    await Promise.all(this.friends.map((f) => this.sync(f.peerId, signal)));
  }

  /** True when the peer answered. */
  sync(peerId: string, signal?: AbortSignal): Promise<boolean> {
    return this.inTurn(peerId, async () => {
      const friend = this.friends.find((f) => f.peerId === peerId);
      if (!friend || !this.options.enabled()) return false;
      const { status } = friend;
      const type = status === 'invited' ? 'invite' : status === 'trusted' ? 'sync' : status === 'revoked' ? 'revoke' : null;
      if (!type) return false;
      let answer: { state?: string; sites?: unknown; addresses?: unknown };
      try {
        const body = { addresses: this.options.addresses(), ...(type === 'sync' ? { sites: friend.mine } : {}) };
        answer = JSON.parse((await this.post(friend, type, body, { signal })).toString('utf8')) as typeof answer;
      } catch {
        return false; // away, or unreachable from here: the normal case
      }
      // The user may have changed their mind while the peer was answering.
      if (friend.status !== status || !this.friends.includes(friend)) return true;
      friend.lastSeen = this.options.now().toISOString();
      if (type === 'revoke') this.friends = this.friends.filter((f) => f !== friend);
      else if (answer.state === 'trusted') {
        if (friend.status === 'invited') this.become(friend, 'trusted');
        friend.theirs = siteList(answer.sites);
        this.learn(friend, answer.addresses, null);
      } else if ((answer.state === 'revoked' || answer.state === 'unknown') && friend.status === 'trusted') {
        this.become(friend, 'ended');
      }
      this.save();
      return true;
    });
  }

  /**
   * A message from the network. Returns the sealed answer, or null when it was
   * not for this machine, is too old or was already taken.
   */
  async receive(envelope: unknown, source: string): Promise<Buffer | null> {
    if (!this.options.enabled()) return null;
    const opened = open(this.me(), envelope);
    if (!opened) return null;
    const { letter, reply } = opened;
    const now = this.options.now();
    if (Math.abs(now.getTime() - letter.time) > SKEW_MS) return null;
    const say = (value: object): Buffer => reply.seal(Buffer.from(JSON.stringify(value)));
    const body = (typeof letter.body === 'object' && letter.body !== null ? letter.body : {}) as Record<string, unknown>;

    const peerId = fingerprintOf(letter.from);
    let friend = this.friends.find((f) => f.peerId === peerId);
    if (!friend) {
      if (letter.type !== 'invite') return say({ state: 'unknown' });
      this.prune();
      if (this.friends.filter((f) => f.status === 'asked').length >= PENDING_MAX) return say({ state: 'pending' });
      friend = this.blank(letter.from, 'asked');
      Object.assign(friend, { heard: letter.time, lastSeen: now.toISOString() });
      this.learn(friend, body['addresses'], source);
      this.friends.push(friend);
      this.save();
      return say({ state: 'pending' });
    }
    if (letter.time <= friend.heard) return null;
    friend.heard = letter.time;
    friend.lastSeen = now.toISOString();
    this.learn(friend, body['addresses'], source);

    const agreed = (): Buffer => {
      if (friend.status === 'invited') this.become(friend, 'trusted');
      this.save();
      return say({ state: 'trusted', sites: friend.mine, addresses: this.options.addresses() });
    };

    if (letter.type === 'invite') {
      if (friend.status === 'invited' || friend.status === 'trusted') return agreed();
      // It ended, and they ask again: my agreement is needed again.
      if (friend.status === 'revoked' || friend.status === 'ended') this.become(friend, 'asked');
      this.save();
      return say({ state: 'pending' });
    }
    if (letter.type === 'sync') {
      if (friend.status === 'invited' || friend.status === 'trusted') {
        friend.theirs = siteList(body['sites']);
        return agreed();
      }
      const state = friend.status === 'revoked' ? 'revoked' : friend.status === 'ended' ? 'unknown' : 'pending';
      if (friend.status === 'revoked') this.friends = this.friends.filter((f) => f !== friend);
      this.save();
      return say({ state });
    }
    if (letter.type === 'revoke') {
      if (friend.status === 'trusted' || friend.status === 'invited') this.become(friend, 'ended');
      // A request taken back, or both ends closed: nothing is left to keep.
      else if (friend.status === 'asked' || friend.status === 'revoked') this.friends = this.friends.filter((f) => f !== friend);
      this.save();
      return say({ state: 'unknown' });
    }

    // What follows reads a copy. It needs the agreement of both, for this very site.
    this.save();
    const site = typeof body['site'] === 'string' ? body['site'] : '';
    const shared = friend.status === 'trusted' && friend.mine.includes(site) && friend.theirs.includes(site);
    const copy = shared ? this.options.copyOf(site) : null;
    if (!copy) return say({ error: 'not_shared' });
    if (letter.type === 'index') {
      const { manifest, history } = await copy.holder().index();
      return say({ manifest: Buffer.from(manifest).toString('base64'), history: Buffer.from(history).toString('base64') });
    }
    if (letter.type === 'page') {
      const page = await copy.holder().page(String(body['url'] ?? ''));
      return say(page ? { page: Buffer.from(page.bytes).toString('base64'), proof: page.proof } : { error: 'no_page' });
    }
    if (letter.type === 'copy') return reply.seal(readFileSync(copy.file));
    return say({ error: 'unknown_type' });
  }

  /**
   * Pages of this site that invited peers can give, after the same check as for
   * any peer. Only pages a peer read itself, and recently: otherwise two machines
   * could pass a page back and forth while nobody reads the site.
   */
  async collect(sitemapUrl: string, entries: readonly SitemapEntry[], signal?: AbortSignal): Promise<Map<string, PageInput>> {
    const pages = new Map<string, PageInput>();
    const friends = this.exchanged(sitemapUrl).slice(0, HOLDERS);
    if (friends.length === 0) return pages;
    const source = sourceCheck({ ...this.options.network, signal });
    const sitemap = new Map(entries.map((e) => [e.url, e.lastmod]));
    const checked: CheckedHolder[] = [];
    try {
      for (const { peerId } of friends) {
        const holder = this.holderFor(peerId, sitemapUrl, signal);
        const verdict = await verifyHolder({ holder, sitemapUrl, sitemap, source: source.check });
        if (verdict.ok) checked.push({ peerId, holder, ...verdict });
        else if (signal?.aborted) throw new FetchError('aborted', 'stopped');
      }
      const now = this.options.now().getTime();
      await takePages({
        dir: this.options.dir, sitemapUrl, checked, pages, signal,
        accept: (theirs: PageEntry, mine) => {
          const read = Date.parse(theirs.fetchedAt);
          // A date ahead of my clock would win over every reading of my own.
          return !theirs.flags.includes(FROM_PEER) && now - read < FRESH_MS && read - now < SKEW_MS &&
            (!mine || read > Date.parse(mine.fetchedAt));
        },
      });
    } finally {
      source.close();
    }
    return pages;
  }

  // --- internals -----------------------------------------------------------------------------------------------------

  private me(): Identity {
    return (this.identity ??= loadIdentity(this.options.dir));
  }

  private find(peerId: string): Friend {
    const friend = this.friends.find((f) => f.peerId === peerId);
    if (!friend) throw new FriendError('unknown_peer', 'unknown peer');
    return friend;
  }

  private blank(who: PublicIdentity, status: FriendStatus): Friend {
    return {
      peerId: fingerprintOf(who), signKey: who.sign, boxKey: who.box, label: '', status, since: this.options.now().toISOString(),
      acceptedAt: null, lastSeen: null, addresses: [], mine: [], theirs: [], heard: 0, sent: 0,
    };
  }

  private become(friend: Friend, status: FriendStatus): void {
    const at = this.options.now().toISOString();
    friend.status = status;
    friend.since = at;
    if (status === 'trusted') friend.acceptedAt = at;
    else Object.assign(friend, { mine: [], theirs: [], acceptedAt: null });
  }

  /** Addresses a message carries. One announced by the peer is only ever tried if it is public. */
  private learn(friend: Friend, announced: unknown, source: string | null): void {
    const list = (Array.isArray(announced) ? announced : [])
      .filter((a): a is string => typeof a === 'string' && PEER_ADDRESS.test(a))
      .slice(0, MAX_ADDRESSES);
    const port = /:(\d+)$/.exec(list[0] ?? '')?.[1];
    const next = new Map<string, boolean>();
    if (source && port) next.set(`${source}:${port}`, true);
    for (const { address, direct } of friend.addresses) if (direct) next.set(address, true);
    for (const address of list) if (!next.has(address)) next.set(address, false);
    if (next.size > 0) friend.addresses = [...next].slice(0, ADDRESSES_KEPT).map(([address, direct]) => ({ address, direct }));
  }

  private async post(
    friend: Friend,
    type: string,
    body: object,
    options: { maxBytes?: number; timeoutMs?: number; signal?: AbortSignal } = {},
  ): Promise<Buffer> {
    const ordered = [...friend.addresses].sort((a, b) => Number(b.direct) - Number(a.direct));
    for (const { address, direct } of ordered) {
      // A new time at each try: a message that arrived without its answer must not make the next one a replay.
      friend.sent = Math.max(this.options.now().getTime(), friend.sent + 1);
      this.save();
      const { envelope, reply } = seal(this.me(), { sign: friend.signKey, box: friend.boxKey }, { time: friend.sent, type, body });
      const client = createClient({
        timeoutMs: 10_000,
        ...this.options.network,
        minDelayMs: 0,
        attempts: 1,
        signal: options.signal,
        ...(direct ? { allowAddress: () => true } : {}),
      });
      try {
        const answer = await client.get(`http://${address}${PRIVATE_PATH}`, {
          maxBytes: options.maxBytes ?? REPLY_BYTES,
          timeoutMs: options.timeoutMs,
          post: Buffer.from(JSON.stringify(envelope)),
          refuseRedirect: () => 'redirect',
        });
        if (answer.status === 200) return reply.open(answer.body);
      } catch {
        if (options.signal?.aborted) throw new FetchError('aborted', 'stopped');
      } finally {
        client.close();
      }
    }
    throw new Error('the peer cannot be reached');
  }

  /** An invited peer, seen as any holder of a copy, through the sealed channel. */
  private holderFor(peerId: string, sitemapUrl: string, signal?: AbortSignal): RemoteHolder {
    const ask = (type: string, body: object, maxBytes: number, timeoutMs?: number): Promise<Buffer> =>
      this.inTurn(peerId, () =>
        this.post(this.find(peerId), type, { ...body, site: sitemapUrl }, { maxBytes, timeoutMs, signal }),
      );
    const json = async (type: string, body: object, maxBytes: number): Promise<Record<string, unknown>> =>
      JSON.parse((await ask(type, body, maxBytes)).toString('utf8')) as Record<string, unknown>;
    return {
      async index() {
        const { manifest, history } = await json('index', {}, INDEX_BYTES);
        if (typeof manifest !== 'string' || typeof history !== 'string') throw new Error('no index');
        return { manifest: Buffer.from(manifest, 'base64'), history: Buffer.from(history, 'base64') };
      },
      async page(url) {
        const answer = await json('page', { url }, PAGE_BYTES);
        if (typeof answer['page'] !== 'string') return null;
        return { bytes: Buffer.from(answer['page'], 'base64'), proof: answer['proof'] as never };
      },
      copy: () => ask('copy', {}, COPY_BYTES, COPY_TIMEOUT_MS),
    };
  }

  private inTurn<T>(peerId: string, job: () => Promise<T>): Promise<T> {
    const next = (this.queues.get(peerId) ?? Promise.resolve()).then(job);
    this.queues.set(peerId, next.catch(() => {}));
    return next;
  }

  private prune(): void {
    const now = this.options.now().getTime();
    const stale = (f: Friend): boolean => (f.status === 'asked' || f.status === 'revoked') && now - Date.parse(f.since) >= KEPT_MS;
    if (!this.friends.some(stale)) return;
    this.friends = this.friends.filter((f) => !stale(f));
    this.save();
  }

  private load(): void {
    try {
      const { peers } = JSON.parse(readFileSync(join(this.options.dir, 'peers.json'), 'utf8')) as { peers?: Friend[] };
      if (Array.isArray(peers)) this.friends = peers;
    } catch {
      // Nobody invited yet, or a damaged file.
    }
  }

  private save(): void {
    const file = join(this.options.dir, 'peers.json');
    writeFileSync(`${file}.tmp`, JSON.stringify({ version: 1, peers: this.friends }, null, 1), { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
  }
}
