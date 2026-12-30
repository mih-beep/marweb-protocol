import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  adoptionPlan, announceSite, availability, divergentUrls, duty, generateKeys, holderOf, MAX_WAIT_MS, readAnnouncement,
  readMarweb, shouldRelease, STEP_MS, verifyHolder, type Holder, type PageContent, type SourceCheck, type Subscriber,
} from '../src/index.js';
import { create, day, keys, page, SITEMAP } from './helpers.js';

const NOW = new Date(day(10));
const SITE = 'site';
const peer = (i: number, extra: Partial<Subscriber> = {}): Subscriber => ({
  peerId: `peer-${i}`, cap: 5000, lastSeen: NOW.getTime() - 1000, ...extra,
});
const all = Array.from({ length: 10 }, (_, i) => peer(i));
const dutyOf = (self: Subscriber, peers: Subscriber[], now = NOW) =>
  duty({ siteId: SITE, self, peers: peers.filter((p) => p.peerId !== self.peerId), now });

test('every peer computes the same order, and only three crawl', () => {
  const views = all.map((self) => dutyOf(self, [...all].reverse()));
  for (const view of views) assert.deepEqual(view.eligible, views[0]!.eligible);
  assert.equal(views.filter((v) => v.role === 'crawl').length, 3);
  assert.deepEqual(views.map((v) => v.rank).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(views.find((v) => v.rank === 4)!.waitMs, STEP_MS);
  assert.equal(views.find((v) => v.rank === 5)!.waitMs, 2 * STEP_MS);
});

test('a thousand subscribers still make three crawlers, and waiting is capped', () => {
  const many = Array.from({ length: 1000 }, (_, i) => peer(i));
  const views = many.map((self) => dutyOf(self, many));
  assert.equal(views.filter((v) => v.role === 'crawl').length, 3);
  assert.equal(Math.max(...views.map((v) => v.waitMs)), MAX_WAIT_MS);
});

test('the designated crawlers change from week to week', () => {
  const crawlers = new Set<string>();
  for (let week = 0; week < 12; week++) {
    const now = new Date(NOW.getTime() + week * 7 * 86_400_000);
    for (const self of all.map((p) => ({ ...p, lastSeen: now.getTime() }))) {
      if (dutyOf(self, all.map((p) => ({ ...p, lastSeen: now.getTime() })), now).role === 'crawl') crawlers.add(self.peerId);
    }
  }
  assert.ok(crawlers.size > 5);
});

test('peers with a smaller cap, silent or excluded are left out', () => {
  const view = duty({
    siteId: SITE,
    self: peer(0),
    peers: [peer(1, { cap: 300 }), peer(2, { lastSeen: NOW.getTime() - 49 * 3_600_000 }), peer(3), peer(4), peer(4)],
    excluded: new Map([['peer-3', NOW.getTime() + 1]]),
    now: NOW,
  });
  assert.deepEqual([...view.eligible].sort(), ['peer-0', 'peer-4']);
});

test('adoption is off unless asked, takes only what is missing, and waits its turn', () => {
  const site = (id: string, verified: string[], freePeers: string[] = []) => ({
    siteId: id, availability: availability(['u1', 'u2'], new Set(verified)), peerId: 'me', freePeers,
  });
  const approved = [site('held', ['u1', 'u2']), site('half', ['u1']), site('gone', [])];
  assert.deepEqual(adoptionPlan({ enabled: false, freeSlots: 5, approved }), []);
  assert.deepEqual(adoptionPlan({ enabled: true, freeSlots: 5, approved }).map((a) => a.siteId), ['gone', 'half']);
  assert.deepEqual(adoptionPlan({ enabled: true, freeSlots: 1, approved }).map((a) => a.siteId), ['gone']);
  const crowd = Array.from({ length: 40 }, (_, i) => `peer-${i}`);
  const [late] = adoptionPlan({ enabled: true, freeSlots: 1, approved: [site('gone', [], crowd)] });
  assert.ok(late!.rank > 3 && late!.waitMs > 0);
  assert.equal(availability(['u1', 'u2'], new Set(['u1', 'elsewhere'])), 0.5);
  assert.equal(shouldRelease(0.95, 7), true);
  assert.equal(shouldRelease(0.95, 2), false);
  assert.equal(shouldRelease(0.5, 7), false);
});

test('an announcement is signed, recent and about one site', () => {
  const made = announceSite(
    { address: '203.0.113.7:6280', time: NOW.toISOString(), sitemapUrl: SITEMAP, cap: 5000, head: 'a'.repeat(64), merkleRoot: 'b'.repeat(64), createdAt: day(9) },
    keys.privateKey,
  );
  assert.equal(readAnnouncement(made, NOW)?.cap, 5000);
  assert.equal(readAnnouncement({ ...made, cap: 50_000 }, NOW), null, 'an inflated figure breaks the signature');
  assert.equal(readAnnouncement(made, new Date(day(13))), null);
  assert.equal(readAnnouncement({ ...made, address: 'nowhere' }, NOW), null);
  assert.equal(readAnnouncement(null as never, NOW), null);
});

// --- what a peer really holds (CRAWLER.md, § 7 and § 10) ----------------------------------------------------------------

const PATHS = ['a', 'b', 'c', 'd', 'e', 'f'];
const honest = PATHS.map((p) => page(p, `Le texte public de la page ${p}.`, { lastmod: '2026-01-05' }));
const copyOf = (pages = honest, key = keys.privateKey) => readMarweb(create(null, pages, 1, key));
const sitemap = new Map<string, string | null>(honest.map((p) => [p.url, '2026-01-05']));
const source: SourceCheck = async (url) => {
  const found = honest.find((p) => p.url === url)!;
  return { title: found.title, lang: found.lang, blocks: found.blocks } satisfies PageContent;
};
const verify = (holder: Holder, extra: Partial<Parameters<typeof verifyHolder>[0]> = {}) =>
  verifyHolder({ holder, sitemapUrl: SITEMAP, sitemap, source, ...extra });

test('an honest copy makes its URLs available, whoever signed it', async () => {
  for (const key of [keys.privateKey, generateKeys().privateKey]) {
    const verdict = await verify(holderOf(copyOf(honest, key)));
    assert.ok(verdict.ok && verdict.urls.size === PATHS.length);
  }
});

test('announcing without serving gets nothing', async () => {
  const holder = holderOf(copyOf());
  assert.deepEqual(await verify({ ...holder, page: async () => null }), { ok: false, reason: 'not-served' });
});

test('a massively falsified copy fails against the source', async () => {
  const forged = honest.map((p) => ({ ...p, blocks: [['p', 'Un texte inventé.']] as [['p', string]] }));
  assert.deepEqual(await verify(holderOf(copyOf(forged))), { ok: false, reason: 'differs-from-source' });
});

test('one falsified page shows when two copies are compared', () => {
  const forged = honest.map((p, i) => (i === 3 ? { ...p, blocks: [['p', 'Un texte inventé.']] as [['p', string]] } : p));
  assert.deepEqual(divergentUrls(copyOf().manifest.pages, copyOf(forged).manifest.pages), ['https://example.org/d']);
  assert.deepEqual(divergentUrls(copyOf().manifest.pages, copyOf().manifest.pages), []);
});

test('an old lastmod is not counted, and a refused page is not available', async () => {
  const stale = honest.map((p, i) => (i === 0 ? { ...p, lastmod: '2025-12-01' } : p));
  const verdict = await verify(holderOf(copyOf(stale)), {
    source: async (url) => (url.endsWith('/b') ? 'refused' : source(url)),
    random: () => 0.999,
  });
  assert.ok(verdict.ok);
  assert.ok(!verdict.urls.has('https://example.org/a'));
  assert.equal(verdict.urls.size, 4);
});

test('a tampered index or another site is refused', async () => {
  const holder = holderOf(copyOf());
  const tampered: Holder = {
    ...holder,
    index: async () => {
      const { manifest, history } = await holder.index();
      const broken = Uint8Array.from(manifest);
      broken[broken.length - 3]! ^= 1;
      return { manifest: broken, history };
    },
  };
  const swapped = { ...holder, index: async () => ({ ...(await holder.index()), history: new Uint8Array([0x80]) }) };
  assert.deepEqual(await verify(swapped), { ok: false, reason: 'bad-index' });
  assert.equal((await verify(holder, { sitemapUrl: 'https://example.org/other.xml' })).ok, false);
  assert.equal((await verify(tampered)).ok, false);
  assert.deepEqual(await verify(holder, { source: async () => 'unknown' }), { ok: false, reason: 'source-unreadable' });
});
