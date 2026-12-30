/**
 * Full-text search over the local copies, with SQLite FTS5 (part of Node). The
 * index is derived from the .marweb files: deleting it loses nothing. A query
 * never leaves this process. See docs/TOOL.md.
 *
 * The text is stored once, compressed; the full-text table keeps only its index
 * (contentless), which divides the size on disk by about three.
 */
import { DatabaseSync } from 'node:sqlite';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { encodePage, type Block, type PageContent } from './format.js';
import { toUtc } from './sitemap.js';

export interface IndexedPage extends PageContent {
  url: string;
  fetchedAt: string;
  published?: string | null;
  lastmod?: string | null;
  flags?: string[];
}

export type DateKind = 'published' | 'modified' | 'fetched';

export interface PageRecord {
  url: string;
  site: string;
  title: string;
  hash: string;
  date: string;
  dateKind: DateKind;
  fetchedAt: string;
  /** peerId of the key that signed the copy, or null while the crawl is not finished. */
  signedBy: string | null;
  flags: string[];
}

export interface Source extends PageRecord {
  passage: string;
}

export interface Query {
  q?: string;
  site?: string;
  sort?: 'relevance' | 'date';
  since?: string;
  limit?: number;
}

export const DEFAULT_RESULTS = 5;
export const MAX_RESULTS = 20;
const PASSAGE_CHARS = 800;
const PASSAGE_BLOCKS = 3;
const PASSAGES_PER_PAGE = 2;

/** Lower case without accents, as the index compares words. */
const fold = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const wordsOf = (text: string): string[] => fold(text).match(/[\p{L}\p{N}]+/gu) ?? [];

export interface Term {
  word: string;
  prefix: boolean;
}

/** Words of four letters or more also match longer ones; a final plural mark is dropped first. */
export function terms(q: string): Term[] {
  const all = wordsOf(q);
  const useful = all.filter((w) => w.length > 1);
  return (useful.length > 0 ? useful : all).slice(0, 12).map((w) => {
    if (w.length < 4) return { word: w, prefix: false };
    return { word: w.length >= 5 && /[sx]$/.test(w) ? w.slice(0, -1) : w, prefix: true };
  });
}

const matches = (words: string[], term: Term): boolean =>
  words.some((w) => (term.prefix ? w.startsWith(term.word) : w === term.word));

/** One or two short runs of consecutive blocks around the words searched for. */
export function passages(blocks: readonly Block[], wanted: readonly Term[]): string[] {
  const scores = blocks.map(([, text]) => {
    const words = wordsOf(text);
    return wanted.filter((t) => matches(words, t)).length;
  });
  const used = new Set<number>();
  const take = (start: number): string => {
    let out = blocks[start]![1];
    used.add(start);
    for (let i = start + 1; i < start + PASSAGE_BLOCKS && i < blocks.length; i++) {
      if (used.has(i) || out.length + blocks[i]![1].length + 1 > PASSAGE_CHARS) break;
      out += `\n${blocks[i]![1]}`;
      used.add(i);
    }
    if (out.length <= PASSAGE_CHARS) return out;
    const cut = out.slice(0, PASSAGE_CHARS - 1);
    return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), PASSAGE_CHARS / 2))}…`;
  };

  const ranked = scores.map((score, i) => [score, i] as const).filter(([s]) => s > 0).sort(([a, i], [b, j]) => b - a || i - j);
  const found: string[] = [];
  for (const [, index] of ranked) {
    if (found.length === PASSAGES_PER_PAGE) break;
    if (!used.has(index)) found.push(take(index));
  }
  if (found.length > 0 || blocks.length === 0) return found;
  const body = blocks.findIndex(([type]) => !type.startsWith('h'));
  return [take(Math.max(0, body))];
}

export const bareHost = (site: string): string => {
  const text = site.trim().toLowerCase();
  const host = URL.canParse(text) && text.includes('://') ? new URL(text).hostname : text.replace(/\/.*$/, '');
  return host.replace(/^www\./, '');
};

interface Row {
  url: string;
  site: string;
  title: string;
  hash: string;
  date: string;
  dateKind: DateKind;
  fetchedAt: string;
  signedBy: string | null;
  flags: string;
  lang: string;
  blocks: Uint8Array;
}

const pack = (blocks: readonly Block[]): Buffer => deflateRawSync(JSON.stringify(blocks));
const unpack = (stored: Uint8Array): Block[] => JSON.parse(inflateRawSync(stored).toString('utf8')) as Block[];

const record = (row: Row): PageRecord => ({
  url: row.url,
  site: row.site,
  title: row.title,
  hash: row.hash,
  date: row.date,
  dateKind: row.dateKind,
  fetchedAt: row.fetchedAt,
  signedBy: row.signedBy,
  flags: JSON.parse(row.flags) as string[],
});

export class SearchIndex {
  private readonly db: DatabaseSync;

  constructor(file = ':memory:') {
    this.db = new DatabaseSync(file);
    // secure_delete: a page taken off the index is overwritten, not only unlinked.
    this.db.exec(`
      PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS pages (
        id INTEGER PRIMARY KEY, sitemap TEXT NOT NULL, site TEXT NOT NULL, url TEXT NOT NULL,
        title TEXT NOT NULL, hash TEXT NOT NULL, date TEXT NOT NULL, dateKind TEXT NOT NULL,
        fetchedAt TEXT NOT NULL, signedBy TEXT, flags TEXT NOT NULL, lang TEXT NOT NULL, blocks BLOB NOT NULL,
        UNIQUE (sitemap, url));
      CREATE INDEX IF NOT EXISTS pages_by_site ON pages (site, date);
      CREATE INDEX IF NOT EXISTS pages_by_hash ON pages (hash);
      CREATE VIRTUAL TABLE IF NOT EXISTS fts USING fts5 (
        title, body, content = '', contentless_delete = 1, tokenize = "unicode61 remove_diacritics 2");
      CREATE TABLE IF NOT EXISTS copies (sitemap TEXT PRIMARY KEY, stamp TEXT NOT NULL);
    `);
  }

  put(sitemapUrl: string, page: IndexedPage, signedBy: string | null = null): void {
    const old = this.db.prepare('SELECT id FROM pages WHERE sitemap = ? AND url = ?').get(sitemapUrl, page.url) as
      | { id: number }
      | undefined;
    if (old) {
      this.db.prepare('DELETE FROM fts WHERE rowid = ?').run(old.id);
      this.db.prepare('DELETE FROM pages WHERE id = ?').run(old.id);
    }
    const modified = toUtc(page.lastmod);
    const [date, dateKind]: [string, DateKind] = page.published
      ? [page.published, 'published']
      : modified
        ? [modified, 'modified']
        : [page.fetchedAt, 'fetched'];
    const { hash } = encodePage(page);
    const { lastInsertRowid } = this.db
      .prepare(
        `INSERT INTO pages (sitemap, site, url, title, hash, date, dateKind, fetchedAt, signedBy, flags, lang, blocks)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        sitemapUrl, bareHost(new URL(sitemapUrl).hostname), page.url, page.title, hash, date, dateKind, page.fetchedAt,
        signedBy, JSON.stringify(page.flags ?? []), page.lang, pack(page.blocks),
      );
    this.db
      .prepare('INSERT INTO fts (rowid, title, body) VALUES (?, ?, ?)')
      .run(lastInsertRowid, page.title, page.blocks.map(([, text]) => text).join('\n'));
  }

  private transaction(run: () => void): void {
    this.db.exec('BEGIN');
    try {
      run();
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  private clear(sitemapUrl: string): void {
    this.db.prepare('DELETE FROM fts WHERE rowid IN (SELECT id FROM pages WHERE sitemap = ?)').run(sitemapUrl);
    this.db.prepare('DELETE FROM pages WHERE sitemap = ?').run(sitemapUrl);
    this.db.prepare('DELETE FROM copies WHERE sitemap = ?').run(sitemapUrl);
  }

  /** Replaces what is indexed for one site by the content of its copy. */
  replace(sitemapUrl: string, pages: Iterable<IndexedPage>, signedBy: string | null, stamp: string): void {
    this.transaction(() => {
      this.clear(sitemapUrl);
      for (const page of pages) this.put(sitemapUrl, page, signedBy);
      this.db.prepare('INSERT INTO copies (sitemap, stamp) VALUES (?, ?)').run(sitemapUrl, stamp);
    });
  }

  remove(sitemapUrl: string): void {
    this.transaction(() => this.clear(sitemapUrl));
    // Merging the segments drops the words of the removed pages from the file.
    this.db.exec("INSERT INTO fts (fts) VALUES ('optimize')");
  }

  /** Which version of the copy is indexed. */
  stamp(sitemapUrl: string): string | null {
    const row = this.db.prepare('SELECT stamp FROM copies WHERE sitemap = ?').get(sitemapUrl) as { stamp: string } | undefined;
    return row?.stamp ?? null;
  }

  sitemaps(): string[] {
    const rows = this.db.prepare('SELECT sitemap FROM pages UNION SELECT sitemap FROM copies').all() as { sitemap: string }[];
    return rows.map((r) => r.sitemap);
  }

  search(query: Query): Source[] {
    const limit = Math.min(Math.max(1, Math.trunc(query.limit ?? DEFAULT_RESULTS)), MAX_RESULTS);
    const wanted = terms(query.q ?? '');
    const byDate = query.sort === 'date';
    // Without words, only "the latest pages of a site" makes sense.
    if (wanted.length === 0 && !(byDate && query.site)) return [];

    const where: string[] = [];
    const values: (string | number)[] = [];
    if (wanted.length > 0) {
      where.push('fts MATCH ?');
      values.push(wanted.map((t) => `"${t.word}"${t.prefix ? '*' : ''}`).join(' AND '));
    }
    if (query.site) {
      where.push('p.site = ?');
      values.push(bareHost(query.site));
    }
    if (query.since) {
      where.push('p.date >= ?');
      values.push(query.since);
    }
    const from = wanted.length > 0 ? 'fts JOIN pages p ON p.id = fts.rowid' : 'pages p';
    const order = byDate ? 'p.date DESC' : 'bm25(fts, 4.0, 1.0), p.date DESC';
    const rows = this.db
      .prepare(`SELECT p.* FROM ${from} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ?`)
      .all(...values, limit) as unknown as Row[];

    const sources: Source[] = [];
    for (const row of rows) {
      for (const passage of passages(unpack(row.blocks), wanted)) {
        if (sources.length === limit) return sources;
        sources.push({ ...record(row), passage });
      }
    }
    return sources;
  }

  /** A whole page, by the hash of its content. */
  page(hash: string): (PageRecord & PageContent) | null {
    const row = this.db.prepare('SELECT * FROM pages WHERE hash = ? LIMIT 1').get(hash) as unknown as Row | undefined;
    return row ? { ...record(row), lang: row.lang, blocks: unpack(row.blocks) } : null;
  }

  close(): void {
    this.db.close();
  }
}
