/**
 * The data folder: signed copies, one signing key per site, and the journal of
 * a crawl in progress. Nothing here ever leaves the machine by itself.
 */
import {
  appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { CrawlResult, Journal, JournalEntry } from './crawler.js';
import { CLEANER_VERSION } from './extract.js';
import { createMarweb, readMarweb, siteIdOf, type Marweb, type PageInput } from './format.js';
import { generateKeys } from './signature.js';

const JOURNAL_LIFETIME_MS = 24 * 3600 * 1000;

export const dataDir = (): string => process.env['MARWEB_HOME'] || join(homedir(), '.marweb');

/** Two sitemaps of one host are two sites: the name carries both. */
export const siteFile = (dir: string, sitemapUrl: string): string =>
  join(dir, 'sites', `${new URL(sitemapUrl).hostname}.${siteIdOf(sitemapUrl).slice(0, 8)}.marweb`);

const journalFile = (dir: string, sitemapUrl: string): string =>
  join(dir, 'staging', `${siteIdOf(sitemapUrl)}.jsonl`);

/** A key per site, so that copies of two sites cannot be linked by their signatures. */
export function siteKey(dir: string, sitemapUrl: string): string {
  mkdirSync(join(dir, 'keys'), { recursive: true, mode: 0o700 });
  const file = join(dir, 'keys', `${siteIdOf(sitemapUrl)}.key`);
  try {
    writeFileSync(file, generateKeys().privateKey, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  return readFileSync(file, 'utf8').trim();
}

export function openJournal(dir: string, sitemapUrl: string, now = new Date()): Journal {
  mkdirSync(join(dir, 'staging'), { recursive: true });
  const file = journalFile(dir, sitemapUrl);
  const entries = new Map<string, JournalEntry>();
  let fresh = false;
  if (existsSync(file)) {
    const [head = '', ...lines] = readFileSync(file, 'utf8').split('\n');
    try {
      const { cleanerVersion, startedAt } = JSON.parse(head) as { cleanerVersion: string; startedAt: string };
      fresh = cleanerVersion === CLEANER_VERSION && now.getTime() - Date.parse(startedAt) < JOURNAL_LIFETIME_MS;
    } catch {
      fresh = false;
    }
    for (const line of fresh ? lines : []) {
      try {
        const entry = JSON.parse(line) as JournalEntry;
        entries.set(entry.url, entry);
      } catch {
        // A line cut by an interruption is fetched again.
      }
    }
  }
  if (!fresh) writeFileSync(file, `${JSON.stringify({ cleanerVersion: CLEANER_VERSION, startedAt: now.toISOString() })}\n`);
  // Starting on a new line keeps a cut line from swallowing the next one.
  else appendFileSync(file, '\n');
  return {
    get: (url) => entries.get(url),
    add: (entry) => appendFileSync(file, `${JSON.stringify(entry)}\n`),
  };
}

export interface Saved {
  file: string;
  bytes: number;
  /** True when a previous copy was extended. */
  updated: boolean;
}

/**
 * Signs a finished crawl and replaces the copy in one step. An unfinished crawl
 * is not saved: missing pages would be recorded as deletions.
 */
export function saveCrawl(dir: string, result: CrawlResult, now = new Date()): Saved {
  if (result.stopped !== null) throw new Error('the crawl is not finished');
  if (result.pages.length === 0) throw new Error('no page to save');
  mkdirSync(join(dir, 'sites'), { recursive: true });
  const file = siteFile(dir, result.sitemapUrl);
  const previous = existsSync(file) ? readFileSync(file) : null;
  const bytes = createMarweb(previous, {
    sitemapUrl: result.sitemapUrl,
    pages: result.pages,
    cleanerVersion: CLEANER_VERSION,
    createdAt: now.toISOString(),
    privateKey: siteKey(dir, result.sitemapUrl),
  });
  writeFileSync(`${file}.tmp`, bytes);
  renameSync(`${file}.tmp`, file);
  rmSync(journalFile(dir, result.sitemapUrl), { force: true });
  return { file, bytes: bytes.length, updated: previous !== null };
}

/** The saved copy of a site, or null. A damaged file counts as no copy. */
export function readCopy(dir: string, sitemapUrl: string): Marweb | null {
  const file = siteFile(dir, sitemapUrl);
  if (!existsSync(file)) return null;
  try {
    return readMarweb(readFileSync(file));
  } catch {
    return null;
  }
}

/** The pages of a copy, ready to be kept as they are by the next cycle. */
export function pagesOf(copy: Marweb): Map<string, PageInput> {
  return new Map(
    copy.manifest.pages.map((entry) => [entry.url, { ...copy.pages.get(entry.hash)!, ...entry }]),
  );
}

/** What the next cycle may reuse: nothing if the cleaner has changed since. */
export function heldPages(dir: string, sitemapUrl: string): Map<string, PageInput> | null {
  const copy = readCopy(dir, sitemapUrl);
  return copy && copy.checkpoints.at(-1)!.cleanerVersion === CLEANER_VERSION ? pagesOf(copy) : null;
}

/** Pages already read by a crawl that is not finished. */
export function stagedPages(dir: string, sitemapUrl: string): PageInput[] {
  const file = journalFile(dir, sitemapUrl);
  if (!existsSync(file)) return [];
  const pages: PageInput[] = [];
  for (const line of readFileSync(file, 'utf8').split('\n').slice(1)) {
    try {
      const { page } = JSON.parse(line) as JournalEntry;
      if (page) pages.push(page);
    } catch {
      // An empty or cut line.
    }
  }
  return pages;
}

/** Erases the copy and the work in progress: the site refused, or it is no longer followed. */
export function removeCopy(dir: string, sitemapUrl: string): void {
  rmSync(siteFile(dir, sitemapUrl), { force: true });
  rmSync(journalFile(dir, sitemapUrl), { force: true });
}

/** For a refusal that arrives before the sitemap is known. Returns how many copies were erased. */
export function removeHostCopies(dir: string, host: string): number {
  const folder = join(dir, 'sites');
  if (!existsSync(folder)) return 0;
  const bare = (name: string): string => name.replace(/^www\./, '');
  const files = readdirSync(folder).filter((f) => /\.[0-9a-f]{8}\.marweb$/.test(f) && bare(f.slice(0, -16)) === bare(host));
  for (const file of files) rmSync(join(folder, file), { force: true });
  return files.length;
}
