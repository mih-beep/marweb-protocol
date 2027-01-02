import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { siteIdOf } from '../src/format.js';
import { Friends } from '../src/friends.js';
import { generateIdentity, loadIdentity, open, readIdentifier, seal, writeIdentifier } from '../src/identity.js';
import { FROM_PEER, readCopy, Service } from '../src/index.js';
import { html, startSite, urlset } from './site.js';

const PATHS = ['/a', '/b', '/c', '/d', '/e', '/f', '/g', '/h', '/i', '/j', '/k', '/l'];
const article = (name: string) =>
  html(`<main><h1>Article ${name}</h1>${[1, 2, 3, 4, 5].map((n) => `<p>Paragraphe ${n} de l’article ${name}, assez long pour compter.</p>`).join('')}</main>`);

const folder = (t: TestContext): string => {
  const dir = mkdtempSync(join(tmpdir(), 'marweb-friends-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

/** A port that stays the same when a machine restarts: its identifier names it. */
const freePort = async (): Promise<number> => {
  const server = net.createServer();
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((done) => server.close(() => done()));
  return port;
};

test('an identifier carries the keys and the addresses, and only a whole one is read', () => {
  const me = generateIdentity();
  const text = writeIdentifier(me, ['203.0.113.4:6281', '192.168.1.9:6281']);
  assert.ok(text.startsWith('marweb-peer:v1:'));
  assert.deepEqual(readIdentifier(`  ${text}\n`), {
    sign: me.sign, box: me.box, addresses: ['203.0.113.4:6281', '192.168.1.9:6281'],
  });
  assert.equal(readIdentifier(text.slice(0, -1)), null);
  assert.equal(readIdentifier(text.replace('192.168.1.9', '192.168.1.8')), null);
  assert.equal(readIdentifier('marweb-peer:v1:abc'), null);
});

test('a sealed message is read by its recipient only, and never altered', () => {
  const [anna, ben, eve] = [generateIdentity(), generateIdentity(), generateIdentity()];
  const { envelope, reply } = seal(anna, ben, { time: 5, type: 'sync', body: { secret: 'pingouins' } });
  assert.ok(!JSON.stringify(envelope).includes('pingouins'));
  assert.equal(open(eve, envelope), null);
  const got = open(ben, envelope)!;
  assert.deepEqual(got.letter, { from: { sign: anna.sign, box: anna.box }, time: 5, type: 'sync', body: { secret: 'pingouins' } });
  assert.equal(reply.open(got.reply.seal(Buffer.from('d’accord'))).toString(), 'd’accord');
  const altered = { ...envelope, c: Buffer.from(envelope.c, 'base64') };
  altered.c[3]! ^= 1;
  assert.equal(open(ben, { ...envelope, c: altered.c.toString('base64') }), null);
  assert.equal(open(ben, { nonsense: true }), null);
});

test('a message is taken once, near its date, and only while invitations are on', async (t) => {
  const dir = folder(t);
  let on = true;
  const now = () => new Date('2027-01-01T12:00:00Z');
  const friends = new Friends({ dir, now, enabled: () => on, addresses: () => ['127.0.0.1:1'], copyOf: () => null });
  const me = loadIdentity(dir);
  const other = generateIdentity();
  const at = now().getTime();
  const send = async (type: string, time: number, body: object = {}, from = other): Promise<unknown> => {
    const { envelope, reply } = seal(from, me, { time, type, body });
    const answer = await friends.receive(envelope, '127.0.0.1');
    return answer && (JSON.parse(reply.open(answer).toString('utf8')) as unknown);
  };

  assert.deepEqual(await send('sync', at), { state: 'unknown' }, 'a stranger learns nothing else');
  assert.deepEqual(await send('invite', at + 1), { state: 'pending' });
  assert.equal(await send('invite', at + 1), null, 'replayed');
  assert.equal(await send('invite', at - 11 * 60_000), null, 'too old');
  assert.equal(friends.list()[0]!.status, 'asked');
  assert.deepEqual(await send('page', at + 2, { site: 'https://a.test/sitemap.xml' }), { error: 'not_shared' });

  friends.accept(friends.list()[0]!.peerId);
  assert.deepEqual(await send('copy', at + 3, { site: 'https://a.test/sitemap.xml' }), { error: 'not_shared' }, 'no site ticked');

  on = false;
  assert.equal(await send('sync', at + 4), null);
  on = true;
  for (let i = 1; i <= 60; i++) await send('invite', at, {}, generateIdentity());
  assert.equal(friends.list().filter((f) => f.status === 'asked').length, 50, 'requests are capped');
});

test('two machines: invited while away, accepted, one site exchanged, then revoked', async (t) => {
  const site = await startSite((origin) => ({
    '/sitemap.xml': urlset(origin, PATHS.map((p) => [p, '2026-12-01'])),
    ...Object.fromEntries(PATHS.map((p) => [p, article(p.slice(1))])),
  }));
  const sitemapUrl = `${site.origin}/sitemap.xml`;
  const clock = { at: Date.parse('2026-12-31T08:00:00Z') };
  const services: Service[] = [];
  t.after(async () => {
    for (const service of services) await service.close();
    await site.close();
  });
  const start = (dir: string, port: number): Service => {
    const service = new Service({ dir, network: site.options.network, now: () => new Date(clock.at), peer: { port, host: '127.0.0.1' } });
    service.start();
    services.push(service);
    return service;
  };
  const only = async (service: Service) => (await service.trusted()).peers[0]!;
  const pageHits = () => site.hits.filter((h) => PATHS.includes(h)).length;

  const [aDir, bDir] = [folder(t), folder(t)];
  const [aPort, bPort] = [await freePort(), await freePort()];
  const a = start(aDir, aPort);
  let b = start(bDir, bPort);
  assert.deepEqual(await a.trusted(), { enabled: false, me: null, peers: [] }, 'off until the user turns it on');
  assert.equal(a.peering().port, null);
  a.updateSettings({ invitations: true });
  b.updateSettings({ invitations: true });
  const bId = (await b.trusted()).me!;
  assert.deepEqual(bId.addresses, [`127.0.0.1:${bPort}`]);
  await b.close();

  // B is away: the request waits on A.
  await a.invite(bId.identifier, 'Awa');
  await a.meetPeers();
  assert.equal((await only(a)).status, 'invited');

  b = start(bDir, bPort);
  assert.equal((await b.trusted()).peers.length, 0);
  await a.meetPeers();
  const asked = await only(b);
  assert.equal(asked.status, 'asked');
  assert.equal(asked.label, '', 'the note A wrote is never sent');
  b.answer(asked.peerId, 'accept');
  await b.meetPeers();
  await a.meetPeers();
  assert.equal((await only(a)).status, 'trusted');
  assert.equal((await only(a)).label, 'Awa');
  assert.ok((await only(a)).acceptedAt && (await only(b)).acceptedAt);

  // A follows the site and ticks it for B. B does not follow it yet: nothing flows.
  const { id } = a.add(sitemapUrl);
  await a.idle();
  a.updatePeer((await only(a)).peerId, { sites: [id] });
  await a.meetPeers();
  const offered = (await only(b)).theirs;
  assert.deepEqual(offered, [{ url: sitemapUrl, host: 'news.test', id: null }]);

  const before = pageHits();
  b.followFromPeer((await only(b)).peerId, sitemapUrl);
  await b.idle();
  await b.meetPeers();
  assert.equal(b.sites()[0]!.status, 'ready');
  assert.equal(b.sites()[0]!.pages, PATHS.length);
  assert.ok(pageHits() - before < PATHS.length, 'most pages came from A, not from the site');
  const copy = readCopy(bDir, sitemapUrl)!;
  assert.ok(copy.manifest.pages.some((p) => p.flags.includes(FROM_PEER)));
  assert.equal(b.search({ q: 'article' }).found, true);

  // Global sharing stayed off on both sides: the public routes answer nothing.
  assert.ok(!a.sites()[0]!.shared);
  const open = await fetch(`http://127.0.0.1:${aPort}/marweb/p2p/v1/sites/${siteIdOf(sitemapUrl)}/copy`);
  await open.arrayBuffer();
  assert.equal(open.status, 404);
  const noise = await fetch(`http://127.0.0.1:${aPort}/marweb/p2p/v1/private`, { method: 'POST', body: '{"v":1}' });
  await noise.arrayBuffer();
  assert.equal(noise.status, 404);

  a.answer((await only(a)).peerId, 'revoke');
  await a.meetPeers();
  assert.equal((await a.trusted()).peers.length, 0);
  const ended = await only(b);
  assert.equal(ended.status, 'ended');
  assert.deepEqual([ended.mine, ended.theirs], [[], []]);
  assert.equal(b.sites()[0]!.pages, PATHS.length, 'what was received stays');
});
