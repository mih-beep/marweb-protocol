import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { crawl, heldPages, openJournal, readCopy, saveCrawl } from '../src/index.js';
import { dueForReview } from '../src/crawler.js';
import { html, startSite, urlset, type Site } from './site.js';

const text = (t: string) => html(`<article><h1>${t}</h1><p>Contenu de la page ${t}, assez long pour compter.</p></article>`);

/** A day on which none of these addresses is due for its monthly review. */
const quietDay = (urls: string[]): Date => {
  for (let n = 0; ; n++) {
    const date = new Date(Date.UTC(2026, 0, 1 + n));
    if (!urls.some((u) => dueForReview(u, date))) return date;
  }
};

const setup = async (): Promise<{ site: Site; dir: string; run: () => ReturnType<typeof crawl> }> => {
  const site = await startSite((origin) => ({
    '/sitemap.xml': urlset(origin, [['/a', '2026-12-28'], ['/b', '2026-12-27'], ['/c', '2026-12-26']]),
    '/a': { ...text('A'), headers: { etag: '"a1"' } },
    '/b': text('B'),
    '/c': text('C'),
  }));
  const dir = mkdtempSync(join(tmpdir(), 'marweb-refresh-'));
  const now = quietDay(['/a', '/b', '/c'].map((p) => site.origin + p));
  const run = () =>
    crawl(site.origin, {
      ...site.options,
      now: () => now,
      openJournal: (url) => openJournal(dir, url, now),
      previous: (url) => heldPages(dir, url),
    });
  return { site, dir, run };
};

test('a second cycle only asks for what changed, and records the difference', async () => {
  const { site, dir, run } = await setup();
  try {
    saveCrawl(dir, await run());
    site.hits.length = 0;
    site.routes.set('/sitemap.xml', urlset(site.origin, [['/a', '2026-12-29'], ['/b', '2026-12-27'], ['/d', '2026-12-29']]));
    site.routes.set('/a', { status: 304 });
    site.routes.set('/d', text('D'));
    const second = await run();
    assert.equal(second.stopped, null);
    assert.ok(site.hits.includes('/a') && site.hits.includes('/d'));
    assert.ok(!site.hits.includes('/b'), 'an unchanged page is not requested');
    saveCrawl(dir, second);
    const copy = readCopy(dir, second.sitemapUrl)!;
    const diff = copy.diffs.get(1)!;
    assert.deepEqual(diff.added.map(([u]) => new URL(u).pathname), ['/d']);
    assert.deepEqual(diff.removed.map(([u]) => new URL(u).pathname), ['/c']);
    assert.deepEqual(diff.modified, [], 'a 304 keeps the content');
  } finally {
    await site.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a server error keeps the page; a new robots rule removes it', async () => {
  const { site, dir, run } = await setup();
  try {
    saveCrawl(dir, await run());
    site.routes.set('/sitemap.xml', urlset(site.origin, [['/a', '2026-12-30'], ['/b', '2026-12-27'], ['/c', '2026-12-26']]));
    site.routes.set('/a', { status: 500 });
    site.routes.set('/robots.txt', { body: 'User-agent: *\nDisallow: /b\n' });
    const second = await run();
    assert.deepEqual(second.pages.map((p) => new URL(p.url).pathname).sort(), ['/a', '/c']);
    assert.equal(second.skipped.robots, 1);
  } finally {
    await site.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a sitemap that loses most of its pages waits for the next cycle', async () => {
  const { site, dir, run } = await setup();
  try {
    saveCrawl(dir, await run());
    site.routes.set('/sitemap.xml', urlset(site.origin, [['/a', '2026-12-28']]));
    const second = await run();
    assert.equal(second.stopped, 'shrunk');
    assert.throws(() => saveCrawl(dir, second));
  } finally {
    await site.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
