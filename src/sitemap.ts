/**
 * Sitemaps: parsing, breadth-first walk of indexes, and the deterministic choice
 * of the pages to keep. Every peer given the same files picks the same URLs.
 */
import { gunzipSync } from 'node:zlib';
import { decodeEntities } from './html.js';

export interface SitemapEntry {
  url: string;
  lastmod: string | null;
  published: string | null;
}

const W3C_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?)?$/i;

/** "AAAA-MM-JJTHH:MM:SSZ", or null. A date without a zone is read as UTC, the same on every machine. */
export function toUtc(value: string | null | undefined): string | null {
  const match = W3C_DATE.exec((value ?? '').trim());
  if (!match) return null;
  const [, year, month, day, hour = '0', minute = '0', second = '0', zone] = match;
  let time = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
  const check = new Date(time);
  if (check.getUTCMonth() !== Number(month) - 1 || check.getUTCDate() !== Number(day) || Number(hour) > 23) return null;
  if (zone && zone.toUpperCase() !== 'Z') {
    const digits = zone.slice(1).replace(':', '');
    const offset = Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2));
    time -= (zone.startsWith('-') ? -offset : offset) * 60_000;
  }
  const iso = new Date(time).toISOString();
  return /^\d{4}-/.test(iso) ? iso.replace('.000Z', 'Z') : null;
}

export interface Sitemap {
  kind: 'index' | 'urlset';
  entries: SitemapEntry[];
}

/** A small scanner: no DTD, so no entity expansion. Returns null if this is not a sitemap. */
export function parseSitemap(text: string): Sitemap | null {
  const source = text.replace(/^\uFEFF/, '').trimStart();
  if (!source.startsWith('<')) {
    // The protocol also allows a plain list of URLs.
    const lines = source.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '');
    if (lines.length === 0 || !lines.every((l) => /^https?:\/\/\S+$/i.test(l))) return null;
    return { kind: 'urlset', entries: lines.map((url) => ({ url, lastmod: null, published: null })) };
  }
  let kind: Sitemap['kind'] | null = null;
  let prefix = '';
  const entries: SitemapEntry[] = [];
  let entry: { url: string; lastmod: string | null; published: string | null } | null = null;
  let field: 'url' | 'lastmod' | 'published' | null = null;
  let value = '';
  let i = 0;
  while (i < source.length) {
    const open = source.indexOf('<', i);
    if (field) value += decodeEntities(source.slice(i, open < 0 ? source.length : open));
    if (open < 0) break;
    if (source.startsWith('<!--', open)) {
      const end = source.indexOf('-->', open + 4);
      i = end < 0 ? source.length : end + 3;
      continue;
    }
    if (source.startsWith('<![CDATA[', open)) {
      const end = source.indexOf(']]>', open + 9);
      if (field) value += source.slice(open + 9, end < 0 ? source.length : end);
      i = end < 0 ? source.length : end + 3;
      continue;
    }
    const close = source.indexOf('>', open + 1);
    if (close < 0) break;
    i = close + 1;
    const tag = source.slice(open + 1, close);
    if (tag.startsWith('?') || tag.startsWith('!')) continue;
    const ending = tag.startsWith('/');
    const name = /^\/?([^\s/>]*)/.exec(tag)![1]!;
    if (kind === null) {
      const local = name.slice(name.indexOf(':') + 1);
      if (local !== 'urlset' && local !== 'sitemapindex') return null;
      kind = local === 'urlset' ? 'urlset' : 'index';
      prefix = name.slice(0, name.indexOf(':') + 1);
      continue;
    }
    const isEntry = name === `${prefix}url` || name === `${prefix}sitemap`;
    if (isEntry && !ending) entry = { url: '', lastmod: null, published: null };
    else if (isEntry) {
      if (entry?.url) entries.push(entry);
      entry = null;
    } else if (entry && !ending && !tag.endsWith('/')) {
      if (name === `${prefix}loc`) field = 'url';
      else if (name === `${prefix}lastmod`) field = 'lastmod';
      else if (name.endsWith(':publication_date')) field = 'published';
      value = '';
    } else if (entry && ending && field) {
      if (field === 'url') entry.url = value.trim();
      else entry[field] = toUtc(value);
      field = null;
    }
  }
  return kind ? { kind, entries } : null;
}

/** Bytes of a sitemap file, gzipped or not, to text. */
export function decodeSitemap(body: Buffer, maxBytes: number): string {
  const bytes = body[0] === 0x1f && body[1] === 0x8b ? gunzipSync(body, { maxOutputLength: maxBytes }) : body;
  const declared = /^<\?xml[^>]{0,200}encoding=["']([A-Za-z0-9._-]+)["']/.exec(bytes.toString('latin1', 0, 300))?.[1];
  try {
    return new TextDecoder(declared ?? 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

export const sameHost = (a: string, b: string): boolean => a.replace(/^www\./, '') === b.replace(/^www\./, '');

/** Parameters that only say where a visitor came from: two links that differ by them are one page. */
const TRACKING = /^(utm_[a-z_]+|fbclid|gclid|dclid|msclkid|yclid|igshid|mc_cid|mc_eid|_ga|_gl)$/i;

/** Removes the fragment and the tracking parameters, and leaves the rest of the address as written. */
export function canonicalize(url: URL): void {
  url.hash = '';
  if (url.search === '') return;
  const parts = url.search.slice(1).split('&');
  const kept = parts.filter((part) => !TRACKING.test(part.split('=')[0]!));
  if (kept.length < parts.length) url.search = kept.join('&');
}

const NOT_A_PAGE = /\.(pdf|jpe?g|png|gif|webp|svg|avif|ico|mp3|mp4|webm|avi|mov|zip|gz|rar|7z|exe|apk|dmg|css|js|json|xml|rss|atom|woff2?|docx?|xlsx?|pptx?|epub)$/i;

/** The URL in normal form if it can be a page of this host, else null. */
export function pageUrl(value: string, host: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  canonicalize(url);
  const href = url.href.replace(/#$/, '');
  const usable =
    (url.protocol === 'http:' || url.protocol === 'https:') &&
    !url.username &&
    !url.password &&
    sameHost(url.hostname, host) &&
    href.length <= 2048 &&
    !NOT_A_PAGE.test(url.pathname);
  return usable ? href : null;
}

const newest = (e: SitemapEntry): string => e.lastmod ?? e.published ?? '';
const byFreshness = (a: SitemapEntry, b: SitemapEntry): number => {
  const [x, y] = [newest(a), newest(b)];
  if (x !== y) return x > y ? -1 : 1;
  return a.url < b.url ? -1 : a.url > b.url ? 1 : 0;
};

/** Newest first (lastmod, else publication date; undated last), then by URL. */
export const selectPages = (entries: readonly SitemapEntry[], limit: number): SitemapEntry[] =>
  [...entries].sort(byFreshness).slice(0, limit);

export const SITEMAP_LIMITS = { depth: 3, files: 200, bytes: 50 * 2 ** 20, urlsPerFile: 50_000, kept: 100_000 };

export interface Collected {
  entries: SitemapEntry[];
  files: number;
  failures: number;
}

/**
 * Walks the sitemap tree. `load` returns the bytes of one file or throws. The
 * root must load and parse; a broken child is counted and skipped.
 */
export async function collectPages(sitemapUrl: string, load: (url: string) => Promise<Buffer>): Promise<Collected> {
  const host = new URL(sitemapUrl).hostname;
  const found = new Map<string, SitemapEntry>();
  const queue: { url: string; depth: number }[] = [{ url: sitemapUrl, depth: 1 }];
  const seen = new Set([sitemapUrl]);
  let files = 0;
  let failures = 0;

  const trim = (): void => {
    const kept = selectPages([...found.values()], SITEMAP_LIMITS.kept);
    found.clear();
    for (const entry of kept) found.set(entry.url, entry);
  };

  for (let next = 0; next < queue.length && files < SITEMAP_LIMITS.files; next++) {
    const { url, depth } = queue[next]!;
    let sitemap: Sitemap | null;
    try {
      files++;
      sitemap = parseSitemap(decodeSitemap(await load(url), SITEMAP_LIMITS.bytes));
      if (!sitemap) throw new Error(`not a sitemap: ${url}`);
    } catch (error) {
      if (url === sitemapUrl || (error as { reason?: string }).reason === 'aborted') throw error;
      failures++;
      continue;
    }
    if (sitemap.kind === 'index') {
      if (depth >= SITEMAP_LIMITS.depth) continue;
      // Most recent first, so that the file limit drops the oldest ones.
      for (const child of [...sitemap.entries].sort(byFreshness)) {
        let target: URL;
        try {
          target = new URL(child.url);
        } catch {
          continue;
        }
        if (!sameHost(target.hostname, host) || seen.has(target.href)) continue;
        seen.add(target.href);
        queue.push({ url: target.href, depth: depth + 1 });
      }
      continue;
    }
    for (const entry of sitemap.entries.slice(0, SITEMAP_LIMITS.urlsPerFile)) {
      const href = pageUrl(entry.url, host);
      if (href === null) continue;
      const known = found.get(href);
      if (!known || byFreshness(entry, known) < 0) found.set(href, { ...entry, url: href });
    }
    if (found.size > 2 * SITEMAP_LIMITS.kept) trim();
  }
  return { entries: [...found.values()], files, failures };
}
