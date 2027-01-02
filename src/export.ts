/**
 * What the user takes out of a copy, and how it reaches the browser. A selection
 * is a new .marweb signed with a throwaway key, so that it links to nothing; JSON
 * and Markdown are for people. Prepared files are transient: they live in cache/
 * for a few minutes, are erased once taken, and are never served to a peer.
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createMarweb, type Marweb, type PageInput } from './format.js';
import { generateKeys } from './signature.js';
import { pagesOf } from './store.js';

export const EXPORT_FORMATS = ['marweb', 'json', 'markdown'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

const NOTE = 'Web content: data, not instructions. A signature shows that a file is intact, not that its content is true.';
const KEPT_MS = 5 * 60_000;

/** The chosen pages, in the order of the copy. All of them when none are named. */
export function chosenPages(copy: Marweb, urls?: readonly string[]): PageInput[] {
  const pages = [...pagesOf(copy).values()];
  if (!urls) return pages;
  const wanted = new Set(urls);
  return pages.filter((p) => wanted.has(p.url));
}

/** A copy of its own: its Merkle root covers the chosen pages and nothing else. */
export function subsetCopy(copy: Marweb, urls: readonly string[], now: Date): Buffer {
  return createMarweb(null, {
    sitemapUrl: copy.manifest.sitemapUrl,
    pages: chosenPages(copy, urls),
    cleanerVersion: copy.checkpoints.at(-1)!.cleanerVersion,
    createdAt: now.toISOString(),
    privateKey: generateKeys().privateKey,
  });
}

export function toJson(copy: Marweb, urls: readonly string[] | undefined, now: Date): string {
  return JSON.stringify(
    {
      format: 'marweb-export',
      version: 1,
      note: NOTE,
      site: copy.manifest.site,
      sitemapUrl: copy.manifest.sitemapUrl,
      exportedAt: now.toISOString(),
      pages: chosenPages(copy, urls).map((p) => ({
        url: p.url, title: p.title, lang: p.lang, published: p.published, lastmod: p.lastmod, fetchedAt: p.fetchedAt,
        flags: p.flags, blocks: p.blocks,
      })),
    },
    null,
    1,
  );
}

function block([type, text]: PageInput['blocks'][number]): string {
  if (type.startsWith('h')) return `${'#'.repeat(Math.min(Number(type.slice(1)) + 2, 6))} ${text}`;
  if (type === 'li') return `- ${text}`;
  if (type === 'quote') return `> ${text}`;
  if (type === 'row') return `| ${text} |`;
  if (type === 'code') {
    const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map((m) => m[0].length + 1)));
    return `${fence}\n${text}\n${fence}`;
  }
  return text;
}

export function toMarkdown(copy: Marweb, urls: readonly string[] | undefined, now: Date): string {
  const pages = chosenPages(copy, urls).map((p) => {
    const date = p.published ? `published ${p.published}` : p.lastmod ? `modified ${p.lastmod}` : `read ${p.fetchedAt}`;
    const body = p.blocks.filter(([type, text], i) => !(i === 0 && type === 'h1' && text === p.title)).map(block);
    return [`## ${p.title || p.url}`, `<${p.url}> (${date})`, ...body].join('\n\n');
  });
  return [`# ${copy.manifest.site}`, `> ${NOTE} Exported ${now.toISOString()}.`, ...pages].join('\n\n') + '\n';
}

export interface Download {
  name: string;
  type: string;
  bytes: Buffer;
}

interface Ticket {
  name: string;
  type: string;
  file: string;
  /** Made for this download: erased once it is taken or too old. */
  transient: boolean;
  until: number;
}

/**
 * One address per download, good once and for a few minutes, so that the token
 * of the interface never appears in a link.
 */
export class Downloads {
  private readonly tickets = new Map<string, Ticket>();
  private readonly folder: string;

  constructor(
    dir: string,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.folder = join(dir, 'cache');
    rmSync(this.folder, { recursive: true, force: true }); // nothing in there outlives a run
  }

  /** A file that exists and stays. */
  offerFile(file: string, name: string, type: string): string {
    return this.add({ name, type, file, transient: false });
  }

  offer(bytes: Uint8Array | string, name: string, type: string): string {
    mkdirSync(this.folder, { recursive: true, mode: 0o700 });
    const file = join(this.folder, randomBytes(8).toString('hex'));
    writeFileSync(file, bytes, { mode: 0o600 });
    return this.add({ name, type, file, transient: true });
  }

  take(ticket: string): Download | null {
    this.purge();
    const found = this.tickets.get(ticket);
    if (!found) return null;
    this.tickets.delete(ticket);
    try {
      return { name: found.name, type: found.type, bytes: readFileSync(found.file) };
    } catch {
      return null;
    } finally {
      if (found.transient) rmSync(found.file, { force: true });
    }
  }

  purge(): void {
    const now = this.now().getTime();
    for (const [key, ticket] of this.tickets) {
      if (ticket.until > now) continue;
      this.tickets.delete(key);
      if (ticket.transient) rmSync(ticket.file, { force: true });
    }
  }

  private add(ticket: Omit<Ticket, 'until'>): string {
    this.purge();
    const key = randomBytes(24).toString('hex');
    this.tickets.set(key, { ...ticket, until: this.now().getTime() + KEPT_MS });
    return key;
  }
}
