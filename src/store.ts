/**
 * The data folder: signed copies, one signing key per site, and the journal of
 * a crawl in progress. Nothing here ever leaves the machine by itself.
 */
import {
  appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { CrawlResult, Journal, JournalEntry } from './crawler.js';
import { CLEANER_VERSION } from './extract.js';
import { createMarweb, siteIdOf } from './format.js';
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
