/**
 * What another peer really holds. Announcements and counts prove nothing: a URL
 * is available only after its holder has served it and the public source agrees.
 * See docs/CRAWLER.md, § 7.
 */
import { encode } from './cbor.js';
import { createReader } from './crawler.js';
import {
  decodePage, encodePage, provePage, readIndex, verifyPage, type Marweb, type PageContent, type PageEntry,
} from './format.js';
import { bucketOf, bucketRoots, differingBuckets, type InclusionProof } from './merkle.js';
import { createClient, type ClientOptions } from './net.js';
import { toUtc } from './sitemap.js';

const SERVED_SAMPLE = 3;
const BLOCKS_FOUND = 0.8;
const SECOND_ROUND = { checks: 5, needed: 3 };
export const RECHECK_LIMIT = 20;

/** A peer, as seen from here. */
export interface Holder {
  /** Its manifest.cbor and checkpoints of one site. */
  index(): Promise<{ manifest: Uint8Array; history: Uint8Array }>;
  page(url: string): Promise<{ bytes: Uint8Array; proof: InclusionProof } | null>;
}

/** A copy held here, shown the way a peer will ask for it. */
export function holderOf(copy: Marweb): Holder {
  return {
    index: async () => ({ manifest: encode(copy.manifest), history: encode(copy.checkpoints) }),
    async page(url) {
      const entry = copy.manifest.pages.find((p) => p.url === url);
      if (!entry) return null;
      return { bytes: encodePage(copy.pages.get(entry.hash)!).bytes, proof: provePage(copy, url) };
    },
  };
}

/** The page at the source today: its content, 'refused' if it may not be kept, 'unknown' if it cannot be read. */
export type SourceCheck = (url: string) => Promise<PageContent | 'refused' | 'unknown'>;

export type Verdict =
  | { ok: true; urls: Set<string>; root: string; entries: PageEntry[] }
  | { ok: false; reason: 'bad-index' | 'nothing-in-common' | 'not-served' | 'differs-from-source' | 'source-unreadable' };

const shuffled = <T>(items: readonly T[], random: () => number): T[] => {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
};

/**
 * Share of the copy's blocks found on the public page. The direction matters: a
 * copy must not hold text the public does not see.
 */
export function shareOnSource(copy: PageContent, source: PageContent): number {
  if (copy.blocks.length === 0) return 0;
  const seen = new Set(source.blocks.map(([, text]) => text));
  return copy.blocks.filter(([, text]) => seen.has(text)).length / copy.blocks.length;
}

export async function verifyHolder(input: {
  holder: Holder;
  sitemapUrl: string;
  /** My own reading of the sitemap: URL to lastmod. */
  sitemap: ReadonlyMap<string, string | null>;
  source: SourceCheck;
  /** Unpredictable on purpose, unlike the other draws of the protocol. */
  random?: () => number;
}): Promise<Verdict> {
  const random = input.random ?? Math.random;
  let entries: PageEntry[];
  let root: string;
  try {
    const { manifest, history } = await input.holder.index();
    const read = readIndex(manifest, history);
    if (read.manifest.sitemapUrl !== input.sitemapUrl) return { ok: false, reason: 'bad-index' };
    entries = read.manifest.pages;
    root = read.head.merkleRoot;
  } catch {
    return { ok: false, reason: 'bad-index' };
  }

  // Same URL, same lastmod as what I downloaded myself.
  const claimed = entries.filter((e) => input.sitemap.has(e.url) && toUtc(e.lastmod) === toUtc(input.sitemap.get(e.url)));
  if (claimed.length === 0) return { ok: false, reason: 'nothing-in-common' };
  const urls = new Set(claimed.map((e) => e.url));
  const draw = shuffled(claimed, random);
  const served = new Map<string, PageContent>();

  const fetchFromHolder = async (entry: PageEntry): Promise<PageContent | null> => {
    const known = served.get(entry.url);
    if (known) return known;
    try {
      const answer = await input.holder.page(entry.url);
      if (!answer || answer.proof.url !== entry.url || answer.proof.hash !== entry.hash) return null;
      if (!verifyPage(answer.bytes, answer.proof, root)) return null;
      const content = decodePage(answer.bytes);
      served.set(entry.url, content);
      return content;
    } catch {
      return null;
    }
  };

  for (const entry of draw.slice(0, SERVED_SAMPLE)) {
    if ((await fetchFromHolder(entry)) === null) return { ok: false, reason: 'not-served' };
  }

  let checks = 0;
  let passes = 0;
  for (const entry of draw) {
    const content = await fetchFromHolder(entry);
    if (content === null) return { ok: false, reason: 'not-served' };
    const source = await input.source(entry.url);
    if (source === 'unknown') continue;
    if (source === 'refused') {
      urls.delete(entry.url);
      continue;
    }
    checks++;
    if (shareOnSource(content, source) >= BLOCKS_FOUND) passes++;
    // One confirmation on the first try is enough; after a miss, three out of five.
    if ((checks === 1 && passes === 1) || passes >= SECOND_ROUND.needed) return { ok: true, urls, root, entries };
    if (checks >= SECOND_ROUND.checks) break;
  }
  return { ok: false, reason: checks === 0 ? 'source-unreadable' : 'differs-from-source' };
}

/** Reads source pages under the same rules as the crawler. Close it when done. */
export function sourceCheck(network: ClientOptions = {}): { check: SourceCheck; close(): void } {
  const client = createClient(network);
  const reader = createReader(client);
  return {
    async check(url) {
      try {
        const outcome = await reader.fetchPage({ url, lastmod: null, published: null });
        if (outcome === 'robots' || outcome === 'tdm' || outcome === 'paywall' || outcome === 'auth') return 'refused';
        if (typeof outcome === 'string') return 'unknown';
        // Compare what would be stored, not the raw text.
        return decodePage(encodePage(outcome).bytes);
      } catch {
        return 'unknown';
      }
    },
    close: () => client.close(),
  };
}

/** URLs that two copies both hold with different content. Only the buckets that differ are compared. */
export function divergentUrls(a: readonly PageEntry[], b: readonly PageEntry[]): string[] {
  const buckets = new Set(differingBuckets(bucketRoots(a), bucketRoots(b)));
  if (buckets.size === 0) return [];
  const other = new Map(b.filter((e) => buckets.has(bucketOf(e.url))).map((e) => [e.url, e.hash]));
  return a.filter((e) => other.has(e.url) && other.get(e.url) !== e.hash).map((e) => e.url);
}
