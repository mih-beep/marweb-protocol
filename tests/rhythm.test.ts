import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Service } from '../src/index.js';
import { html, startSite, urlset } from './site.js';

const DAY = 86_400_000;
const START = Date.parse('2026-12-31T00:00:00Z'); // the first day of a week

const page = (title: string) => html(`<article><h1>${title}</h1><p>Le texte de la page ${title}, assez long pour compter.</p></article>`);

async function setup() {
  const site = await startSite((origin) => ({
    '/sitemap.xml': urlset(origin, [['/a', '2026-12-28'], ['/b', '2026-12-27']]),
    '/a': page('girafes'),
    '/b': page('pingouins'),
  }));
  const dir = mkdtempSync(join(tmpdir(), 'marweb-rhythm-'));
  let time = START;
  const service = new Service({ dir, network: site.options.network, now: () => new Date(time) });
  service.start();
  /** Moves to a day, lets the program do what is due and returns what it requested. */
  const on = async (day: number): Promise<string[]> => {
    time = START + day * DAY;
    site.hits.length = 0;
    service.cycle();
    await service.idle();
    return [...site.hits];
  };
  service.add(site.origin);
  await service.idle();
  const close = async () => {
    await service.close();
    await site.close();
    rmSync(dir, { recursive: true, force: true });
  };
  const only = () => service.sites()[0]!;
  /** True when the pages were gone through on that day, not only rules and sitemap. */
  const readOn = (day: number) => only().lastRunAt === new Date(START + day * DAY).toISOString();
  return { site, service, on, close, only, readOn };
}

/** Gets a site that never changes to one reading every four days. */
async function slowDown({ on, readOn, only }: Awaited<ReturnType<typeof setup>>): Promise<void> {
  await on(1);
  assert.ok(readOn(1), 'daily in the first week');
  await on(8);
  assert.equal(only().everyDays, 2, 'nothing changed during the first week');
  await on(15);
  assert.equal(only().everyDays, 4);
}

test('a quiet site is read less often, and a withdrawal is applied at once', async () => {
  const context = await setup();
  const { site, on, close, only, readOn } = context;
  try {
    await slowDown(context);
    const quiet = await on(16);
    assert.deepEqual(quiet, ['/robots.txt', '/.well-known/tdmrep.json', '/sitemap.xml'], 'no page');
    assert.ok(!readOn(16));
    assert.equal(only().status, 'ready');
    assert.deepEqual(await on(16), [], 'once a day');

    site.routes.set('/robots.txt', { type: 'text/plain', body: 'User-agent: MARWEB\nDisallow: /a\n' });
    await on(17);
    assert.ok(readOn(17), 'a rule changed: the site is read again');
    assert.equal(only().pages, 1);
  } finally {
    await close();
  }
});

test('a page taken out of the sitemap of a quiet site is removed the next day', async () => {
  const context = await setup();
  const { site, service, on, close, only, readOn } = context;
  try {
    await slowDown(context);
    site.routes.set('/sitemap.xml', urlset(site.origin, [['/b', '2026-12-27']]));
    await on(16);
    assert.ok(readOn(16));
    assert.equal(only().pages, 1);
    assert.equal(service.search({ q: 'girafes' }).found, false);
  } finally {
    await close();
  }
});

test('a site that refuses is only asked for its rules for a week, then tried again', async () => {
  const { site, service, on, close, only } = await setup();
  try {
    site.routes.set('/robots.txt', { type: 'text/plain', body: 'User-agent: *\nDisallow: /\n' });
    await on(1);
    assert.equal(only().status, 'refused');
    assert.equal(only().pages, 0);
    assert.equal(only().retryAt, new Date(START + 8 * DAY).toISOString());
    // The daily look reads the rules and nothing else: no sitemap, no page.
    for (const day of [2, 4, 7]) assert.deepEqual(await on(day), ['/robots.txt'], `day ${day}`);
    assert.deepEqual(await on(7), [], 'once a day');
    assert.ok((await on(8)).includes('/robots.txt'));
    assert.equal(only().retryAt, new Date(START + 22 * DAY).toISOString(), 'two weeks the second time');


    site.routes.delete('/robots.txt');
    service.refresh(only().id); // by hand, without waiting
    await service.idle();
    assert.equal(only().status, 'ready');
    assert.equal(only().retryAt, null);
  } finally {
    await close();
  }
});

test('asking for a refresh while a rules check waits reads the whole site', async () => {
  const context = await setup();
  const { service, on, close, only, readOn } = context;
  try {
    await slowDown(context);
    const later = on(16);
    service.refresh(only().id);
    assert.equal(only().status, 'queued');
    await later;
    assert.ok(readOn(16));
  } finally {
    await close();
  }
});

test('a search for a site that is not followed is remembered, never the words', async () => {
  const { service, close } = await setup();
  try {
    for (let i = 0; i < 2; i++) service.search({ q: 'une question privée', site: 'www.ailleurs.test' });
    service.search({ q: 'rien', site: 'news.test' });
    assert.deepEqual(service.asked(), [{ site: 'ailleurs.test', times: 2 }]);
  } finally {
    await close();
  }
});
