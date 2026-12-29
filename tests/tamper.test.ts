/** Corruption and forgery. An attacker can recompute every unkeyed hash, but cannot sign with someone else's key. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decode, encode } from '../src/cbor.js';
import { hashTuple, sha256 } from '../src/hash.js';
import { generateKeys, MAGIC, MarwebError, readMarweb, type Checkpoint, type Manifest } from '../src/index.js';
import { merkleRoot } from '../src/merkle.js';
import { signMessage } from '../src/signature.js';
import { ZipError, zipRead, zipWrite } from '../src/zip.js';
import { create, keys, page } from './helpers.js';

const attacker = generateKeys();
const LIMITS = { maxEntries: 1e4, maxTotalBytes: 1e8, maxEntryBytes: () => 1e7 };
const HISTORY = 'checkpoints/example.org.cbor';
const original = create(null, [page('a', 'true statement'), page('b', 'other')]);

interface Forgery {
  manifest: Manifest;
  head: Checkpoint;
  entries: Map<string, Buffer>;
}

/**
 * Edits a single-checkpoint file, then recomputes what anyone can recompute,
 * following docs/PROTOCOL.md. With `signWith`, also re-signs the head.
 */
function forge(edit: (f: Forgery) => void, signWith?: { publicKey: string; privateKey: string }): Buffer {
  const entries = zipRead(original.subarray(MAGIC.length), MAGIC, LIMITS);
  const manifest = decode(entries.get('manifest.cbor')!) as unknown as Manifest;
  const [head] = decode(entries.get(HISTORY)!) as unknown as [Checkpoint];
  edit({ manifest, head, entries });

  const indexHash = hashTuple(
    'MARWEB/1:index',
    manifest.pages.map((p) => [p.url, p.hash, p.size, p.published, p.lastmod, p.etag, p.httpLastModified, p.fetchedAt, p.flags]),
  );
  manifest.merkleRoot = head.merkleRoot = merkleRoot(manifest.pages);
  head.indexHash = indexHash;
  head.pageCount = manifest.pages.length;
  if (signWith) head.publicKey = signWith.publicKey;
  head.hash = hashTuple(
    'MARWEB/1:checkpoint', head.siteId, manifest.sitemapUrl, head.seq, head.parent, head.createdAt,
    head.cleanerVersion, head.merkleRoot, head.pageCount, head.indexHash, head.diffHash, head.publicKey,
  );
  if (signWith) head.signature = signMessage(`MARWEB/1:sig:${head.hash}`, signWith.privateKey);
  manifest.head = head.hash;
  entries.set(HISTORY, encode([head]));
  manifest.files = { ...manifest.files, [HISTORY]: sha256(entries.get(HISTORY)!) };
  manifest.globalHash = hashTuple(
    'MARWEB/1:file', manifest.formatVersion, manifest.exportedAt, manifest.site, manifest.sitemapUrl,
    manifest.head, manifest.merkleRoot, indexHash, manifest.media,
    Object.keys(manifest.files).sort().map((n) => [n, manifest.files[n]!]),
  );
  entries.set('manifest.cbor', encode(manifest));
  return Buffer.concat([MAGIC, zipWrite([...entries].map(([name, data]) => ({ name, data })), MAGIC)]);
}

/** Replaces the content of the first page with raw CBOR. */
function replacePage(f: Forgery, content: Parameters<typeof encode>[0]): void {
  const entry = f.manifest.pages[0]!;
  f.entries.delete(`pages/${entry.hash}.cbor`);
  const bytes = encode(content);
  entry.hash = sha256(bytes);
  entry.size = bytes.length;
  f.entries.set(`pages/${entry.hash}.cbor`, bytes);
}

const forged = { title: 'T', lang: 'fr', blocks: [['p', 'false statement']] };

test('the forging helper reproduces a valid file when nothing is edited', () => {
  assert.deepEqual(forge(() => {}), original);
});

test('forged content is refused even with every unkeyed hash recomputed', () => {
  assert.throws(() => readMarweb(forge((f) => replacePage(f, forged))), /bad signature/);
});

test('re-signing is accepted but names the attacker: trusting a key is the caller\'s job', () => {
  const file = readMarweb(forge((f) => replacePage(f, forged), attacker));
  assert.equal(file.checkpoints.at(-1)!.publicKey, attacker.publicKey);
  assert.notEqual(file.checkpoints.at(-1)!.publicKey, keys.publicKey);
});

test('a correctly signed file is still refused when it breaks a rule', () => {
  const cases: [string, (f: Forgery) => void, RegExp][] = [
    ['hidden characters', (f) => replacePage(f, { ...forged, blocks: [['p', 'ok\u{e0041}']] }), /hides characters/],
    ['unknown block type', (f) => replacePage(f, { ...forged, blocks: [['script', 'x']] }), /block type/],
    ['unknown page field', (f) => replacePage(f, { ...forged, html: '<p>' }), /unknown or missing/],
    ['foreign URL', (f) => void (f.manifest.pages[0]!.url = 'https://aaa.test/a'), /not on example\.org/],
    ['unknown manifest field', (f) => void Object.assign(f.manifest, { note: 'x' }), /unknown or missing/],
    ['media', (f) => void (f.manifest.media = ['x'] as unknown as []), /media is reserved/],
    ['extra entry', (f) => void f.entries.set('pages/extra.cbor', Buffer.from('x')), /unexpected entry/],
    ['missing page', (f) => void f.entries.delete(`pages/${f.manifest.pages[0]!.hash}.cbor`), /missing entry/],
    ['unsorted pages', (f) => void f.manifest.pages.reverse(), /unsorted/],
    ['export date', (f) => void (f.manifest.exportedAt = '2030-01-01T00:00:00Z'), /export date/],
  ];
  for (const [name, edit, expected] of cases) {
    assert.throws(() => readMarweb(forge(edit, attacker)), expected, name);
  }
});

test('flipping any single byte gets the file refused', () => {
  const file = create(original, [page('a', 'changed'), page('b', 'other')], 2);
  for (let i = 0; i < file.length; i++) {
    for (const mask of [0x01, 0x80]) {
      const copy = Buffer.from(file);
      copy[i]! ^= mask;
      assert.throws(() => readMarweb(copy), MarwebError, `byte ${i}, mask ${mask}`);
    }
  }
});

test('any truncation or appended byte gets the file refused', () => {
  for (let n = 0; n < original.length; n++) assert.throws(() => readMarweb(original.subarray(0, n)), MarwebError, `${n}`);
  assert.throws(() => readMarweb(Buffer.concat([original, Buffer.from([0])])), MarwebError);
});

test('other files and future versions are named as such', () => {
  assert.throws(() => readMarweb(Buffer.from('PK\x03\x04 plain zip')), /not a \.marweb file/);
  const future = Buffer.from(original);
  future[7] = 2;
  assert.throws(() => readMarweb(future), /unsupported format version: 2/);
});

test('the archive layer refuses hostile names and oversized entries', () => {
  const data = Buffer.from('x');
  for (const name of ['../x', '/x', 'a/b/c', 'a\\b', '.hidden', 'A', '']) {
    assert.throws(() => zipWrite([{ name, data }], MAGIC), ZipError, name);
  }
  assert.throws(() => zipWrite([{ name: 'a', data }, { name: 'a', data }], MAGIC), /duplicate/);
  const bomb = zipWrite([{ name: 'a', data: Buffer.alloc(1e6) }], MAGIC);
  assert.ok(bomb.length < 2000);
  assert.throws(() => zipRead(bomb, MAGIC, { ...LIMITS, maxEntryBytes: () => 1000 }), /too large/);
  assert.throws(() => zipRead(bomb, MAGIC, { ...LIMITS, maxTotalBytes: 1000 }), /too large/);
  assert.throws(() => zipRead(bomb, MAGIC, { ...LIMITS, maxEntries: 0 }), /too many/);
});
