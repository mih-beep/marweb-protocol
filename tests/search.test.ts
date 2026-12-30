import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { SearchIndex, type IndexedPage } from '../src/search.js';

const SITE = 'https://example.org/sitemap.xml';
const page = (url: string, word: string): IndexedPage => ({
  url,
  title: `Titre ${word}`,
  lang: 'fr',
  blocks: [['p', `Un paragraphe qui parle de ${word}.`]],
  fetchedAt: '2026-12-30T00:00:00Z',
});

test('a page that changes or goes is no longer found', () => {
  const index = new SearchIndex();
  index.put(SITE, page('https://example.org/a', 'girafes'));
  index.put(SITE, page('https://example.org/a', 'pingouins'));
  assert.equal(index.search({ q: 'girafes' }).length, 0);
  assert.equal(index.search({ q: 'pingouins' }).length, 1);
  index.remove(SITE);
  assert.equal(index.search({ q: 'pingouins' }).length, 0);
  index.close();
});

test('a removed site leaves none of its words in the index file', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'marweb-index-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'index.db');
  const index = new SearchIndex(file);
  index.replace(SITE, [page('https://example.org/a', 'zyxomorphe')], null, '1');
  index.close();
  assert.ok(readFileSync(file).includes('zyxomorphe'));

  const reopened = new SearchIndex(file);
  reopened.remove(SITE);
  reopened.close();
  assert.ok(!readFileSync(file).includes('zyxomorphe'));
});
