/** Size and time of one site at the default cap (5,000 pages of about 6,000 characters). Run: npm run bench */
import { readFileSync } from 'node:fs';
import { createMarweb, generateKeys, readMarweb, type PageInput } from '../src/index.js';

const PAGES = 5000;
const CHARS = 6000;
const corpus = ['docs/PROTOCOL.md', 'docs/CRAWLER.md'].map((f) => readFileSync(f, 'utf8')).join('\n');
const { privateKey } = generateKeys();

const pages: PageInput[] = Array.from({ length: PAGES }, (_, i) => {
  const start = (i * 997) % (corpus.length - CHARS);
  return {
    url: `https://example.org/article/${2026000000 + i}`,
    title: `Article ${i}`,
    lang: 'fr',
    blocks: corpus.slice(start, start + CHARS).split('\n').map((line): ['p', string] => ['p', line]),
    fetchedAt: '2026-12-29T00:00:00Z',
    lastmod: '2026-12-28',
  };
});
const input = { sitemapUrl: 'https://example.org/sitemap.xml', cleanerVersion: '1', privateKey };

const time = <T>(label: string, run: () => T): T => {
  const start = performance.now();
  const result = run();
  console.log(`${label.padEnd(34)} ${((performance.now() - start) / 1000).toFixed(2)} s`);
  return result;
};

const first = time('write, first cycle', () => createMarweb(null, { ...input, pages, createdAt: '2026-12-29T00:00:00Z' }));
time('read and verify', () => readMarweb(first));
const changed = pages.map((p, i) => (i < 200 ? { ...p, title: `${p.title} (edited)` } : p));
time('write, second cycle (200 changes)', () => createMarweb(first, { ...input, pages: changed, createdAt: '2026-12-30T00:00:00Z' }));
console.log(`one site: ${(first.length / 1e6).toFixed(1)} MB, ${(first.length / PAGES / 1000).toFixed(2)} kB per page`);
console.log(`ten sites: ${((10 * first.length) / 1e6).toFixed(0)} MB`);
