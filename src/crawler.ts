/**
 * Crawls one sitemap: checks what the site allows, picks the pages, fetches them
 * one by one and keeps only what may be kept. See docs/CRAWLER.md.
 */
import { CLEANER_VERSION, extract } from './extract.js';
import { sha256 } from './hash.js';
import { encodePage, MarwebError, MAX_PAGES, normalizeSitemapUrl, type PageInput } from './format.js';
import { createClient, FetchError, type Client, type ClientOptions, type Reply } from './net.js';
import { ALLOW_ALL, parseRobots, parseTdmrep, tdmReserves, type Robots, type TdmRule } from './rules.js';
import type { Block as Blocking, Motif } from './registry.js';
import {
  canonicalize, collectPages, decodeSitemap, pageUrl, parseSitemap, sameHost, selectPages, SITEMAP_LIMITS, type SitemapEntry,
} from './sitemap.js';

export const DEFAULT_PAGES = 5000;
const MAX_PAGE_BYTES = 5 * 2 ** 20;
/** Stop rather than insist on a site that does not want us. */
const STOP_AFTER_REFUSALS = { atStart: 5, later: 20 };
/** Without a sitemap, pages further than this from the first one are not looked for. */
const MAX_DEPTH = 6;
/** Requests beyond the page cap that may be spent on pages that are not kept. */
const SPARE_REQUESTS = 200;
/** Links that act rather than show, or that multiply one page without end. */
const TRAP = /[?&](replytocom|add-to-cart|action|sessionid|phpsessid|sid|share)=/i;
/** What a page of challenge looks like. Only ever looked for in an answer that already refuses. */
const CHALLENGE = /cf-chl|cf_chl_|g-recaptcha|h-captcha|captcha-delivery|<title>\s*(just a moment|attention required)/i;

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
    /** What the site or the network did, in the words of the register. */
    readonly block?: Blocking,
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
  /** Links of the page, kept only for a site that has no sitemap. */
  links?: string[];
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
  /** Called for every page that is kept, with its size once encoded. */
  onPage?: (sitemapUrl: string, page: PageInput, bytes: number) => void;
  /**
   * Follow the links of the site when it has no sitemap ('fallback'), or
   * without looking for one ('only'). Left out, a site must have a sitemap.
   */
  discover?: 'fallback' | 'only';
  /** Stop keeping pages beyond this many bytes of encoded content. */
  maxBytes?: number;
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
  /** The pages were found by following links: there is no sitemap. */
  discovered: boolean;
  /** Every selected page has a date in the sitemap: a look at it says whether the site moved. */
  dated: boolean;
  /** Pages were left out because they did not fit in `maxBytes`. */
  truncated: boolean;
  /** Why the reading was stopped by the site or the network. */
  block: Blocking | null;
  /** The last network error met, in the words of the system, to help tell a cut connection from a block. */
  networkError: string | null;
  /**
   * Null when every selected page was handled. 'blocked': the site answered
   * with refusals. 'unreachable': it stopped answering, and nothing says why.
   */
  stopped: null | 'aborted' | 'blocked' | 'unreachable' | 'rate-limited' | 'shrunk' | 'waiting';
}

/** An address that says it is a sitemap is taken at its word. */
const namesSitemap = (address: URL): boolean => /sitemap|\.xml(\.gz)?$/i.test(address.pathname);

export interface Origin {
  robots: Robots;
  tdm: TdmRule[];
  /** Sums up both files: the same mark means the rules have not moved. */
  mark: string;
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
    canonicalize(url);
    url.href = normalizeSitemapUrl(url.href);
    return url;
  } catch (error) {
    throw new CrawlRefused('no-sitemap', error instanceof MarwebError ? error.message : `not an address: ${input}`);
  }
}

const networkMotif = (message: string): Motif =>
  /ENOTFOUND|EAI_AGAIN|ETIMEDOUT|no answer in/i.test(message) ? 'dns_timeout' : 'other';

/** What an answer that refuses says: a challenge, a sign-in, or a plain no. */
function denialOf(reply: Reply): Blocking {
  const via = /cloudflare/i.test(String(reply.headers.server ?? '')) ? ' (Cloudflare)' : '';
  const detail = `HTTP ${reply.status}${via}`;
  const challenged =
    String(reply.headers['cf-mitigated'] ?? '') === 'challenge' || CHALLENGE.test(reply.body.toString('latin1', 0, 65536));
  if (challenged) return { motif: 'captcha', detail };
  return { motif: reply.status === 401 ? 'http_401' : reply.status === 403 ? 'http_403' : 'other', detail };
}

function asRefusal(error: unknown, what: string): CrawlRefused {
  if (error instanceof CrawlRefused) return error;
  if (error instanceof FetchError && error.reason === 'blocked-address') {
    return new CrawlRefused('blocked-address', error.message);
  }
  const { message } = error as Error;
  return new CrawlRefused('unreachable', `${what}: ${message}`, { motif: networkMotif(message), detail: `${what}: ${message}` });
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
  if (reply.status === 401 || reply.status === 403) {
    throw new CrawlRefused('blocked', `robots.txt answered ${reply.status}`, denialOf(reply));
  }
  if (reply.status >= 500 || reply.status === 429) {
    throw new CrawlRefused('unreachable', `robots.txt answered ${reply.status}`, denialOf(reply));
  }
  if (reply.status === 200) robots = parseRobots(reply.body.toString('utf8'));
  let mark = `${reply.status} ${sha256(reply.body)}`;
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
      throw new CrawlRefused('unreachable', `tdmrep.json answered ${reply.status}`, denialOf(reply));
    }
    mark += ` ${reply.status} ${reply.status === 200 ? sha256(reply.body) : ''}`;
    if (reply.status === 200) {
      const rules = parseTdmrep(reply.body.toString('utf8'));
      // A file that announces JSON but cannot be read is not ignored; an HTML "not found" page is.
      if (rules === null && /json/i.test(reply.headers['content-type'] ?? '')) {
        throw new CrawlRefused('tdm', 'tdmrep.json cannot be read');
      }
      tdm = rules ?? [];
    }
  }
  return { robots, tdm, mark: sha256(mark) };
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
  /**
   * Reads one page under every rule. `held` is the copy of it from the last
   * cycle. `visit` is for a site without sitemap: it receives where the request
   * ended up and the links found there, and the page's wishes about robots count.
   */
  fetchPage(
    entry: SitemapEntry,
    held?: PageInput,
    visit?: (url: string, links: string[]) => void,
  ): Promise<PageInput | SkipReason | 'rate-limited'>;
}

/** Everything that decides whether a page may be read and kept. Also used to check what peers send. */
export function createReader(
  client: Client,
  now: () => Date = () => new Date(),
  onNetworkError?: (message: string) => void,
  onDenied?: (block: Blocking) => void,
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

  async function fetchPage(
    entry: SitemapEntry,
    held?: PageInput,
    visit?: (url: string, links: string[]) => void,
  ): Promise<PageInput | SkipReason | 'rate-limited'> {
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
    if (reply.status === 401 || reply.status === 403) {
      onDenied?.(denialOf(reply));
      return 'auth';
    }
    // A challenge can come with "unavailable": it refuses robots all the same.
    if (reply.status === 503 && denialOf(reply).motif === 'captcha') {
      onDenied?.(denialOf(reply));
      return 'auth';
    }
    if (reply.status === 402) return 'paywall';
    if (reply.status === 404 || reply.status === 410) return 'gone';
    if (reply.status !== 200) return 'http-error';
    if (String(reply.headers['tdm-reservation'] ?? '').trim() === '1') return 'tdm';
    const type = reply.headers['content-type'] ?? '';
    if (!/^\s*(text\/html|application\/xhtml\+xml)/i.test(type)) return 'not-html';

    const content = extract(decodeHtml(reply.body, type));
    if (content.tdmReserved) return 'tdm';
    const wishes = String(reply.headers['x-robots-tag'] ?? '').toLowerCase();
    if (visit) {
      const follow = !content.nofollow && !/nofollow|none/.test(wishes);
      const base = URL.canParse(content.base ?? '', reply.url) ? new URL(content.base ?? '', reply.url).href : reply.url;
      const host = new URL(reply.url).hostname;
      const links = follow
        ? content.links.flatMap((link) => (URL.canParse(link, base) ? pageUrl(new URL(link, base).href, host) ?? [] : []))
        : [];
      visit(reply.url, [...new Set(links)]);
      // A sitemap is an invitation to index what it lists; a link is not.
      if (content.noindex || /noindex|none/.test(wishes)) return 'robots';
    }
    if (content.paywall) return 'paywall';
    const length = content.blocks.reduce((sum, [, text]) => sum + text.length, 0);
    if (content.passwordForm && length < 200) return 'auth';
    if (content.blocks.length === 0) return 'empty';

    const header = (value: string | undefined, max: number): string | null =>
      value !== undefined && value.length <= max && /^[\x20-\x7e]*$/.test(value) ? value : null;
    const page: PageInput = {
      // Without a sitemap, the address a page settles at is its name.
      url: visit ? pageUrl(reply.url, url.hostname) ?? entry.url : entry.url,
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
    if (status === 401 || status === 403) throw new CrawlRefused('blocked', `${address} answered ${status}`, denialOf(reply));
    if (status === 429 || status >= 500) {
      throw new CrawlRefused('unreachable', `${address} answered ${status}`, denialOf(reply));
    }
    if (status !== 200) throw new CrawlRefused('no-sitemap', `${address} answered ${status}`);
    return { url: reply.url, body: reply.body };
  };

/** What a reading selects, summed up: the same mark means nothing was added, removed or redated. */
const markOf = (entries: readonly SitemapEntry[]): string =>
  sha256(entries.map((e) => `${e.url} ${e.lastmod ?? ''}`).sort().join('\n'));

/**
 * What the rules of a site say about one address today, reading robots.txt and
 * tdmrep.json only. For a site that is not read: nothing else is asked of it.
 */
export async function checkRules(
  address: string,
  options: Pick<CrawlOptions, 'network' | 'signal'> = {},
): Promise<{ verdict: 'allowed' | 'robots' | 'tdm' | 'blocked' | 'unreadable'; mark: string }> {
  const client = createClient({ ...options.network, signal: options.signal });
  try {
    const url = toInputUrl(address);
    const { robots, tdm, mark } = await createReader(client).originOf(url);
    return { verdict: !robots.allows(url) ? 'robots' : tdmReserves(tdm, url) ? 'tdm' : 'allowed', mark };
  } catch (error) {
    if (error instanceof FetchError && error.reason === 'aborted') throw error;
    const reason = error instanceof CrawlRefused ? error.reason : null;
    // 'unreadable' says nothing about the site: it may be my own connection.
    return { verdict: reason === 'tdm' || reason === 'blocked' ? reason : 'unreadable', mark: '' };
  } finally {
    client.close();
  }
}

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
  const { originOf, refusalFor, fetchPage } = createReader(
    client,
    now,
    (message) => {
      result.networkError = message;
    },
    (block) => {
      result.block = block;
    },
  );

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
      if (namesSitemap(address)) {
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
    discovered: false, dated: false, truncated: false, block: null, stopped: null,
  };

  /** Where a walk through the links begins: the page is read once and used by the walk. */
  interface Start {
    entry: SitemapEntry;
    outcome: PageInput | SkipReason | 'rate-limited';
    url: string;
    links: string[];
  }
  const openStart = async (address: URL): Promise<Start> => {
    const { robots, tdm } = await originOf(address);
    if (tdmReserves(tdm, new URL('/', address))) throw new CrawlRefused('tdm', 'the site reserves text and data mining');
    if (!robots.allows(address)) throw new CrawlRefused('robots', `robots.txt forbids ${address.href}`);
    const start: Start = { entry: { url: address.href, lastmod: null, published: null }, outcome: 'empty', url: address.href, links: [] };
    start.outcome = await fetchPage(start.entry, undefined, (url, links) => Object.assign(start, { url, links }));
    const { outcome } = start;
    if (outcome === 'robots' && start.links.length === 0) throw new CrawlRefused('robots', `robots forbid ${address.href}`);
    if (outcome === 'tdm') throw new CrawlRefused('tdm', 'the site reserves text and data mining');
    if (outcome === 'auth') throw new CrawlRefused('blocked', `${address.href} refused the request`, result.block ?? undefined);
    if (outcome === 'network' || outcome === 'http-error' || outcome === 'rate-limited') {
      const detail = outcome === 'network' ? result.networkError ?? 'network error' : outcome;
      throw new CrawlRefused('unreachable', `${address.href}: ${detail}`, { motif: networkMotif(detail), detail });
    }
    if (outcome === 'gone' || outcome === 'not-html' || outcome === 'redirect' || outcome === 'blocked-address' || outcome === 'too-large') {
      throw new CrawlRefused('no-sitemap', `no sitemap and no page to start from at ${address.href}`);
    }
    return start;
  };

  try {
    const address = toInputUrl(input);
    let start: Start | null = null;
    let selected: SitemapEntry[] = [];
    let total = 0;
    if (options.discover !== 'only') {
      try {
        result.sitemapUrl = normalizeSitemapUrl(await findSitemap(address));
      } catch (error) {
        const missing = error instanceof CrawlRefused && error.reason === 'no-sitemap';
        if (!missing || options.discover !== 'fallback' || namesSitemap(address)) throw error;
        start = await openStart(address);
      }
    } else start = await openStart(address);

    if (start) {
      result.discovered = true;
      // The walk starts at one page; a refresh keeps the name the site was given the first time.
      result.sitemapUrl = normalizeSitemapUrl(options.discover === 'only' ? address.href : start.url);
      selected = [start.entry];
    } else {
      const collected = await collectPages(result.sitemapUrl, async (url) => (await loadSitemap(url)).body);
      selected = selectPages(collected.entries, limit);
      total = collected.entries.length;
      result.found = total;
      result.mark = markOf(selected);
      if (selected.length === 0) throw new CrawlRefused('no-sitemap', 'the sitemap lists no page of this site');
    }
    result.selected = selected.length;

    const { robots } = await originOf(new URL(result.sitemapUrl));
    options.onPlan?.({
      sitemapUrl: result.sitemapUrl,
      found: result.found,
      selected: result.selected,
      delayMs: Math.max(options.network?.minDelayMs ?? 1000, (robots.crawlDelay ?? 0) * 1000),
    });
    const held = options.previous?.(result.sitemapUrl) ?? null;
    // A sitemap that suddenly lost most of its pages is more likely broken than emptied: wait a cycle.
    if (!start && held && !options.acceptShrink && total < Math.min(held.size, limit) / 2) {
      result.stopped = 'shrunk';
      return result;
    }
    const obtained = (start ? null : await options.obtain?.(result.sitemapUrl, selected)) ?? new Map<string, PageInput>();
    if (obtained === 'wait') {
      result.stopped = 'waiting';
      return result;
    }
    const journal = options.openJournal?.(result.sitemapUrl);

    let refusals = 0;
    /** A page that was kept without a date in the sitemap. */
    let undated = false;
    /** The current run of failures holds an explicit refusal (401 or 403). */
    let denied = false;
    let bytes = 0;
    const kept = new Set<string>();
    const seen = new Set(selected.map((e) => e.url));
    const depth = new Map<string, number>();

    /** False when the page does not fit in the space that is left. */
    const keep = (page: PageInput): boolean => {
      if (kept.has(page.url)) return true;
      const size = encodePage(page).bytes.length;
      if (options.maxBytes !== undefined && bytes + size > options.maxBytes) {
        result.truncated = true;
        return false;
      }
      bytes += size;
      kept.add(page.url);
      result.pages.push(page);
      options.onPage?.(result.sitemapUrl, page, size);
      return true;
    };

    // Without a sitemap, `selected` grows while it is walked: breadth first.
    for (let index = 0; index < selected.length; index++) {
      if (start && (result.pages.length >= limit || index >= limit + SPARE_REQUESTS)) break;
      const entry = selected[index]!;
      if (options.signal?.aborted) {
        result.stopped = 'aborted';
        break;
      }
      let outcome: PageInput | SkipReason | 'rate-limited';
      let failed = false;
      let links: string[] = [];
      const known = journal?.get(entry.url);
      const previous = held?.get(entry.url);
      const offered = obtained.get(entry.url);
      let fromElsewhere = false;
      if (start && index === 0) {
        outcome = start.outcome;
        links = start.links;
        seen.add(start.url);
      } else if (known && known.lastmod === entry.lastmod) {
        // The rules may have changed since the page was fetched.
        outcome = (await refusalFor(new URL(entry.url))) ?? known.page ?? known.skip ?? 'empty';
        links = known.links ?? [];
      } else if (!start && previous && entry.lastmod !== null && previous.lastmod === entry.lastmod && !dueForReview(entry.url, now(), options.lastReadAt)) {
        outcome = (await refusalFor(new URL(entry.url))) ?? previous;
      } else if (offered && offered.lastmod === entry.lastmod) {
        // My own rules still apply to a page someone else read.
        outcome = (await refusalFor(new URL(entry.url))) ?? offered;
        fromElsewhere = outcome === offered;
      } else {
        // A walk needs the links of every page: no request of its can be answered "not modified".
        outcome = await fetchPage(
          entry,
          start ? undefined : previous,
          start ? (_url, found) => { links = found; } : undefined,
        );
        failed = outcome === 'auth' || outcome === 'http-error' || outcome === 'network';
        denied ||= outcome === 'auth';
        if (outcome === 'network' || outcome === 'http-error') result.incomplete = true;
        // A passing failure is not a deletion.
        if (previous && (outcome === 'network' || outcome === 'http-error')) outcome = previous;
        else if (typeof outcome !== 'string') {
          journal?.add({ url: entry.url, lastmod: entry.lastmod, page: outcome, ...(start ? { links } : {}) });
        } else if (outcome !== 'rate-limited' && DEFINITIVE.has(outcome)) {
          journal?.add({ url: entry.url, lastmod: entry.lastmod, skip: outcome, ...(start ? { links } : {}) });
        }
      }
      if (outcome === 'rate-limited') {
        result.stopped = 'rate-limited';
        result.block = { motif: 'other', detail: 'HTTP 429' };
        break;
      }
      if (typeof outcome === 'string') {
        result.skipped[outcome] = (result.skipped[outcome] ?? 0) + 1;
      } else {
        const repeated = kept.has(outcome.url);
        if (!keep(outcome)) break;
        undated ||= entry.lastmod === null;
        if (fromElsewhere && !repeated) result.obtained++;
      }
      if (failed) refusals++;
      else if (typeof outcome !== 'string') {
        refusals = 0;
        denied = false;
      }
      if (start) {
        const level = (depth.get(entry.url) ?? 0) + 1;
        for (const link of level > MAX_DEPTH ? [] : links) {
          if (seen.has(link) || TRAP.test(link) || LOGIN.test(new URL(link).pathname)) continue;
          if (selected.length >= limit + SPARE_REQUESTS) break;
          seen.add(link);
          depth.set(link, level);
          selected.push({ url: link, lastmod: null, published: null });
        }
        result.selected = Math.min(selected.length, limit);
        result.found = selected.length;
      }
      options.onProgress?.({
        done: index + 1,
        total: start ? Math.min(selected.length, limit) : selected.length,
        kept: result.pages.length,
      });
      if (refusals >= (result.pages.length === 0 ? STOP_AFTER_REFUSALS.atStart : STOP_AFTER_REFUSALS.later)) {
        result.stopped = denied ? 'blocked' : 'unreachable';
        if (!denied) {
          const detail = result.networkError ?? 'server errors';
          result.block = { motif: networkMotif(detail), detail };
        }
        break;
      }
    }
    // Only meaningful with a sitemap: then each page kept is one whose change the sitemap announces.
    result.dated = !start && !undated && result.pages.length > 0;
    // A link that could not be followed is not a page that disappeared.
    if (start && held && result.stopped === null && result.incomplete) {
      for (const [url, page] of held) {
        if (kept.has(url) || result.pages.length >= limit) continue;
        if ((await refusalFor(new URL(url))) === null && !keep(page)) break;
      }
    }
    // Nor is a walk that found far less than before.
    if (start && held && result.stopped === null && !options.acceptShrink && !result.truncated && result.pages.length < Math.min(held.size, limit) / 2) {
      result.stopped = 'shrunk';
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
