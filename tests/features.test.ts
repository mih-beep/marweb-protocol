/** Sites without sitemap, canonical addresses, the disk budget, rhythm, downloads, the register and adoption. */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { MAX_WAIT_MS } from '../src/decision.js';
import { readMarweb } from '../src/format.js';
import { crawl, createServer, MB, readCopy, Service, siteFile } from '../src/index.js';
import { canonicalize } from '../src/sitemap.js';
import { html, startSite, urlset, type Route, type Site } from './site.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const START = Date.parse('2026-12-31T00:00:00Z');

const article = (name: string, links: string[] = []): Route =>
  html(
    `<main><h1>Article ${name}</h1>${[1, 2, 3].map((n) => `<p>Paragraphe ${n} de l’article ${name}, assez long pour compter.</p>`).join('')}</main>` +
      `<nav>${links.map((to) => `<a href="${to}">${to}</a>`).join(' ')}</nav>`,
  );

const withSitemap = (names: string[], lastmod = '2026-12-01') => (origin: string): Record<string, Route> => ({
  '/sitemap.xml': urlset(origin, names.map((n) => [`/${n}`, lastmod])),
  ...Object.fromEntries(names.map((n) => [`/${n}`, article(n)])),
});

async function context(t: TestContext, routes: (origin: string) => Record<string, Route>) {
  const site = await startSite(routes);
  const dir = mkdtempSync(join(tmpdir(), 'marweb-features-'));
  const clock = { at: START };
  const service = new Service({ dir, network: site.options.network, now: () => new Date(clock.at), peer: { port: 0, host: '127.0.0.1' } });
  service.start();
  t.after(async () => {
    await service.close();
    await site.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const add = async (path = '') => {
    const { id } = service.add(`${site.origin}${path}`);
    await service.idle();
    return id;
  };
  const only = () => service.sites()[0]!;
  const later = async (ms: number): Promise<string[]> => {
    clock.at += ms;
    site.hits.length = 0;
    service.cycle();
    await service.idle();
    return [...site.hits];
  };
  return { site, dir, clock, service, add, only, later };
}

const paths = (site: Site, urls: string[]): string[] => urls.map((u) => u.slice(site.origin.length)).sort();

test('tracking parameters and fragments do not make a second page', () => {
  const clean = (address: string): string => {
    const url = new URL(address);
    canonicalize(url);
    return url.href;
  };
  assert.equal(clean('https://a.test/p?utm_source=x&id=3&fbclid=y#top'), 'https://a.test/p?id=3');
  assert.equal(clean('https://a.test/p?gclid=1'), 'https://a.test/p');
  assert.equal(clean('https://a.test/p?q=a%20b&b'), 'https://a.test/p?q=a%20b&b');
});

test('without a sitemap the links are followed, within the same rules', async (t) => {
  const site = await startSite(() => ({
    '/robots.txt': { type: 'text/plain', body: 'User-agent: *\nDisallow: /interdit\n' },
    '/': article('accueil', ['/a', '/b?utm_source=x', '/b#haut', '/interdit', '/silence', '/impasse', '/login', 'https://ailleurs.test/x']),
    '/a': article('a', ['/', '/c']),
    '/b': article('b'),
    '/c': article('c'),
    '/interdit': article('interdit'),
    '/silence': { ...article('silence'), headers: { 'x-robots-tag': 'noindex' } },
    '/impasse': html('<main><h1>Impasse</h1><p>Une page qui ne veut pas qu’on suive ses liens.</p><a href="/cachee">x</a></main>', '<meta name="robots" content="nofollow">'),
    '/cachee': article('cachee'),
  }));
  t.after(() => site.close());
  const result = await crawl(site.origin, { ...site.options, discover: 'fallback' });
  assert.equal(result.discovered, true);
  assert.equal(result.stopped, null);
  assert.deepEqual(paths(site, result.pages.map((p) => p.url)), ['/', '/a', '/b', '/c', '/impasse']);
  for (const never of ['/interdit', '/login', '/cachee']) assert.ok(!site.hits.includes(never), never);
  await assert.rejects(crawl(site.origin, site.options), /sitemap/i, 'only when asked for');
});

test('the disk budget stops a reading, and says so', async (t) => {
  const site = await startSite(withSitemap(['a', 'b', 'c', 'd']));
  t.after(() => site.close());
  const all = await crawl(site.origin, site.options);
  assert.equal(all.truncated, false);
  const half = await crawl(site.origin, { ...site.options, maxBytes: 450 });
  assert.equal(half.truncated, true);
  assert.ok(half.pages.length > 0 && half.pages.length < 4, `${half.pages.length} pages`);
});

test('a site without sitemap is kept for oneself and never exchanged', async (t) => {
  const c = await context(t, () => ({ '/': article('accueil', ['/a']), '/a': article('a') }));
  const id = await c.add();
  assert.equal(c.only().status, 'ready');
  assert.equal(c.only().discovered, true);
  assert.equal(c.only().pages, 2);
  await assert.rejects(c.service.share(id, true), /not exchanged/);
  assert.equal(c.service.sites()[0]!.served, false);
  c.site.routes.set('/', article('accueil', ['/a', '/nouveau']));
  c.site.routes.set('/nouveau', article('nouveau'));
  await c.later(DAY);
  assert.equal(c.only().pages, 3, 'links are followed again at the next reading');
});

test('the extension adds disk and places, and gives the network nothing unless asked', async (t) => {
  const c = await context(t, withSitemap(['a']));
  assert.deepEqual(c.service.limits(), { sites: 10, bytes: 600 * MB, contribution: { sites: 10, bytes: 600 * MB } });
  c.service.updateSettings({ extraMB: 30, extraWords: 2, extraSites: 1 });
  const wider = c.service.limits();
  assert.equal(wider.sites, 11);
  assert.equal(wider.bytes, 630 * MB + 2 * 12 * MB);
  assert.deepEqual(wider.contribution, { sites: 10, bytes: 600 * MB });
  c.service.updateSettings({ generous: true });
  assert.deepEqual(c.service.limits().contribution, { sites: 11, bytes: wider.bytes });
  assert.throws(() => c.service.updateSettings({ extraSites: 41 }));
  assert.throws(() => c.service.updateSettings({ extraMB: -1 }));

  c.service.updateSettings({ extraSites: 0 });
  for (let i = 0; i < 10; i++) c.service.add(`${c.site.origin}/${i}`);
  assert.throws(() => c.service.add(`${c.site.origin}/onze`), /already following 10/);
  c.service.updateSettings({ extraSites: 1 });
  c.service.add(`${c.site.origin}/onze`);
});

test('a chosen rhythm looks at the sitemap often and reads the pages at most once a day', async (t) => {
  const c = await context(t, withSitemap(['a', 'b']));
  const id = await c.add('/sitemap.xml');
  assert.throws(() => c.service.setRhythm(id, 1), /every/);
  c.service.setRhythm(id, 2);
  assert.equal(c.only().dated, true);
  assert.deepEqual(await c.later(HOUR), []);
  assert.deepEqual(await c.later(HOUR), ['/robots.txt', '/.well-known/tdmrep.json', '/sitemap.xml']);
  c.site.routes.set('/sitemap.xml', urlset(c.site.origin, [['/a', '2026-12-01']]));
  const moved = await c.later(2 * HOUR);
  assert.ok(moved.includes('/sitemap.xml'));
  assert.equal(c.only().pages, 1, 'a page taken out is gone within the chosen hours');
  c.service.setRhythm(id, 168);
  await c.later(2 * DAY);
  assert.equal(c.only().lastRunAt, new Date(START + 4 * HOUR).toISOString(), 'a week asked: not read after two days');
  c.service.setRhythm(id, null);
});

test('a copy is downloaded whole, as a signed selection, or as text, once per ticket', async (t) => {
  const c = await context(t, withSitemap(['a', 'b', 'c']));
  const id = await c.add();
  const pages = c.service.pages(id);
  assert.equal(pages.length, 3);
  const original = readCopy(c.dir, c.only().sitemapUrl!)!;

  const whole = c.service.export(id, 'marweb');
  assert.equal(whole.name, 'news.test.marweb');
  assert.deepEqual(c.service.download(whole.ticket)!.bytes, readFileSync(siteFile(c.dir, c.only().sitemapUrl!)));
  assert.equal(c.service.download(whole.ticket), null, 'good once');

  const chosen = c.service.export(id, 'marweb', [pages[0]!.url]);
  assert.equal(chosen.name, 'news.test.selection.marweb');
  const subset = readMarweb(c.service.download(chosen.ticket)!.bytes);
  assert.deepEqual(subset.manifest.pages.map((p) => p.url), [pages[0]!.url]);
  assert.notEqual(subset.checkpoints.at(-1)!.publicKey, original.checkpoints.at(-1)!.publicKey, 'a key used for this file only');

  const json = c.service.download(c.service.export(id, 'json', [pages[1]!.url]).ticket)!;
  assert.match(json.bytes.toString(), /Article b/);
  assert.doesNotMatch(json.bytes.toString(), /Article a/);
  const text = c.service.download(c.service.export(id, 'markdown').ticket)!;
  assert.match(text.bytes.toString(), /Article c/);
  assert.deepEqual(readdirSync(join(c.dir, 'cache')), [], 'nothing prepared stays behind');

  assert.throws(() => c.service.export(id, 'pdf'), /format/);
  assert.throws(() => c.service.export(id, 'marweb', ['https://ailleurs.test/']), /not in this copy/);

  // Over HTTP: asking needs the token, fetching needs the ticket and nothing else.
  const server = createServer({ service: c.service, token: 'jeton', appDir: 'app', private: true });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const ask = (token: string) =>
    fetch(`${base}/marweb/v1/sites/${id}/export`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-marweb-token': token },
      body: JSON.stringify({ format: 'marweb' }),
    });
  assert.equal((await ask('faux')).status, 401);
  const { download } = (await (await ask('jeton')).json()) as { download: string };
  const file = await fetch(`${base}${download}`);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('content-disposition'), 'attachment; filename="news.test.marweb"');
  assert.ok((await file.arrayBuffer()).byteLength > 100);
  assert.equal((await fetch(`${base}${download}`)).status, 404);
});

test('the register says why a site is blocked, and forgets it once it reads', async (t) => {
  const c = await context(t, withSitemap(['a', 'b']));
  c.site.routes.set('/robots.txt', { type: 'text/plain', body: 'User-agent: *\nDisallow: /\n' });
  const id = await c.add();
  assert.equal(c.only().status, 'refused');
  const [entry] = c.service.blocked();
  assert.deepEqual([entry!.site, entry!.motif, entry!.category, entry!.declaredFree], ['news.test', 'robots_disallow', 'refusal', false]);

  c.service.declareFree('news.test', true);
  assert.equal(c.service.blocked()[0]!.declaredFree, true);
  assert.throws(() => c.service.declareFree('autre.test', true), /unknown/);

  assert.deepEqual(await c.later(DAY), ['/robots.txt'], 'the daily look');
  assert.equal(c.service.blocked()[0]!.checkedAt, new Date(START + DAY).toISOString());

  const file = c.service.download(c.service.exportBlocked().ticket)!.bytes.toString();
  assert.match(file, /robots_disallow/);
  assert.doesNotMatch(file, /"detail"|T\d\d:/, 'days only, and no free text');

  // The site lifts its rule: the next daily look sees it and reads the site again.
  c.site.routes.delete('/robots.txt');
  await c.later(DAY);
  assert.equal(c.only().status, 'ready');
  assert.deepEqual(c.service.blocked(), []);
  assert.ok(existsSync(join(c.dir, 'blocked.json')));
  c.service.remove(id);
});

test('a server that answers 403 is a technical block, and a paywall a partial one', async (t) => {
  const c = await context(t, withSitemap(['a', 'b', 'c']));
  c.site.routes.set('/c', { status: 402, type: 'text/html', body: '<p>payant</p>' });
  await c.add();
  let [entry] = c.service.blocked();
  assert.deepEqual([entry!.motif, entry!.category, entry!.partial], ['paywall', 'restricted', true]);

  c.site.routes.set('/robots.txt', { status: 403, type: 'text/html', body: 'Forbidden' });
  await c.later(DAY);
  [entry] = c.service.blocked();
  assert.deepEqual([entry!.motif, entry!.category, entry!.partial], ['http_403', 'technical', false]);
});

test('adoption is off until asked for, takes what the network lacks, and gives way to the user', async (t) => {
  const wanted = await startSite(withSitemap(['a', 'b']));
  const c = await context(t, withSitemap(['x']));
  t.after(() => wanted.close());

  // Another machine that listens, and holds none of the approved site.
  const other = mkdtempSync(join(tmpdir(), 'marweb-features-'));
  const peer = new Service({ dir: other, network: c.site.options.network, now: () => new Date(c.clock.at), peer: { port: 0, host: '127.0.0.1' } });
  t.after(async () => {
    await peer.close();
    rmSync(other, { recursive: true, force: true });
  });
  peer.add(c.site.origin);
  await peer.idle();
  await peer.share(peer.sites()[0]!.id, true);

  const contact = `127.0.0.1:${peer.peering().port}`;
  c.service.updateSettings({ peers: [contact], approved: [wanted.origin] });
  await c.service.adopt();
  assert.equal(c.service.sites().length, 0, 'off by default');

  c.service.updateSettings({ adopt: true });
  await c.service.adopt();
  assert.equal(c.service.sites().length, 0, 'each adopter waits its own time');
  assert.equal(wanted.hits.filter((h) => h === '/a').length, 0, 'measuring reads no page');
  c.clock.at += MAX_WAIT_MS;
  await c.service.adopt();
  await c.service.idle();
  assert.equal(c.service.sites().length, 1);
  assert.equal(c.only().adopted, true);
  assert.equal(c.only().shared, true);
  assert.equal(c.only().pages, 2);

  for (let i = 0; i < 10; i++) c.service.add(`${c.site.origin}/${i}`);
  assert.ok(!c.service.sites().some((s) => s.adopted), 'the place goes back to the user');
});

test('a site the peers hold whole is not adopted', async (t) => {
  const wanted = await startSite(withSitemap(['a', 'b', 'c', 'd']));
  const c = await context(t, withSitemap(['x']));
  t.after(() => wanted.close());
  const other = mkdtempSync(join(tmpdir(), 'marweb-features-'));
  const peer = new Service({ dir: other, network: c.site.options.network, now: () => new Date(c.clock.at), peer: { port: 0, host: '127.0.0.1' } });
  t.after(async () => {
    await peer.close();
    rmSync(other, { recursive: true, force: true });
  });
  peer.add(wanted.origin);
  await peer.idle();
  await peer.share(peer.sites()[0]!.id, true);

  c.service.updateSettings({ peers: [`127.0.0.1:${peer.peering().port}`], approved: [wanted.origin], adopt: true });
  await c.service.adopt();
  c.clock.at += MAX_WAIT_MS;
  await c.service.adopt();
  await c.service.idle();
  assert.deepEqual(c.service.sites(), []);
});
