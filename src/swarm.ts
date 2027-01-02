/**
 * The peers of this machine, for the sites it shares: what they announce, what
 * they were checked to hold, and what can be taken from them. Simple gossip, no
 * DHT. Nothing is sent about a site that is not shared. See docs/CRAWLER.md, § 6.
 */
import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { announceSite, NO_COPY, PEER_ADDRESS, readAnnouncement, type SiteAnnouncement } from './announce.js';
import { duty, EXCLUSION_MS, SEEN_MS, type Duty } from './decision.js';
import { CLEANER_VERSION, isInjection } from './extract.js';
import { encodePage, readMarweb, siteIdOf, type Checkpoint, type Marweb, type PageEntry, type PageInput } from './format.js';
import { createClient, FetchError, type Client, type ClientOptions } from './net.js';
import { peerIdOf, publicKeyOf } from './signature.js';
import type { SitemapEntry } from './sitemap.js';
import { heldPages, pagesOf, siteFile, siteKey } from './store.js';
import { divergentUrls, holderOf, RECHECK_LIMIT, sourceCheck, verifyHolder, type Holder } from './verify-copy.js';

export const PEER_PATH = '/marweb/p2p/v1';
/** Carries the announcement of the peer that asks: it shares what it wants to receive. */
export const ANNOUNCEMENT_HEADER = 'x-marweb-announcement';
/** Marks a page that was not read at the source by this machine. */
export const FROM_PEER = 'from-peer';

const GOSSIP_MAX = 200;
const KNOWN_MAX = 2000;
/** A machine shares 50 sites at most. */
const PER_ADDRESS = 50;
const RANDOM_PARTNERS = 3;
const HOLDERS_CHECKED = 3;
const HOLDERS_TRIED = 6;
const GOSSIP_BYTES = 512 * 1024;
const INDEX_BYTES = 16 * 2 ** 20;
const PAGE_BYTES = 2 * 2 ** 20;
const COPY_BYTES = 256 * 2 ** 20;
const COPY_TIMEOUT_MS = 10 * 60_000;
const COPIES_CACHED = 2;
/** Flags of the cleaner; anything else a peer adds to a page is dropped. */
const KEPT_FLAGS = new Set(['hidden-text', 'injection-removed']);
const FIELDS = [
  'publicKey', 'address', 'time', 'sitemapUrl', 'cap', 'head', 'merkleRoot', 'createdAt', 'signature',
] as const;

export interface SwarmOptions {
  dir: string;
  /** The sites whose sharing is on, with the number of pages this machine keeps of each. */
  shared: () => { sitemapUrl: string; cap: number }[];
  /** First contacts, typed by the user. */
  contacts: () => readonly string[];
  /** The address the user typed for this machine, or ''. */
  address: () => string;
  /** The port peers can call, or null while nothing listens. */
  port: () => number | null;
  /** Ask the peers what they announce even while nothing is shared: adoption needs it. */
  curious?: () => boolean;
  network?: Omit<ClientOptions, 'signal'>;
  now: () => Date;
}

/** What the peers can do for one reading. */
export interface Offer {
  rank: number;
  role: Duty['role'];
  waitMs: number;
  /** URLs of the selection that a checked holder serves. */
  served: Set<string>;
  /** Pages taken from checked holders. Empty when this machine reads the source. */
  pages: Map<string, PageInput>;
}

/** A holder whose index and sample passed the check. */
export interface CheckedHolder {
  peerId: string;
  holder: RemoteHolder;
  urls: Set<string>;
  root: string;
  entries: PageEntry[];
}

interface Checked extends CheckedHolder {
  client: Client;
}

export type RemoteHolder = Holder & { copy(): Promise<Buffer> };

/**
 * Downloads the checked copies and keeps the pages that match: same root as
 * checked, same cleaner, nothing the injection filter would remove.
 */
export async function takePages<T extends CheckedHolder>(input: {
  dir: string;
  sitemapUrl: string;
  checked: readonly T[];
  /** Receives the pages. */
  pages: Map<string, PageInput>;
  signal?: AbortSignal;
  /** Which pages of a holder are wanted at all. */
  accept?: (theirs: PageEntry, mine: PageInput | undefined) => boolean;
  failed?: (holder: T) => void;
}): Promise<void> {
  const { checked, pages, sitemapUrl, signal } = input;
  const divergent = new Set<string>();
  checked.forEach((a, i) => {
    for (const b of checked.slice(i + 1)) for (const url of divergentUrls(a.entries, b.entries)) divergent.add(url);
  });
  // Where two copies disagree, the source decides.
  const recheck = new Set([...divergent].slice(0, RECHECK_LIMIT));
  const mine = heldPages(input.dir, sitemapUrl);
  for (const source of checked) {
    const { holder, urls, root, entries } = source;
    const theirs = new Map(entries.map((e) => [e.url, e]));
    const wanted = [...urls].filter((url) => {
      if (pages.has(url) || recheck.has(url)) return false;
      const held = mine?.get(url);
      const entry = theirs.get(url)!;
      if (input.accept && !input.accept(entry, held)) return false;
      if (!held || encodePage(held).hash !== entry.hash) return true;
      pages.set(url, { ...held, lastmod: entry.lastmod }); // already here: nothing to download
      return false;
    });
    if (wanted.length === 0) continue;
    try {
      const copy: Marweb = readMarweb(await holder.copy());
      const head = copy.checkpoints.at(-1)!;
      if (copy.manifest.sitemapUrl !== sitemapUrl || head.merkleRoot !== root) throw new Error('not the checked copy');
      if (head.cleanerVersion !== CLEANER_VERSION) continue;
      const held = pagesOf(copy);
      for (const url of wanted) {
        const page = held.get(url);
        if (!page || isInjection(page.title) || page.blocks.some(([, text]) => isInjection(text))) continue;
        pages.set(url, {
          ...page,
          // The peer's validators are not trusted: my next request for this page is a full one.
          etag: null,
          httpLastModified: null,
          flags: [...(page.flags ?? []).filter((f) => KEPT_FLAGS.has(f)), FROM_PEER],
        });
      }
    } catch {
      if (signal?.aborted) throw new FetchError('aborted', 'stopped');
      input.failed?.(source);
    }
  }
}

const shuffled = <T>(items: readonly T[]): T[] =>
  items.map((item) => [Math.random(), item] as const).sort(([a], [b]) => a - b).map(([, item]) => item);

/** One peer, asked over HTTP for one site. */
export function remoteHolder(client: Client, address: string, siteId: string, mine: SiteAnnouncement): RemoteHolder {
  const get = async (path: string, maxBytes: number, timeoutMs?: number): Promise<Buffer> => {
    const reply = await client.get(`http://${address}${PEER_PATH}/sites/${siteId}/${path}`, {
      maxBytes,
      timeoutMs,
      headers: { [ANNOUNCEMENT_HEADER]: Buffer.from(JSON.stringify(mine)).toString('base64url') },
      refuseRedirect: () => 'redirect',
    });
    if (reply.status !== 200) throw new Error(`the peer answered ${reply.status}`);
    return reply.body;
  };
  return {
    async index() {
      const { manifest, history } = JSON.parse((await get('index', INDEX_BYTES)).toString('utf8')) as Record<string, string>;
      return { manifest: Buffer.from(manifest!, 'base64'), history: Buffer.from(history!, 'base64') };
    },
    async page(url) {
      const reply = JSON.parse((await get(`page?url=${encodeURIComponent(url)}`, PAGE_BYTES)).toString('utf8'));
      return { bytes: Buffer.from(reply.page, 'base64'), proof: reply.proof };
    },
    copy: () => get('copy', COPY_BYTES, COPY_TIMEOUT_MS),
  };
}

export class Swarm {
  private readonly known = new Map<string, SiteAnnouncement>();
  private readonly excluded = new Map<string, number>();
  private readonly heads = new Map<string, { mtimeMs: number; head: Checkpoint }>();
  private readonly copies = new Map<string, { mtimeMs: number; holder: Holder }>();
  /** My address as a first contact saw it, and as peers reached it: the first one wins. */
  private seenAs: string | null = null;
  private reached: string | null = null;

  constructor(private readonly options: SwarmOptions) {
    this.load();
  }

  /** host:port under which others can reach this machine, once it is known. */
  address(): string | null {
    const typed = this.options.address();
    if (typed) return typed;
    const port = this.options.port();
    const host = this.seenAs ?? this.reached;
    return host && port ? `${host}:${port}` : null;
  }

  /** The local end of a connection from a peer: how the first machine of a group learns its own address. */
  reachedAt(host: string): void {
    if (PEER_ADDRESS.test(`${host}:1`)) this.reached = host;
  }

  /** Announcements of others currently held. */
  get size(): number {
    return this.known.size;
  }

  /** One signed announcement per shared site, each with the key of its site. */
  private own(): SiteAnnouncement[] {
    return this.options.shared().flatMap((site) => this.announcementFor(site.sitemapUrl, site.cap) ?? []);
  }

  announcementFor(sitemapUrl: string, cap: number): SiteAnnouncement | null {
    const address = this.address();
    if (!address) return null;
    const head = this.headOf(sitemapUrl);
    const time = this.options.now().toISOString();
    return announceSite(
      {
        address, time, sitemapUrl, cap,
        head: head?.hash ?? NO_COPY, merkleRoot: head?.merkleRoot ?? NO_COPY, createdAt: head?.createdAt ?? time,
      },
      siteKey(this.options.dir, sitemapUrl),
    );
  }

  /** What to tell a peer: my shared sites, mixed with a sample of what others announced. */
  reply(): SiteAnnouncement[] {
    const own = this.own();
    return shuffled([...own, ...shuffled([...this.known.values()]).slice(0, GOSSIP_MAX - own.length)]);
  }

  /** Keeps what is validly signed and recent. It comes from strangers. */
  receive(list: unknown): void {
    if (!Array.isArray(list)) return;
    const now = this.options.now();
    const mine = new Set(this.options.shared().map((site) => this.publicKey(site.sitemapUrl)));
    for (const value of list.slice(0, GOSSIP_MAX) as SiteAnnouncement[]) {
      if (!readAnnouncement(value, now)) continue;
      // Only the signed fields are kept and passed on.
      const announcement = Object.fromEntries(FIELDS.map((field) => [field, value[field]])) as SiteAnnouncement;
      if (mine.has(announcement.publicKey)) continue;
      const key = `${announcement.publicKey} ${announcement.sitemapUrl}`;
      const held = this.known.get(key);
      if (held && Date.parse(held.time) > Date.parse(announcement.time)) continue;
      if (!held && [...this.known.values()].filter((a) => a.address === announcement.address).length >= PER_ADDRESS) continue;
      this.known.set(key, announcement);
    }
    this.prune();
  }

  /**
   * One push and pull with each first contact and a few peers met through them.
   * Returns how many answered.
   */
  async gossip(signal?: AbortSignal): Promise<number> {
    if (this.options.shared().length === 0 && !this.options.curious?.()) return 0;
    let answered = 0;
    const contacts = [...this.options.contacts()];
    const met = new Set([...this.known.values()].map((a) => a.address));
    for (const address of [...contacts, this.address()]) if (address) met.delete(address);

    const exchange = async (address: string): Promise<void> => {
      const client = this.clientFor(address, signal);
      try {
        const reply = await client.get(`http://${address}${PEER_PATH}/gossip`, {
          maxBytes: GOSSIP_BYTES,
          post: Buffer.from(JSON.stringify({ announcements: this.reply() })),
          refuseRedirect: () => 'redirect',
        });
        if (reply.status !== 200) return;
        answered++;
        const body = JSON.parse(reply.body.toString('utf8')) as { announcements?: unknown; seenAs?: unknown };
        this.receive(body.announcements);
        // Only a contact the user chose is believed about our own address.
        if (contacts.includes(address) && typeof body.seenAs === 'string' && PEER_ADDRESS.test(`${body.seenAs}:1`)) {
          this.seenAs = body.seenAs;
        }
      } catch {
        // A peer that is away is the normal case.
      } finally {
        client.close();
      }
    };

    const nameless = this.address() === null;
    await Promise.all([...contacts, ...shuffled([...met]).slice(0, RANDOM_PARTNERS)].map(exchange));
    // The first exchange taught us our address: now we can announce.
    if (nameless && this.address() !== null) await Promise.all(contacts.map(exchange));
    this.save();
    return answered;
  }

  /**
   * Asks the holders of a site what they can prove, and says whether this
   * machine reads the source or takes the pages from them.
   */
  async collect(
    sitemapUrl: string,
    entries: readonly SitemapEntry[],
    options: { cap: number; download: boolean; signal?: AbortSignal },
  ): Promise<Offer> {
    const stopIfAsked = (): void => {
      if (options.signal?.aborted) throw new FetchError('aborted', 'stopped');
    };
    await this.gossip(options.signal);
    stopIfAsked();

    const now = this.options.now();
    const siteId = siteIdOf(sitemapUrl);
    const self = peerIdOf(this.publicKey(sitemapUrl));
    const peers = [...this.known.values()].flatMap((a) => {
      const peer = a.sitemapUrl === sitemapUrl ? readAnnouncement(a, now) : null;
      // An old announcement of mine can come back through others.
      return peer && peer.peerId !== self ? [{ ...peer, address: a.address, hasCopy: a.head !== NO_COPY }] : [];
    });
    const excluded = new Map(peers.map((p) => [p.peerId, this.excluded.get(`${siteId} ${p.peerId}`) ?? 0]));
    const turn = duty({
      siteId,
      self: { peerId: self, cap: options.cap },
      peers,
      now,
      excluded,
    });
    const offer: Offer = { rank: turn.rank, role: turn.role, waitMs: turn.waitMs, served: new Set(), pages: new Map() };

    const place = (peerId: string): number => {
      const at = turn.eligible.indexOf(peerId);
      return at < 0 ? turn.eligible.length : at;
    };
    const holders = peers
      .filter((p) => p.hasCopy && excluded.get(p.peerId)! <= now.getTime())
      .sort((a, b) => place(a.peerId) - place(b.peerId));
    const mine = this.announcementFor(sitemapUrl, options.cap);
    if (!mine || holders.length === 0) return offer;

    const sitemap = new Map(entries.map((e) => [e.url, e.lastmod]));
    const source = sourceCheck({ ...this.options.network, signal: options.signal });
    const checked: Checked[] = [];
    try {
      for (const peer of holders.slice(0, HOLDERS_TRIED)) {
        if (checked.length === HOLDERS_CHECKED) break;
        const client = this.clientFor(peer.address, options.signal);
        const holder = remoteHolder(client, peer.address, siteId, mine);
        const verdict = await verifyHolder({ holder, sitemapUrl, sitemap, source: source.check });
        if (verdict.ok) checked.push({ peerId: peer.peerId, holder, client, ...verdict });
        else {
          client.close();
          stopIfAsked(); // an interruption is not the peer's fault
          if (verdict.reason !== 'source-unreadable' && verdict.reason !== 'nothing-in-common') {
            this.exclude(siteId, peer.peerId);
          }
        }
      }
      for (const { urls } of checked) for (const url of urls) offer.served.add(url);
      if (options.download && turn.role === 'download') {
        await takePages({
          dir: this.options.dir, sitemapUrl, checked, pages: offer.pages, signal: options.signal,
          failed: ({ peerId }) => this.exclude(siteId, peerId),
        });
      }
    } finally {
      source.close();
      for (const { client } of checked) client.close();
      this.save();
    }
    return offer;
  }

  /**
   * The copy a peer asks for, or the status that says why not: 404 for a site
   * that is not shared, 403 when the peer does not show that it shares it too.
   */
  serve(siteId: string, proof: string): { file: string; holder: () => Holder } | 403 | 404 {
    const site = this.options.shared().find((s) => siteIdOf(s.sitemapUrl) === siteId);
    const file = site && siteFile(this.options.dir, site.sitemapUrl);
    if (!site || !file || !existsSync(file)) return 404;
    let theirs: SiteAnnouncement;
    try {
      theirs = JSON.parse(Buffer.from(proof, 'base64url').toString('utf8')) as SiteAnnouncement;
    } catch {
      return 403;
    }
    if (readAnnouncement(theirs, this.options.now())?.sitemapUrl !== site.sitemapUrl) return 403;
    this.receive([theirs]);
    return { file, holder: () => this.holderFor(file) };
  }

  /** A site that is no longer followed leaves no trace of who held it. */
  forget(sitemapUrl: string): void {
    const prefix = `${siteIdOf(sitemapUrl)} `;
    for (const key of this.excluded.keys()) if (key.startsWith(prefix)) this.excluded.delete(key);
    this.save();
  }

  // --- internals -----------------------------------------------------------------------------------------------------

  private publicKey(sitemapUrl: string): string {
    return publicKeyOf(siteKey(this.options.dir, sitemapUrl));
  }

  private headOf(sitemapUrl: string): Checkpoint | null {
    const file = siteFile(this.options.dir, sitemapUrl);
    try {
      const { mtimeMs } = statSync(file);
      const known = this.heads.get(file);
      if (known?.mtimeMs === mtimeMs) return known.head;
      const head = readMarweb(readFileSync(file)).checkpoints.at(-1)!;
      this.heads.set(file, { mtimeMs, head });
      return head;
    } catch {
      return null; // no copy, or a damaged one
    }
  }

  /** Reading a copy is costly, and a peer asks several things of the same one. */
  holderFor(file: string): Holder {
    const { mtimeMs } = statSync(file);
    const known = this.copies.get(file);
    if (known?.mtimeMs === mtimeMs) return known.holder;
    const holder = holderOf(readMarweb(readFileSync(file)));
    this.copies.delete(file);
    this.copies.set(file, { mtimeMs, holder });
    for (const old of [...this.copies.keys()].slice(0, -COPIES_CACHED)) this.copies.delete(old);
    return holder;
  }

  /** A first contact was typed by the user and may be on the local network; anyone else must be public. */
  private clientFor(address: string, signal?: AbortSignal): Client {
    const trusted = this.options.contacts().includes(address);
    return createClient({
      timeoutMs: 10_000,
      ...this.options.network,
      minDelayMs: 20,
      attempts: 1,
      signal,
      ...(trusted ? { allowAddress: () => true } : {}),
    });
  }

  private exclude(siteId: string, peerId: string): void {
    this.excluded.set(`${siteId} ${peerId}`, this.options.now().getTime() + EXCLUSION_MS);
  }

  private prune(): void {
    const now = this.options.now().getTime();
    for (const [key, a] of this.known) if (now - Date.parse(a.time) >= SEEN_MS) this.known.delete(key);
    if (this.known.size <= KNOWN_MAX) return;
    // When there are too many, sites I do not share go first: a flood about them cannot push out mine.
    const mine = new Set(this.options.shared().map((site) => site.sitemapUrl));
    const first = [...this.known].sort(
      ([, a], [, b]) => Number(mine.has(a.sitemapUrl)) - Number(mine.has(b.sitemapUrl)) || Date.parse(a.time) - Date.parse(b.time),
    );
    for (const [key] of first.slice(0, this.known.size - KNOWN_MAX)) this.known.delete(key);
  }

  private load(): void {
    try {
      const file = join(this.options.dir, 'announcements.json');
      // Before invitations, announcements lived in peers.json, which now holds the peers the user chose.
      const old = join(this.options.dir, 'peers.json');
      const moving = !existsSync(file) && existsSync(old);
      const state = JSON.parse(readFileSync(moving ? old : file, 'utf8')) as {
        announcements: SiteAnnouncement[];
        excluded: [string, number][];
        seenAs: string | null;
      };
      const now = this.options.now();
      for (const a of state.announcements) if (readAnnouncement(a, now)) this.known.set(`${a.publicKey} ${a.sitemapUrl}`, a);
      for (const [key, until] of state.excluded) if (until > now.getTime()) this.excluded.set(key, until);
      this.seenAs = state.seenAs;
      if (moving) this.save();
    } catch {
      // No peer met yet, or a damaged file.
    }
  }

  private save(): void {
    const file = join(this.options.dir, 'announcements.json');
    const state = { announcements: [...this.known.values()], excluded: [...this.excluded], seenAs: this.seenAs };
    try {
      writeFileSync(`${file}.tmp`, JSON.stringify(state));
      renameSync(`${file}.tmp`, file);
    } catch (error) {
      console.error(`peers: ${(error as Error).message}`); // what peers said can be asked again
    }
  }
}
