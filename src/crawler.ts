/**
 * Crawls one sitemap: checks what the site allows, picks the pages, fetches them
 * one by one and keeps only what may be kept. See docs/CRAWLER.md.
 */
import { CLEANER_VERSION, extract } from './extract.js';
import { sha256 } from './hash.js';
import { encodePage, MarwebError, MAX_PAGES, normalizeSitemapUrl, type PageInput } from './format.js';
import { createClient, FetchError, type Client, type ClientOptions, type Reply } from './net.js';
import { ALLOW_ALL, parseRobots, parseTdmrep, tdmReserves, type Robots, type TdmRule } from './rules.js';
import {
  collectPages, decodeSitemap, parseSitemap, sameHost, selectPages, SITEMAP_LIMITS, type SitemapEntry,
} from './sitemap.js';

export const DEFAULT_PAGES = 5000;
const MAX_PAGE_BYTES = 5 * 2 ** 20;
/** Stop rather than insist on a site that does not want us. */
const STOP_AFTER_REFUSALS = { atStart: 5, later: 20 };

export type SkipReason =
  | 'robots' | 'tdm' | 'auth' | 'paywall' | 'gone' | 'http-error' | 'redirect' | 'not-html'
  | 'too-large' | 'empty' | 'blocked-address' | 'network';

/** These will not change on a second try; they are remembered when a crawl resumes. */
const DEFINITIVE: ReadonlySet<SkipReason> = new Set<SkipReason>(['paywall', 'gone', 'redirect', 'not-html', 'too-large', 'empty']);

export type RefusalReason = 'robots' | 'tdm' | 'blocked' | 'no-sitemap' | 'unreachable' | 'blocked-address';

/** The whole site is off limits, or there is nothing to crawl. */
export class CrawlRefused extends Error {
  constructor(
    readonly reason: RefusalReason,
    message: string,
  ) {
    super(message);
    this.name = 'CrawlRefused';
  }
}

export interface JournalEntry {
  url: string;
  lastmod: string | null;
  page?: PageInput;
  skip?: SkipReason;
}

/** Lets an interrupted crawl resume. */
export interface Journal {
  get(url: string): JournalEntry | undefined;
  add(entry: JournalEntry): void;
}

export interface Progress {
  done: number;
  total: number;
  kept: number;
}

export interface Plan {
  sitemapUrl: string;
  found: number;
  selected: number;
  /** Time between two requests, Crawl-delay included. */
  delayMs: number;
}

export interface CrawlOptions {
  maxPages?: number;
  signal?: AbortSignal;
  network?: Omit<ClientOptions, 'signal'>;
  /** Called once the sitemap is known. */
  openJournal?: (sitemapUrl: string) => Journal;
  onPlan?: (plan: Plan) => void;
  onProgress?: (progress: Progress) => void;
  /** Called for every page that is kept. */
  onPage?: (sitemapUrl: string, page: PageInput) => void;
  /** Pages of the copy already held: the crawl then refreshes it instead of reading everything again. */
  previous?: (sitemapUrl: string) => Map<string, PageInput> | null;
  /**
   * Called once the pages are picked. Pages obtained elsewhere are used as they
   * are when their lastmod matches; 'wait' stops here, to try again later.
   */
  obtain?: (sitemapUrl: string, entries: readonly SitemapEntry[]) => Promise<Map<string, PageInput> | 'wait'>;
  /** Accept a sitemap that lost more than half of its pages since the last cycle. */
  acceptShrink?: boolean;
  /** When the held copy was last read, so that the monthly review skips no page. */
  lastReadAt?: Date;
  now?: () => Date;
}

export interface CrawlResult {
  sitemapUrl: string;
  pages: PageInput[];
  skipped: Partial<Record<SkipReason, number>>;
  found: number;
  selected: number;
  /** Sums up the selection of this reading, for `stillCurrent`. */
  mark: string;
  /** A page could not be fetched for a passing reason and is worth another try. */
  incomplete: boolean;
  /** Pages taken from `obtain` rather than read at the source. */
  obtained: number;
  /** The last network error met, in the words of the system, to help tell a cut connection from a block. */
  networkError: string | null;
  /**
   * Null when every selected page was handled. 'blocked': the site answered
   * with refusals. 'unreachable': it stopped answering, and nothing says why.
   */
  stopped: null | 'aborted' | 'blocked' | 'unreachable' | 'rate-limited' | 'shrunk' | 'waiting';
}

export interface Origin {
  robots: Robots;
  tdm: TdmRule[];
}

/**
 * Every page is read again at least once a month, whatever the sitemap says.
 * Each page has its day in thirty; `since`, the last reading, catches the days
 * that fell while the site was not read.
 */
export const dueForReview = (url: string, now: Date, since: Date = now): boolean => {
  const day = (date: Date): number => Math.floor(date.getTime() / 86_400_000);
  const today = day(now);
  const first = Math.min(day(since) + 1, today);
  if (today - first >= 29) return true;
  const own = Number.parseInt(sha256(url).slice(0, 8), 16) % 30;
  return (((own - first) % 30) + 30) % 30 <= today - first;
};

const LOGIN = /\/(log[-_]?in|sign[-_]?in|connexion|se[-_]connecter|auth|authenticate|account\/login|sso)(\/|\.|$)/i;

export function toInputUrl(input: string): URL {
  const text = input.trim();
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    url.href = normalizeSitemapUrl(url.href);
    return url;
  } catch (error) {
    throw new CrawlRefused('no-sitemap', error instanceof MarwebError ? error.message : `not an address: ${input}`);
  }
}

function asRefusal(error: unknown, what: string): CrawlRefused {
  if (error instanceof CrawlRefused) return error;
  if (error instanceof FetchError && error.reason === 'blocked-address') {
    return new CrawlRefused('blocked-address', error.message);
  }
  return new CrawlRefused('unreachable', `${what}: ${(error as Error).message}`);
}

/** robots.txt and tdmrep.json of one origin. When they cannot be read, nothing is crawled. */
async function readOrigin(client: Client, origin: string): Promise<Origin> {
  let robots: Robots = ALLOW_ALL;
  let reply: Reply;
  try {
    reply = await client.get(`${origin}/robots.txt`, { maxBytes: 2 ** 20 });
  } catch (error) {
    if (error instanceof FetchError && error.reason === 'aborted') throw error;
    throw asRefusal(error, 'robots.txt');
  }
  if (reply.status === 401 || reply.status === 403) throw new CrawlRefused('blocked', `robots.txt answered ${reply.status}`);
  if (reply.status >= 500 || reply.status === 429) {
    throw new CrawlRefused('unreachable', `robots.txt answered ${reply.status}`);
  }
  if (reply.status === 200) robots = parseRobots(reply.body.toString('utf8'));
  const host = new URL(origin).host;
  if (robots.crawlDelay !== null) client.slowDown(host, robots.crawlDelay * 1000);

  let tdm: TdmRule[] = [];
  const wellKnown = new URL(`${origin}/.well-known/tdmrep.json`);
  if (robots.allows(wellKnown)) {
    try {
      reply = await client.get(wellKnown.href, { maxBytes: 2 ** 20 });
    } catch (error) {
      if (error instanceof FetchError && error.reason === 'aborted') throw error;
      throw asRefusal(error, 'tdmrep.json');
    }
    if (reply.status >= 500 || reply.status === 429) {
      throw new CrawlRefused('unreachable', `tdmrep.json answered ${reply.status}`);
    }
    if (reply.status === 200) {
      const rules = parseTdmrep(reply.body.toString('utf8'));
      // A file that announces JSON but cannot be read is not ignored; an HTML "not found" page is.
      if (rules === null && /json/i.test(reply.headers['content-type'] ?? '')) {
        throw new CrawlRefused('tdm', 'tdmrep.json cannot be read');
      }
      tdm = rules ?? [];
    }
  }
  return { robots, tdm };
}

export function decodeHtml(body: Buffer, contentType: string): string {
  const bom = body[0] === 0xef && body[1] === 0xbb && body[2] === 0xbf ? 'utf-8' : null;
  const header = /charset\s*=\s*"?([\w:.-]+)/i.exec(contentType)?.[1];
  const meta = /<meta[^<>]{0,200}?charset\s*=\s*["']?([\w:.-]+)/i.exec(body.toString('latin1', 0, 4096))?.[1];
  try {
    return new TextDecoder(bom ?? header ?? meta ?? 'utf-8').decode(body);
  } catch {
    return new TextDecoder().decode(body);
  }
}

export interface Reader {
  originOf(url: URL): Promise<Origin>;
  /** Why this URL may not be requested, or null. */
  refusalFor(url: URL): Promise<'robots' | 'tdm' | null>;
  /** Reads one page under every rule. `held` is the copy of it from the last cycle. */
  fetchPage(entry: SitemapEntry, held?: PageInput): Promise<PageInput | SkipReason | 'rate-limited'>;
}

/** Everything that decides whether a page may be read and kept. Also used to check what peers send. */
export function createReader(
  client: Client,
  now: () => Date = () => new Date(),
  onNetworkError?: (message: string) => void,
): Reader {
  const origins = new Map<string, Promise<Origin>>();
  const originOf = (url: URL): Promise<Origin> => {
    let known = origins.get(url.origin);
    if (!known) origins.set(url.origin, (known = readOrigin(client, url.origin)));
    return known;
  };

  const refusalFor = async (url: URL): Promise<'robots' | 'tdm' | null> => {
    try {
      const { robots, tdm } = await originOf(url);
      if (!robots.allows(url)) return 'robots';
      return tdmReserves(tdm, url) ? 'tdm' : null;
    } catch (error) {
      if (!(error instanceof CrawlRefused)) throw error;
      return error.reason === 'tdm' ? 'tdm' : 'robots';
    }
  };

  async function fetchPage(entry: SitemapEntry, held?: PageInput): Promise<PageInput | SkipReason | 'rate-limited'> {
    const url = new URL(entry.url);
    const forbidden = await refusalFor(url);
    if (forbidden !== null) return forbidden;
    let reply: Reply;
    try {
      reply = await client.get(entry.url, {
        maxBytes: MAX_PAGE_BYTES,
        accept: 'text/html,application/xhtml+xml',
        headers: {
          ...(held?.etag ? { 'if-none-match': held.etag } : {}),
          ...(held?.httpLastModified ? { 'if-modified-since': held.httpLastModified } : {}),
        },
        refuseRedirect: async (to) => {
          if (LOGIN.test(to.pathname)) return 'auth';
          return sameHost(to.hostname, url.hostname) ? refusalFor(to) : 'redirect';
        },
      });
    } catch (error) {
      if (!(error instanceof FetchError) || error.reason === 'aborted') throw error;
      if (error.reason === 'redirect') return (error.detail as SkipReason | undefined) ?? 'redirect';
      if (error.reason === 'too-large') return 'too-large';
      if (error.reason === 'blocked-address') return 'blocked-address';
      onNetworkError?.(error.message);
      return 'network';
    }
    if (reply.status === 429) return 'rate-limited';
    if (reply.status === 304 && held) return { ...held, lastmod: entry.lastmod };
    if (reply.status === 401 || reply.status === 403) return 'auth';
    if (reply.status === 402) return 'paywall';
    if (reply.status === 404 || reply.status === 410) return 'gone';
    if (reply.status !== 200) return 'http-error';
    if (String(reply.headers['tdm-reservation'] ?? '').trim() === '1') return 'tdm';
    const type = reply.headers['content-type'] ?? '';
    if (!/^\s*(text\/html|application\/xhtml\+xml)/i.test(type)) return 'not-html';

    const content = extract(decodeHtml(reply.body, type));
    if (content.tdmReserved) return 'tdm';
    if (content.paywall) return 'paywall';
    const length = content.blocks.reduce((sum, [, text]) => sum + text.length, 0);
    if (content.passwordForm && length < 200) return 'auth';
    if (content.blocks.length === 0) return 'empty';

    const header = (value: string | undefined, max: number): string | null =>
      value !== undefined && value.length <= max && /^[\x20-\x7e]*$/.test(value) ? value : null;
    const page: PageInput = {
      url: entry.url,
      title: content.title,
      lang: content.lang,
      blocks: content.blocks,
      fetchedAt: now().toISOString(),
      published: content.published ?? entry.published,
      lastmod: entry.lastmod,
      etag: header(reply.headers.etag, 200),
      httpLastModified: header(reply.headers['last-modified'], 40),
      flags: content.flags,
    };
    try {
      encodePage(page); // size and shape, before it is kept
    } catch (error) {
      if (error instanceof MarwebError) return 'too-large';
      throw error;
    }
    return page;
  }

  return { originOf, refusalFor, fetchPage };
}

/** Fetches a sitemap file, under the same rules as any page. Returns where it really is. */
const sitemapLoader =
  (client: Client, { originOf, refusalFor }: Pick<Reader, 'originOf' | 'refusalFor'>) =>
  async (address: string): Promise<{ url: string; body: Buffer }> => {
    const url = new URL(address);
    const { robots } = await originOf(url);
    if (!robots.allows(url)) throw new CrawlRefused('robots', `robots.txt forbids ${address}`);
    const reply = await client.get(address, {
      maxBytes: SITEMAP_LIMITS.bytes,
      refuseRedirect: async (to) => (sameHost(to.hostname, url.hostname) ? refusalFor(to) : 'other-host'),
    });
    const { status } = reply;
    if (status === 401 || status === 403) throw new CrawlRefused('blocked', `${address} answered ${status}`);
    if (status === 429 || status >= 500) throw new CrawlRefused('unreachable', `${address} answered ${status}`);
    if (status !== 200) throw new CrawlRefused('no-sitemap', `${address} answered ${status}`);
    return { url: reply.url, body: reply.body };
  };

/** What a reading selects, summed up: the same mark means nothing was added, removed or redated. */
const markOf = (entries: readonly SitemapEntry[]): string =>
  sha256(entries.map((e) => `${e.url} ${e.lastmod ?? ''}`).sort().join('\n'));

/**
 * The daily look at a site read less often than that: robots.txt, tdmrep.json
 * and the sitemap, no page. False when a rule now forbids something held, or
 * when the sitemap has moved: the site is then read again, so that a withdrawal
 * or a removal is applied as fast as ever.
 */
export async function stillCurrent(
  held: { sitemapUrl: string; urls: Iterable<string>; mark: string | null },
  options: Pick<CrawlOptions, 'network' | 'signal' | 'maxPages'> = {},
): Promise<boolean> {
  const client = createClient({ ...options.network, signal: options.signal });
  const reader = createReader(client);
  try {
    for (const url of [held.sitemapUrl, ...held.urls]) {
      if ((await reader.refusalFor(new URL(url))) !== null) return false;
    }
    if (held.mark === null) return true;
    const load = sitemapLoader(client, reader);
    const { entries } = await collectPages(held.sitemapUrl, async (url) => (await load(url)).body);
    return markOf(selectPages(entries, Math.min(options.maxPages ?? DEFAULT_PAGES, MAX_PAGES))) === held.mark;
  } catch (error) {
    if (error instanceof FetchError && error.reason === 'aborted') throw error;
    return false; // The full reading says what is wrong.
  } finally {
    client.close();
  }
}

export async function crawl(input: string, options: CrawlOptions = {}): Promise<CrawlResult> {
  const limit = Math.min(options.maxPages ?? DEFAULT_PAGES, MAX_PAGES);
  const now = options.now ?? (() => new Date());
  const client = createClient({ ...options.network, signal: options.signal });
  const { originOf, refusalFor, fetchPage } = createReader(client, now, (message) => {
    result.networkError = message;
  });

  const loadSitemap = sitemapLoader(client, { originOf, refusalFor });

  /**
   * The address may be a sitemap or just a site. Every peer must end up with the
   * same sitemap URL: /sitemap.xml first, else the first robots.txt line in
   * order, and in both cases the URL reached after redirects (www, https).
   */
  const findSitemap = async (address: URL): Promise<string> => {
    let barred: CrawlRefused | null = null;
    const locate = async (candidate: string): Promise<string | null> => {
      try {
        const { url, body } = await loadSitemap(candidate);
        return parseSitemap(decodeSitemap(body, SITEMAP_LIMITS.bytes)) === null ? null : url;
      } catch (error) {
        if (error instanceof FetchError && (error.reason === 'aborted' || error.reason === 'blocked-address')) throw error;
        // A site that blocks us must not be reported as having no sitemap.
        if (error instanceof CrawlRefused && (error.reason === 'blocked' || error.reason === 'unreachable')) barred = error;
        return null;
      }
    };
    const rethrow = (): void => {
      if (barred) throw barred;
    };
    const { robots, tdm } = await originOf(address);
    if (tdmReserves(tdm, new URL('/', address))) throw new CrawlRefused('tdm', 'the site reserves text and data mining');
    if (address.pathname !== '/' || address.search) {
      if (!robots.allows(address)) throw new CrawlRefused('robots', `robots.txt forbids ${address.href}`);
      const direct = await locate(address.href);
      if (direct !== null) return direct;
      // An address that names a sitemap is never replaced by another one.
      if (/sitemap|\.xml(\.gz)?$/i.test(address.pathname)) {
        rethrow();
        throw new CrawlRefused('no-sitemap', `no sitemap at ${address.href}`);
      }
    }
    const usual = new URL('/sitemap.xml', address);
    const declared = robots.sitemaps
      .filter((s) => URL.canParse(s) && sameHost(new URL(s).hostname, address.hostname))
      .sort();
    for (const candidate of [usual.href, ...declared]) {
      if (!robots.allows(new URL(candidate))) continue;
      const found = await locate(candidate);
      if (found !== null) return found;
    }
    if (!robots.allows(new URL('/', address))) throw new CrawlRefused('robots', 'robots.txt forbids this site');
    rethrow();
    throw new CrawlRefused('no-sitemap', `no sitemap found at ${address.origin}`);
  };

  const result: CrawlResult = {
    sitemapUrl: '', pages: [], skipped: {}, found: 0, selected: 0, mark: '', incomplete: false, obtained: 0, networkError: null,
    stopped: null,
  };

  try {
    const address = toInputUrl(input);
    result.sitemapUrl = normalizeSitemapUrl(await findSitemap(address));
    const collected = await collectPages(result.sitemapUrl, async (url) => (await loadSitemap(url)).body);
    const selected = selectPages(collected.entries, limit);
    result.found = collected.entries.length;
    result.selected = selected.length;
    result.mark = markOf(selected);
    if (selected.length === 0) throw new CrawlRefused('no-sitemap', 'the sitemap lists no page of this site');
    const { robots } = await originOf(new URL(result.sitemapUrl));
    options.onPlan?.({
      sitemapUrl: result.sitemapUrl,
      found: result.found,
      selected: result.selected,
      delayMs: Math.max(options.network?.minDelayMs ?? 1000, (robots.crawlDelay ?? 0) * 1000),
    });
    const held = options.previous?.(result.sitemapUrl) ?? null;
    // A sitemap that suddenly lost most of its pages is more likely broken than emptied: wait a cycle.
    if (held && !options.acceptShrink && collected.entries.length < Math.min(held.size, limit) / 2) {
      result.stopped = 'shrunk';
      return result;
    }
    const obtained = (await options.obtain?.(result.sitemapUrl, selected)) ?? new Map<string, PageInput>();
    if (obtained === 'wait') {
      result.stopped = 'waiting';
      return result;
    }
    const journal = options.openJournal?.(result.sitemapUrl);

    let refusals = 0;
    /** The current run of failures holds an explicit refusal (401 or 403). */
    let denied = false;
    for (const [index, entry] of selected.entries()) {
      if (options.signal?.aborted) {
        result.stopped = 'aborted';
        break;
      }
      let outcome: PageInput | SkipReason | 'rate-limited';
      let failed = false;
      const known = journal?.get(entry.url);
      const previous = held?.get(entry.url);
      const offered = obtained.get(entry.url);
      let fromElsewhere = false;
      if (known && known.lastmod === entry.lastmod) {
        // The rules may have changed since the page was fetched.
        outcome = (await refusalFor(new URL(entry.url))) ?? known.page ?? known.skip ?? 'empty';
      } else if (previous && entry.lastmod !== null && previous.lastmod === entry.lastmod && !dueForReview(entry.url, now(), options.lastReadAt)) {
        outcome = (await refusalFor(new URL(entry.url))) ?? previous;
      } else if (offered && offered.lastmod === entry.lastmod) {
        // My own rules still apply to a page someone else read.
        outcome = (await refusalFor(new URL(entry.url))) ?? offered;
        fromElsewhere = outcome === offered;
      } else {
        outcome = await fetchPage(entry, previous);
        failed = outcome === 'auth' || outcome === 'http-error' || outcome === 'network';
        denied ||= outcome === 'auth';
        if (outcome === 'network' || outcome === 'http-error') result.incomplete = true;
        // A passing failure is not a deletion.
        if (previous && (outcome === 'network' || outcome === 'http-error')) outcome = previous;
        else if (typeof outcome !== 'string') journal?.add({ url: entry.url, lastmod: entry.lastmod, page: outcome });
        else if (outcome !== 'rate-limited' && DEFINITIVE.has(outcome)) {
          journal?.add({ url: entry.url, lastmod: entry.lastmod, skip: outcome });
        }
      }
      if (outcome === 'rate-limited') {
        result.stopped = 'rate-limited';
        break;
      }
      if (typeof outcome === 'string') {
        result.skipped[outcome] = (result.skipped[outcome] ?? 0) + 1;
      } else {
        result.pages.push(outcome);
        if (fromElsewhere) result.obtained++;
        options.onPage?.(result.sitemapUrl, outcome);
      }
      if (failed) refusals++;
      else if (typeof outcome !== 'string') {
        refusals = 0;
        denied = false;
      }
      options.onProgress?.({ done: index + 1, total: selected.length, kept: result.pages.length });
      if (refusals >= (result.pages.length === 0 ? STOP_AFTER_REFUSALS.atStart : STOP_AFTER_REFUSALS.later)) {
        result.stopped = denied ? 'blocked' : 'unreachable';
        break;
      }
    }
    return result;
  } catch (error) {
    if (error instanceof FetchError && error.reason === 'aborted') return { ...result, stopped: 'aborted' };
    if (error instanceof CrawlRefused) throw error;
    throw asRefusal(error, 'the site could not be read');
  } finally {
    client.close();
  }
}

export { CLEANER_VERSION };
