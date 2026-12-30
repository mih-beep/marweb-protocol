/**
 * The .marweb file: one site in one binary container. See docs/PROTOCOL.md.
 *
 *   "MARWEB\0" + version byte, then a ZIP holding:
 *     manifest.cbor               page index and global hash
 *     checkpoints/<site>.cbor     signed history, oldest first
 *     pages/<contentHash>.cbor    cleaned page content
 *     diffs/<seq>.cbor            what each checkpoint changed
 *
 * Reading verifies everything. Nothing is returned from a file that fails.
 */
import { CborError, decode, encode, type CborValue } from './cbor.js';
import { hashTuple, isHash, sha256 } from './hash.js';
import { merkleRoot, proveInclusion, verifyInclusion, type InclusionProof } from './merkle.js';
import { isPublicKey, isSignature, publicKeyOf, signMessage, verifyMessage } from './signature.js';
import { ZipError, zipRead, zipWrite, type ZipEntry } from './zip.js';

export const MAGIC = Buffer.from('MARWEB\x00\x01', 'latin1');
export const FORMAT_VERSION = 1;
export const MAX_PAGES = 50_000;
export const HISTORY_LENGTH = 30;

const MIB = 2 ** 20;
const MAX_FILE_BYTES = 600 * MIB;
const MAX_MANIFEST_BYTES = 50 * MIB;
const MAX_ENTRY_BYTES = 5 * MIB;
const MAX_TOTAL_BYTES = 500 * MIB;
const MAX_ENTRIES = 60_000;

export class MarwebError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MarwebError';
  }
}

const BLOCK_TYPES = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'quote', 'code', 'row'] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];
export type Block = [BlockType, string];

export type PageContent = {
  title: string;
  lang: string;
  blocks: Block[];
};

export type PageEntry = {
  url: string;
  hash: string;
  size: number;
  /** Publication date declared by the site, or null. */
  published: string | null;
  lastmod: string | null;
  etag: string | null;
  httpLastModified: string | null;
  fetchedAt: string;
  flags: string[];
};

export interface PageInput extends PageContent {
  url: string;
  fetchedAt: string;
  published?: string | null;
  lastmod?: string | null;
  etag?: string | null;
  httpLastModified?: string | null;
  flags?: string[];
}

export type Checkpoint = {
  seq: number;
  parent: string | null;
  siteId: string;
  createdAt: string;
  cleanerVersion: string;
  merkleRoot: string;
  pageCount: number;
  indexHash: string;
  diffHash: string | null;
  publicKey: string;
  hash: string;
  signature: string;
};

export type Diff = {
  seq: number;
  from: string;
  to: string;
  added: [url: string, hash: string][];
  removed: [url: string, oldHash: string][];
  modified: [url: string, oldHash: string, newHash: string][];
};

export type Manifest = {
  format: 'MARWEB';
  formatVersion: typeof FORMAT_VERSION;
  exportedAt: string;
  site: string;
  sitemapUrl: string;
  head: string;
  merkleRoot: string;
  pages: PageEntry[];
  media: [];
  files: Record<string, string>;
  globalHash: string;
};

export interface Marweb {
  manifest: Manifest;
  /** Oldest first; the last one is the head. */
  checkpoints: Checkpoint[];
  /** Keyed by content hash. */
  pages: Map<string, PageContent>;
  /** Keyed by checkpoint sequence number. */
  diffs: Map<number, Diff>;
}

export interface CreateInput {
  sitemapUrl: string;
  pages: PageInput[];
  cleanerVersion: string;
  createdAt: string;
  privateKey: string;
}

// --- text and URL rules -------------------------------------------------------------------------------------------------

/**
 * Invisible characters that can hide instructions from a human reader:
 * controls, zero-width space, word joiners, bidi overrides and Unicode tags.
 * ZWJ, ZWNJ, LRM and RLM are kept: real languages and emoji need them.
 */
const INVISIBLE =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B\u2060-\u2064\u202A-\u202E\u2066-\u2069\uFEFF\u{E0000}-\u{E007F}]/gu;

export function normalizeText(text: string, type: BlockType = 'p'): string {
  const visible = text.replace(INVISIBLE, '').normalize('NFC');
  if (type === 'code') return visible.replace(/\r\n?/g, '\n');
  return visible.replace(/\s+/g, ' ').trim();
}

export function normalizeSitemapUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new MarwebError(`invalid sitemap URL: ${input}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new MarwebError('sitemap URL must be http(s)');
  if (url.username || url.password) throw new MarwebError('sitemap URL must not carry credentials');
  url.hash = '';
  if (!/^[a-z0-9.-]+$/.test(url.hostname)) throw new MarwebError(`unsupported host: ${url.hostname}`);
  return url.href.replace(/#$/, '');
}

export const siteIdOf = (sitemapUrl: string): string => hashTuple('MARWEB/1:site', normalizeSitemapUrl(sitemapUrl));

const bareHost = (host: string): string => host.replace(/^www\./, '');

/** A page must be on the same host as its sitemap ("www." ignored). */
function checkPageUrl(value: string, site: string): void {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new MarwebError(`invalid page URL: ${value}`);
  }
  if (
    value.length > 2048 ||
    value.includes('#') ||
    url.href !== value ||
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    url.username ||
    url.password
  ) {
    throw new MarwebError(`page URL is not in normal form: ${value}`);
  }
  if (bareHost(url.hostname) !== bareHost(site)) throw new MarwebError(`page URL is not on ${site}: ${value}`);
}

// --- validation of decoded values ---------------------------------------------------------------------------------------

type Fields = { [key: string]: CborValue };

function need(condition: unknown, what: string): asserts condition {
  if (!condition) throw new MarwebError(`invalid file: ${what}`);
}

function record(value: CborValue | undefined, keys: readonly string[], what: string): Fields {
  need(typeof value === 'object' && value !== null && !Array.isArray(value), `${what} is not a map`);
  need(
    Object.keys(value).length === keys.length && keys.every((k) => Object.hasOwn(value, k)),
    `${what} has unknown or missing fields`,
  );
  return value;
}

function list(value: CborValue | undefined, what: string): CborValue[] {
  need(Array.isArray(value), `${what} is not a list`);
  return value;
}

const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const isDate = (v: unknown): v is string => typeof v === 'string' && UTC.test(v) && !Number.isNaN(Date.parse(v));
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isShort = (v: unknown, max: number): boolean =>
  v === null || (typeof v === 'string' && v.length <= max && /^[\x20-\x7e]*$/.test(v));
const isVersion = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9._-]{1,32}$/.test(v);
const isLang = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9-]{0,35}$/.test(v);

function checkFlags(value: CborValue | undefined): string[] {
  const flags = list(value, 'flags');
  need(flags.length <= 16, 'too many flags');
  flags.forEach((flag, i) => {
    need(typeof flag === 'string' && /^[a-z0-9-]{1,32}$/.test(flag), 'bad flag');
    need(i === 0 || (flags[i - 1] as string) < flag, 'flags are duplicated or unsorted');
  });
  return flags as string[];
}

// --- pages --------------------------------------------------------------------------------------------------------------

/** Normalizes content and returns its canonical bytes and content hash. */
export function encodePage(content: PageContent): { bytes: Buffer; hash: string } {
  if (!isLang(content.lang)) throw new MarwebError(`invalid language tag: ${content.lang}`);
  const blocks: Block[] = [];
  for (const [type, text] of content.blocks) {
    if (!BLOCK_TYPES.includes(type)) throw new MarwebError(`unknown block type: ${type}`);
    const clean = normalizeText(text, type);
    if (clean !== '') blocks.push([type, clean]);
  }
  const bytes = encode({ title: normalizeText(content.title), lang: content.lang, blocks });
  if (bytes.length > MAX_ENTRY_BYTES) throw new MarwebError('page is too large');
  return { bytes, hash: sha256(bytes) };
}

export function decodePage(bytes: Uint8Array): PageContent {
  const page = record(decode(bytes), ['title', 'lang', 'blocks'], 'page');
  const { title, lang } = page;
  need(typeof title === 'string' && normalizeText(title) === title, 'page title is not normalized');
  need(isLang(lang), 'page language');
  const blocks = list(page.blocks, 'blocks').map((value): Block => {
    const block = list(value, 'block');
    const [type, text] = block;
    need(block.length === 2 && BLOCK_TYPES.includes(type as BlockType), 'block type');
    need(typeof text === 'string' && text !== '', 'block text');
    need(normalizeText(text, type as BlockType) === text, 'block text is not normalized or hides characters');
    return [type as BlockType, text];
  });
  return { title, lang, blocks };
}

// --- hashes -------------------------------------------------------------------------------------------------------------

const indexHashOf = (pages: readonly PageEntry[]): string =>
  hashTuple(
    'MARWEB/1:index',
    pages.map((p) => [p.url, p.hash, p.size, p.published, p.lastmod, p.etag, p.httpLastModified, p.fetchedAt, p.flags]),
  );

const checkpointHashOf = (sitemapUrl: string, c: Omit<Checkpoint, 'hash' | 'signature'>): string =>
  hashTuple(
    'MARWEB/1:checkpoint',
    c.siteId,
    sitemapUrl,
    c.seq,
    c.parent,
    c.createdAt,
    c.cleanerVersion,
    c.merkleRoot,
    c.pageCount,
    c.indexHash,
    c.diffHash,
    c.publicKey,
  );

const signedMessage = (hash: string): string => `MARWEB/1:sig:${hash}`;

const globalHashOf = (m: Omit<Manifest, 'globalHash' | 'format'>, indexHash: string): string =>
  hashTuple(
    'MARWEB/1:file',
    m.formatVersion,
    m.exportedAt,
    m.site,
    m.sitemapUrl,
    m.head,
    m.merkleRoot,
    indexHash,
    m.media,
    Object.keys(m.files)
      .sort()
      .map((name) => [name, m.files[name]!]),
  );

function diffPages(before: readonly PageEntry[], after: readonly PageEntry[]): Pick<Diff, 'added' | 'removed' | 'modified'> {
  const old = new Map(before.map((p) => [p.url, p.hash]));
  const added: Diff['added'] = [];
  const modified: Diff['modified'] = [];
  for (const { url, hash } of after) {
    const previous = old.get(url);
    if (previous === undefined) added.push([url, hash]);
    else if (previous !== hash) modified.push([url, previous, hash]);
    old.delete(url);
  }
  const removed: Diff['removed'] = [...old].sort(([a], [b]) => (a < b ? -1 : 1));
  return { added, removed, modified };
}

// --- writing ------------------------------------------------------------------------------------------------------------

/**
 * Builds a .marweb file. With `previous`, appends a checkpoint to its history and
 * records the difference; content that is no longer referenced is dropped.
 * The producer of the new checkpoint may differ from the previous ones.
 */
export function createMarweb(previous: Uint8Array | null, input: CreateInput): Buffer {
  const before = previous ? readMarweb(previous) : null;
  const sitemapUrl = normalizeSitemapUrl(input.sitemapUrl);
  if (before && before.manifest.sitemapUrl !== sitemapUrl) {
    throw new MarwebError('the previous file belongs to another sitemap');
  }
  if (input.pages.length > MAX_PAGES) throw new MarwebError(`more than ${MAX_PAGES} pages`);
  if (!isDate(input.createdAt)) throw new MarwebError('createdAt must be an ISO 8601 UTC date');
  const site = new URL(sitemapUrl).hostname;

  const contents = new Map<string, Buffer>();
  const pages: PageEntry[] = input.pages.map((page) => {
    checkPageUrl(page.url, site);
    const { bytes, hash } = encodePage(page);
    contents.set(hash, bytes);
    return {
      url: page.url,
      hash,
      size: bytes.length,
      published: page.published ?? null,
      lastmod: page.lastmod ?? null,
      etag: page.etag ?? null,
      httpLastModified: page.httpLastModified ?? null,
      fetchedAt: page.fetchedAt,
      flags: [...new Set(page.flags ?? [])].sort(),
    };
  });
  pages.sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));

  const root = merkleRoot(pages);
  const indexHash = indexHashOf(pages);
  const parent = before?.checkpoints.at(-1) ?? null;
  const seq = parent ? parent.seq + 1 : 0;

  const diffs = new Map(before?.diffs);
  let diffHash: string | null = null;
  if (parent) {
    const diff: Diff = { seq, from: parent.merkleRoot, to: root, ...diffPages(before!.manifest.pages, pages) };
    diffs.set(seq, diff);
    diffHash = sha256(encode(diff));
  }

  const unsigned = {
    seq,
    parent: parent?.hash ?? null,
    siteId: siteIdOf(sitemapUrl),
    createdAt: input.createdAt,
    cleanerVersion: input.cleanerVersion,
    merkleRoot: root,
    pageCount: pages.length,
    indexHash,
    diffHash,
    publicKey: publicKeyOf(input.privateKey),
  };
  const hash = checkpointHashOf(sitemapUrl, unsigned);
  const head: Checkpoint = { ...unsigned, hash, signature: signMessage(signedMessage(hash), input.privateKey) };
  const checkpoints = [...(before?.checkpoints ?? []), head].slice(-HISTORY_LENGTH);

  const historyName = `checkpoints/${site}.cbor`;
  const entries: ZipEntry[] = [{ name: historyName, data: encode(checkpoints) }];
  for (const { seq: n } of checkpoints) {
    if (n > 0) entries.push({ name: `diffs/${n}.cbor`, data: encode(diffs.get(n)!) });
  }
  const files = Object.fromEntries(entries.map((e) => [e.name, sha256(e.data)]));
  for (const [contentHash, bytes] of contents) entries.push({ name: `pages/${contentHash}.cbor`, data: bytes });

  const body: Omit<Manifest, 'globalHash' | 'format'> = {
    formatVersion: FORMAT_VERSION,
    exportedAt: input.createdAt,
    site,
    sitemapUrl,
    head: head.hash,
    merkleRoot: root,
    pages,
    media: [],
    files,
  };
  const manifest: Manifest = { format: 'MARWEB', ...body, globalHash: globalHashOf(body, indexHash) };
  entries.push({ name: 'manifest.cbor', data: encode(manifest) });

  const bytes = Buffer.concat([MAGIC, zipWrite(entries, MAGIC)]);
  readMarweb(bytes); // never hand out a file that would be refused
  return bytes;
}

// --- reading ------------------------------------------------------------------------------------------------------------

const MANIFEST_KEYS = [
  'format', 'formatVersion', 'exportedAt', 'site', 'sitemapUrl', 'head',
  'merkleRoot', 'pages', 'media', 'files', 'globalHash',
] as const;
const PAGE_KEYS = ['url', 'hash', 'size', 'published', 'lastmod', 'etag', 'httpLastModified', 'fetchedAt', 'flags'] as const;
const CHECKPOINT_KEYS = [
  'seq', 'parent', 'siteId', 'createdAt', 'cleanerVersion', 'merkleRoot',
  'pageCount', 'indexHash', 'diffHash', 'publicKey', 'hash', 'signature',
] as const;

function unpack(bytes: Uint8Array): Map<string, Buffer> {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (file.length > MAX_FILE_BYTES) throw new MarwebError('file is too large');
  if (file.length < MAGIC.length || !file.subarray(0, 7).equals(MAGIC.subarray(0, 7))) {
    throw new MarwebError('not a .marweb file');
  }
  if (file[7] !== FORMAT_VERSION) throw new MarwebError(`unsupported format version: ${file[7]}`);
  return zipRead(file.subarray(MAGIC.length), MAGIC, {
    maxEntries: MAX_ENTRIES,
    maxTotalBytes: MAX_TOTAL_BYTES,
    maxEntryBytes: (name) => (name === 'manifest.cbor' ? MAX_MANIFEST_BYTES : MAX_ENTRY_BYTES),
  });
}

function readPages(value: CborValue | undefined, site: string): PageEntry[] {
  const pages = list(value, 'pages');
  need(pages.length <= MAX_PAGES, 'too many pages');
  let previous = '';
  return pages.map((item) => {
    const p = record(item, PAGE_KEYS, 'page entry');
    need(typeof p.url === 'string' && p.url > previous, 'pages are duplicated or unsorted');
    previous = p.url;
    checkPageUrl(p.url, site);
    need(isHash(p.hash) && isCount(p.size), 'page hash or size');
    need(isShort(p.lastmod, 40) && isShort(p.httpLastModified, 40) && isShort(p.etag, 200), 'page metadata');
    need(isDate(p.fetchedAt), 'page fetch date');
    need(p.published === null || isDate(p.published), 'page publication date');
    checkFlags(p.flags);
    return p as unknown as PageEntry;
  });
}

function readCheckpoints(data: Buffer, sitemapUrl: string): Checkpoint[] {
  const items = list(decode(data), 'history');
  need(items.length >= 1 && items.length <= HISTORY_LENGTH, 'history length');
  const siteId = siteIdOf(sitemapUrl);
  const checkpoints: Checkpoint[] = [];
  for (const item of items) {
    const c = record(item, CHECKPOINT_KEYS, 'checkpoint') as unknown as Checkpoint;
    need(isCount(c.seq) && isDate(c.createdAt) && isVersion(c.cleanerVersion) && isCount(c.pageCount), 'checkpoint');
    need(c.siteId === siteId, 'checkpoint belongs to another site');
    need(isHash(c.merkleRoot) && isHash(c.indexHash) && isPublicKey(c.publicKey), 'checkpoint hashes or key');
    need(c.seq === 0 ? c.parent === null && c.diffHash === null : isHash(c.parent) && isHash(c.diffHash), 'genesis rule');
    need(c.hash === checkpointHashOf(sitemapUrl, c), `checkpoint ${c.seq}: hash mismatch`);
    need(isSignature(c.signature) && verifyMessage(signedMessage(c.hash), c.signature, c.publicKey), `checkpoint ${c.seq}: bad signature`);
    const before = checkpoints.at(-1);
    need(!before || (c.seq === before.seq + 1 && c.parent === before.hash), `checkpoint ${c.seq}: broken chain`);
    checkpoints.push(c);
  }
  need(checkpoints.length === Math.min(HISTORY_LENGTH, checkpoints.at(-1)!.seq + 1), 'history is incomplete');
  return checkpoints;
}

function readDiff(data: Buffer, checkpoint: Checkpoint, before: Checkpoint | undefined): Diff {
  const at = `diff ${checkpoint.seq}`;
  need(sha256(data) === checkpoint.diffHash, `${at}: hash mismatch`);
  const d = record(decode(data), ['seq', 'from', 'to', 'added', 'removed', 'modified'], at);
  need(d.seq === checkpoint.seq && d.to === checkpoint.merkleRoot, `${at}: wrong checkpoint`);
  need(isHash(d.from) && (!before || d.from === before.merkleRoot), `${at}: wrong starting point`);
  for (const [name, width] of [['added', 2], ['removed', 2], ['modified', 3]] as const) {
    for (const item of list(d[name], `${at} ${name}`)) {
      const row = list(item, `${at} row`);
      need(row.length === width && typeof row[0] === 'string' && row.slice(1).every(isHash), `${at}: bad row`);
    }
  }
  return d as unknown as Diff;
}

/** Verifies the whole file. Every refusal is a MarwebError. */
export function readMarweb(bytes: Uint8Array): Marweb {
  try {
    return read(bytes);
  } catch (error) {
    if (error instanceof CborError || error instanceof ZipError) throw new MarwebError(`invalid file: ${error.message}`);
    throw error;
  }
}

function read(bytes: Uint8Array): Marweb {
  const entries = unpack(bytes);
  const used = new Set<string>();
  const take = (name: string): Buffer => {
    const data = entries.get(name);
    need(data, `missing entry ${name}`);
    used.add(name);
    return data;
  };

  const m = record(decode(take('manifest.cbor')), MANIFEST_KEYS, 'manifest');
  need(m.format === 'MARWEB' && m.formatVersion === FORMAT_VERSION, 'unknown format');
  need(typeof m.sitemapUrl === 'string' && normalizeSitemapUrl(m.sitemapUrl) === m.sitemapUrl, 'sitemap URL');
  need(m.site === new URL(m.sitemapUrl).hostname, 'site name');
  need(Array.isArray(m.media) && m.media.length === 0, 'media is reserved and must be empty');

  const index = readPages(m.pages, m.site);
  const pages = new Map<string, PageContent>();
  for (const entry of index) {
    const data = take(`pages/${entry.hash}.cbor`);
    need(data.length === entry.size && sha256(data) === entry.hash, `page content mismatch: ${entry.url}`);
    if (!pages.has(entry.hash)) pages.set(entry.hash, decodePage(data));
  }
  need(merkleRoot(index) === m.merkleRoot, 'Merkle root mismatch');

  const historyName = `checkpoints/${m.site}.cbor`;
  const history = take(historyName);
  const checkpoints = readCheckpoints(history, m.sitemapUrl);
  const head = checkpoints.at(-1)!;
  const indexHash = indexHashOf(index);
  need(m.head === head.hash, 'head mismatch');
  need(head.merkleRoot === m.merkleRoot && head.pageCount === index.length, 'head does not describe these pages');
  need(head.indexHash === indexHash, 'page index does not match the signed head');
  need(m.exportedAt === head.createdAt, 'export date mismatch');

  const files: Record<string, string> = { [historyName]: sha256(history) };
  const diffs = new Map<number, Diff>();
  checkpoints.forEach((checkpoint, i) => {
    if (checkpoint.seq === 0) return;
    const name = `diffs/${checkpoint.seq}.cbor`;
    const data = take(name);
    files[name] = sha256(data);
    diffs.set(checkpoint.seq, readDiff(data, checkpoint, checkpoints[i - 1]));
  });
  const last = diffs.get(head.seq);
  if (last) {
    const current = new Map(index.map((p) => [p.url, p.hash]));
    need(
      last.added.every(([url, hash]) => current.get(url) === hash) &&
        last.modified.every(([url, , hash]) => current.get(url) === hash) &&
        last.removed.every(([url]) => !current.has(url)),
      'last diff contradicts the page index',
    );
  }

  const declared = record(m.files, Object.keys(files), 'file list');
  need(Object.keys(files).every((name) => declared[name] === files[name]), 'file hash mismatch');
  need(used.size === entries.size, 'unexpected entry in the archive');

  const manifest = m as unknown as Manifest;
  need(manifest.globalHash === globalHashOf(manifest, indexHash), 'global hash mismatch');
  return { manifest, checkpoints, pages, diffs };
}

/**
 * Checks a page index and its signed history without the pages: what a peer
 * shows before anything is downloaded from it.
 */
export function readIndex(manifestBytes: Uint8Array, historyBytes: Uint8Array): { manifest: Manifest; head: Checkpoint } {
  try {
    if (manifestBytes.length > MAX_MANIFEST_BYTES || historyBytes.length > MAX_ENTRY_BYTES) {
      throw new MarwebError('index is too large');
    }
    const m = record(decode(manifestBytes), MANIFEST_KEYS, 'manifest');
    need(m.format === 'MARWEB' && m.formatVersion === FORMAT_VERSION, 'unknown format');
    need(typeof m.sitemapUrl === 'string' && normalizeSitemapUrl(m.sitemapUrl) === m.sitemapUrl, 'sitemap URL');
    need(m.site === new URL(m.sitemapUrl).hostname, 'site name');
    const index = readPages(m.pages, m.site);
    need(merkleRoot(index) === m.merkleRoot, 'Merkle root mismatch');
    const head = readCheckpoints(Buffer.from(historyBytes), m.sitemapUrl).at(-1)!;
    need(m.head === head.hash, 'head mismatch');
    need(head.merkleRoot === m.merkleRoot && head.pageCount === index.length, 'head does not describe these pages');
    need(head.indexHash === indexHashOf(index), 'page index does not match the signed head');
    return { manifest: m as unknown as Manifest, head };
  } catch (error) {
    if (error instanceof CborError) throw new MarwebError(`invalid index: ${error.message}`);
    throw error;
  }
}

// --- page proofs, used by peers to check each other ----------------------------------------------------------------------

export const provePage = (file: Marweb, url: string): InclusionProof => proveInclusion(file.manifest.pages, url);

/** True if `pageBytes` is the content of `proof.url` in the tree with this root. */
export const verifyPage = (pageBytes: Uint8Array, proof: InclusionProof, root: string): boolean =>
  sha256(pageBytes) === proof.hash && verifyInclusion(proof, root);
