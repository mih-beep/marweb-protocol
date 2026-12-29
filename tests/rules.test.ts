import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchPattern, parseRobots, parseTdmrep, tdmReserves } from '../src/rules.js';
import { parseSitemap, selectPages, toUtc } from '../src/sitemap.js';

const url = (path: string): URL => new URL(path, 'https://example.org');

test('patterns', () => {
  assert.ok(matchPattern('/a', '/abc'));
  assert.ok(matchPattern('/*.php$', '/x/y.php'));
  assert.ok(!matchPattern('/*.php$', '/x/y.php?z'));
  assert.ok(!matchPattern('/a$', '/ab'));
  assert.ok(!matchPattern(`/${'*a'.repeat(50)}b`, `/${'a'.repeat(2000)}`));
});

test('robots.txt: our group wins over "*", the longest rule wins, ties allow', () => {
  const robots = parseRobots(`User-agent: *
Disallow: /

User-agent: Other
User-agent: marweb # us
Disallow: /a/
Allow: /a/public/
Disallow: /été
Disallow: /same
Allow: /same
Crawl-delay: 5
Sitemap: https://example.org/s.xml`);
  assert.ok(robots.allows(url('/x')));
  assert.ok(!robots.allows(url('/a/private')));
  assert.ok(robots.allows(url('/a/public/x')));
  assert.ok(!robots.allows(url('/%C3%A9t%C3%A9/1')));
  assert.ok(robots.allows(url('/same')));
  assert.equal(robots.crawlDelay, 5);
  assert.deepEqual(robots.sitemaps, ['https://example.org/s.xml']);
  assert.ok(!parseRobots('User-agent: *\nDisallow: /').allows(url('/x')));
  assert.ok(parseRobots('User-agent: *\nDisallow:').allows(url('/x')));
});

test('tdmrep.json: the first matching rule decides', () => {
  const rules = parseTdmrep('[{"location":"/libre/","tdm-reservation":0},{"location":"/","tdm-reservation":1}]')!;
  assert.ok(!tdmReserves(rules, url('/libre/x')));
  assert.ok(tdmReserves(rules, url('/x')));
  assert.equal(parseTdmrep('<html>not found</html>'), null);
});

test('sitemaps: CDATA, entities, namespaces, news dates, selection', () => {
  const sitemap = parseSitemap(`<?xml version="1.0"?><urlset xmlns:news="n" xmlns:image="i">
    <!-- <url><loc>https://example.org/comment</loc></url> -->
    <url><image:image><image:loc>https://example.org/i.jpg</image:loc></image:image><loc><![CDATA[https://example.org/b?x=1&y=2]]></loc></url>
    <url><loc>https://example.org/a?x=1&amp;y=2</loc><news:news><news:publication_date>2026-12-28T10:00:00+01:00</news:publication_date></news:news></url>
    <url><loc>https://example.org/c</loc><lastmod>2026-12-29</lastmod></url></urlset>`)!;
  assert.deepEqual(sitemap.entries.map((e) => e.url), ['https://example.org/b?x=1&y=2', 'https://example.org/a?x=1&y=2', 'https://example.org/c']);
  assert.equal(sitemap.entries[1]!.published, '2026-12-28T09:00:00Z');
  assert.deepEqual(selectPages(sitemap.entries, 2).map((e) => new URL(e.url).pathname), ['/c', '/a']);
  assert.equal(parseSitemap('<html><body>404</body></html>'), null);
  assert.equal(parseSitemap('not a sitemap'), null);
  assert.equal(toUtc('2026-02-30'), null);
  assert.equal(toUtc('28/12/2026'), null);
});
