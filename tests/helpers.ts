import { createMarweb, generateKeys, type PageInput } from '../src/index.js';

export const SITEMAP = 'https://example.org/sitemap.xml';
export const keys = generateKeys();

/** Day 1 is 2026-01-01. */
export const day = (n: number): string => new Date(Date.UTC(2026, 0, n)).toISOString();

export const page = (path: string, text: string, extra: Partial<PageInput> = {}): PageInput => ({
  url: `https://example.org/${path}`,
  title: `Page ${path}`,
  lang: 'fr',
  blocks: [['h1', path], ['p', text]],
  fetchedAt: day(1),
  ...extra,
});

export const create = (previous: Uint8Array | null, pages: PageInput[], n = 1, privateKey = keys.privateKey): Buffer =>
  createMarweb(previous, { sitemapUrl: SITEMAP, pages, cleanerVersion: '1', createdAt: day(n), privateKey });
