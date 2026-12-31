/**
 * The only way the crawler reaches the network. It refuses private, local and
 * reserved addresses at connection time (redirects included), waits between two
 * requests to the same host, bounds sizes and times, and never keeps cookies.
 */
import { lookup } from 'node:dns/promises';
import http, { type IncomingHttpHeaders, type IncomingMessage } from 'node:http';
import https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import type { Readable } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';

export const USER_AGENT = 'MARWEB/0.1 (+https://github.com/mih-beep/marweb-protocol)';

const reserved4 = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) {
  reserved4.addSubnet(net, prefix, 'ipv4');
}
const global6 = new BlockList();
global6.addSubnet('2000::', 3, 'ipv6');
const reserved6 = new BlockList();
for (const [net, prefix] of [['2001::', 32], ['2001:db8::', 32], ['2002::', 16]] as const) {
  reserved6.addSubnet(net, prefix, 'ipv6');
}

/** True only for addresses reachable on the public Internet. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !reserved4.check(address, 'ipv4');
  if (family === 6) return global6.check(address, 'ipv6') && !reserved6.check(address, 'ipv6');
  return false;
}

export type FetchFailure = 'blocked-address' | 'timeout' | 'too-large' | 'network' | 'redirect' | 'aborted';

export class FetchError extends Error {
  constructor(
    readonly reason: FetchFailure,
    message: string,
    /** Set when the caller refused a redirect. */
    readonly detail?: string,
  ) {
    super(message);
    this.name = 'FetchError';
  }
}

export interface Reply {
  /** After redirects. */
  url: string;
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

export interface GetOptions {
  maxBytes: number;
  accept?: string;
  /** Extra request headers, such as conditional ones. */
  headers?: Record<string, string>;
  /** Returns a reason to refuse following a redirect, or null. */
  refuseRedirect?: (to: URL) => string | null | Promise<string | null>;
  /** Sends a POST with this JSON instead of a GET. Only used between peers. */
  post?: Buffer;
  /** For a long download; the client's own limit otherwise. */
  timeoutMs?: number;
}

export interface ClientOptions {
  /** Minimum time between two requests to one host. */
  minDelayMs?: number;
  /** Base of the exponential backoff. */
  retryDelayMs?: number;
  timeoutMs?: number;
  /** Tries per request, the first one included. */
  attempts?: number;
  signal?: AbortSignal;
  /** For tests. */
  resolve?: (host: string) => Promise<string[]>;
  /** For tests. */
  allowAddress?: (address: string) => boolean;
}

export interface Client {
  get(url: string, options: GetOptions): Promise<Reply>;
  /** A site may ask for more time between requests (Crawl-delay). */
  slowDown(host: string, delayMs: number): void;
  close(): void;
}

const MAX_REDIRECTS = 5;
const ATTEMPTS = 3;
const MAX_RETRY_AFTER_MS = 120_000;
const RETRY_STATUS = new Set([429, 502, 503, 504]);

export function createClient(options: ClientOptions = {}): Client {
  const minDelay = options.minDelayMs ?? 1000;
  const retryDelay = options.retryDelayMs ?? 2000;
  const timeout = options.timeoutMs ?? 20_000;
  const attempts = options.attempts ?? ATTEMPTS;
  const allow = options.allowAddress ?? isPublicAddress;
  const resolve = options.resolve ?? (async (host: string) => (await lookup(host, { all: true })).map((a) => a.address));
  const agents = {
    'http:': new http.Agent({ keepAlive: true }),
    'https:': new https.Agent({ keepAlive: true }),
  };
  const delays = new Map<string, number>();
  const nextSlot = new Map<string, number>();

  const sleep = (ms: number): Promise<void> =>
    new Promise((done, fail) => {
      if (options.signal?.aborted) return fail(new FetchError('aborted', 'stopped'));
      const onAbort = (): void => {
        clearTimeout(timer);
        fail(new FetchError('aborted', 'stopped'));
      };
      const timer = setTimeout(() => {
        options.signal?.removeEventListener('abort', onAbort);
        done();
      }, ms);
      options.signal?.addEventListener('abort', onAbort, { once: true });
    });

  async function waitTurn(host: string): Promise<void> {
    const now = Date.now();
    const slot = Math.max(now, nextSlot.get(host) ?? 0);
    nextSlot.set(host, slot + Math.max(minDelay, delays.get(host) ?? 0));
    if (slot > now) await sleep(slot - now);
    else if (options.signal?.aborted) throw new FetchError('aborted', 'stopped');
  }

  // Checking inside the lookup means the socket connects to the address that was checked.
  const guardedLookup: LookupFunction = (hostname, lookupOptions, callback) => {
    resolve(hostname).then(
      (addresses) => {
        const first = addresses[0];
        if (first === undefined || !addresses.every(allow)) {
          callback(new FetchError('blocked-address', `${hostname} is not a public address`), '', 4);
        } else if (lookupOptions.all) {
          callback(null, addresses.map((address) => ({ address, family: isIP(address) })));
        } else {
          callback(null, first, isIP(first));
        }
      },
      (error: NodeJS.ErrnoException) => callback(error, '', 4),
    );
  };

  function once(url: URL, request: GetOptions): Promise<Omit<Reply, 'url'>> {
    // Node does not call `lookup` for a literal address.
    const literal = url.hostname.replace(/^\[|\]$/g, '');
    if (isIP(literal) && !allow(literal)) {
      return Promise.reject(new FetchError('blocked-address', `${literal} is not a public address`));
    }
    const protocol = url.protocol as 'http:' | 'https:';
    return new Promise((done, fail) => {
      let settled = false;
      const settle = (act: () => void): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        act();
      };
      const abort = (error: Error): void => {
        settle(() => {
          fail(
            error instanceof FetchError
              ? error
              : new FetchError(options.signal?.aborted ? 'aborted' : 'network', error.message),
          );
        });
        outgoing.destroy();
      };
      const outgoing = (protocol === 'https:' ? https : http).request(url, {
        agent: agents[protocol],
        method: request.post ? 'POST' : 'GET',
        lookup: guardedLookup,
        signal: options.signal,
        headers: {
          ...(request.post ? { 'content-type': 'application/json', 'content-length': request.post.length } : {}),
          'user-agent': USER_AGENT,
          accept: request.accept ?? '*/*',
          'accept-encoding': 'gzip, br',
          ...request.headers,
        },
      });
      const limit = request.timeoutMs ?? timeout;
      const timer = setTimeout(() => abort(new FetchError('timeout', `no answer in ${limit} ms`)), limit);
      outgoing.on('error', abort);
      outgoing.on('response', (response: IncomingMessage) => {
        const status = response.statusCode ?? 0;
        const finish = (body: Buffer): void => settle(() => done({ status, headers: response.headers, body }));
        response.on('error', abort);
        response.on('aborted', () => abort(new Error('connection closed early')));
        if (status >= 300 && status < 400) {
          response.resume();
          response.on('end', () => finish(Buffer.alloc(0)));
          return;
        }
        const encoding = (response.headers['content-encoding'] ?? 'identity').toLowerCase();
        let stream: Readable = response;
        if (encoding === 'gzip' || encoding === 'x-gzip') stream = response.pipe(createGunzip());
        else if (encoding === 'br') stream = response.pipe(createBrotliDecompress());
        else if (encoding === 'deflate') stream = response.pipe(createInflate());
        else if (encoding !== 'identity') return abort(new Error(`unknown content encoding: ${encoding}`));
        const chunks: Buffer[] = [];
        let size = 0;
        stream.on('data', (chunk: Buffer) => {
          size += chunk.length; // counted after decompression
          if (size > request.maxBytes) abort(new FetchError('too-large', `more than ${request.maxBytes} bytes`));
          else chunks.push(chunk);
        });
        stream.on('error', abort);
        stream.on('end', () => finish(Buffer.concat(chunks)));
      });
      outgoing.end(request.post);
    });
  }

  function retryAfter(header: string | undefined): number | null {
    if (header === undefined) return null;
    const ms = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
    return Number.isNaN(ms) ? null : Math.max(0, ms);
  }

  async function politely(url: URL, request: GetOptions): Promise<Omit<Reply, 'url'>> {
    for (let attempt = 1; ; attempt++) {
      await waitTurn(url.host);
      let wait = retryDelay * 2 ** (attempt - 1);
      try {
        const reply = await once(url, request);
        if (!RETRY_STATUS.has(reply.status) || attempt >= attempts) return reply;
        const asked = retryAfter(reply.headers['retry-after']);
        if (asked !== null && asked > MAX_RETRY_AFTER_MS) return reply;
        wait = Math.max(wait, asked ?? 0);
      } catch (error) {
        const retriable = error instanceof FetchError && (error.reason === 'network' || error.reason === 'timeout');
        if (!retriable || attempt >= attempts) throw error;
      }
      await sleep(wait);
    }
  }

  function parse(value: string, base?: URL): URL {
    let url: URL;
    try {
      url = new URL(value, base);
    } catch {
      throw new FetchError('network', `invalid URL: ${value}`);
    }
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) {
      throw new FetchError('redirect', `unsupported URL: ${value}`);
    }
    url.hash = '';
    return url;
  }

  return {
    async get(target, request) {
      let url = parse(target);
      for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        const reply = await politely(url, request);
        const location = reply.headers.location;
        if (reply.status < 300 || reply.status >= 400 || reply.status === 304 || location === undefined) {
          return { ...reply, url: url.href };
        }
        url = parse(location, url);
        // Asked before the target is requested.
        const refusal = (await request.refuseRedirect?.(url)) ?? null;
        if (refusal !== null) throw new FetchError('redirect', `redirect refused: ${url.href}`, refusal);
      }
      throw new FetchError('redirect', 'too many redirects');
    },
    slowDown(host, delayMs) {
      delays.set(host, delayMs);
    },
    close() {
      agents['http:'].destroy();
      agents['https:'].destroy();
    },
  };
}
