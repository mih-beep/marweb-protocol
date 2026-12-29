import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  encodePage, generateKeys, MAGIC, MarwebError, provePage, readMarweb, siteIdOf, verifyPage,
} from '../src/index.js';
import { zipRead } from '../src/zip.js';
import { create, day, keys, page, SITEMAP } from './helpers.js';

const unpack = (file: Buffer) =>
  zipRead(file.subarray(MAGIC.length), MAGIC, { maxEntries: 1e4, maxTotalBytes: 1e8, maxEntryBytes: () => 1e7 });

test('round trip', () => {
  const file = create(null, [page('b', 'second'), page('a', 'first', { etag: '"x1"', flags: ['hidden-text'] })]);
  assert.deepEqual(file.subarray(0, 8), Buffer.from('MARWEB\x00\x01', 'latin1'));
  const { manifest, checkpoints, pages, diffs } = readMarweb(file);
  assert.equal(manifest.site, 'example.org');
  assert.equal(manifest.sitemapUrl, SITEMAP);
  assert.deepEqual(manifest.pages.map((p) => p.url), ['https://example.org/a', 'https://example.org/b']);
  assert.equal(manifest.pages[0]!.etag, '"x1"');
  assert.deepEqual(manifest.pages[0]!.flags, ['hidden-text']);
  assert.deepEqual(pages.get(manifest.pages[0]!.hash)!.blocks, [['h1', 'a'], ['p', 'first']]);
  assert.equal(checkpoints.length, 1);
  assert.equal(checkpoints[0]!.seq, 0);
  assert.equal(checkpoints[0]!.publicKey, keys.publicKey);
  assert.equal(checkpoints[0]!.siteId, siteIdOf(SITEMAP));
  assert.equal(diffs.size, 0);
});

test('the publication date is kept and covered by the signature', () => {
  const dated = create(null, [page('a', 'first', { published: '2025-12-31T08:00:00Z' })]);
  assert.equal(readMarweb(dated).manifest.pages[0]!.published, '2025-12-31T08:00:00Z');
  assert.notEqual(readMarweb(dated).checkpoints[0]!.indexHash, readMarweb(create(null, [page('a', 'first')])).checkpoints[0]!.indexHash);
  assert.throws(() => create(null, [page('a', 'first', { published: 'yesterday' })]), MarwebError);
});

test('the same input gives the same bytes', () => {
  const pages = [page('a', 'first'), page('b', 'second')];
  assert.deepEqual(create(null, pages), create(null, [...pages].reverse()));
});

test('invisible characters are removed, real-language joiners are kept', () => {
  const hidden = 'vi\u200bsi\u202eble\u{e0041}\ufeff';
  const family = '\u{1f468}\u200d\u{1f469}';
  const code = { blocks: [['code', 'if (a) {\r\n  b();\r\n}'] as ['code', string], ['p', `${hidden}  ${family}\n text `] as ['p', string]] };
  const { manifest, pages } = readMarweb(create(null, [page('a', '', code)]));
  assert.deepEqual(pages.get(manifest.pages[0]!.hash)!.blocks, [
    ['code', 'if (a) {\n  b();\n}'],
    ['p', `visible ${family} text`],
  ]);
});

test('a new cycle records what changed and forgets removed content', () => {
  const first = create(null, [page('keep', 'same'), page('edit', 'before'), page('drop', 'SECRET-REMOVED')]);
  const second = create(first, [page('keep', 'same'), page('edit', 'after'), page('new', 'fresh')], 2);
  const { checkpoints, diffs, manifest, pages } = readMarweb(second);
  assert.equal(checkpoints.length, 2);
  assert.equal(checkpoints[1]!.parent, checkpoints[0]!.hash);
  const diff = diffs.get(1)!;
  assert.deepEqual(diff.added.map(([url]) => url), ['https://example.org/new']);
  assert.deepEqual(diff.removed.map(([url]) => url), ['https://example.org/drop']);
  assert.deepEqual(diff.modified.map(([url]) => url), ['https://example.org/edit']);
  assert.equal(diff.from, checkpoints[0]!.merkleRoot);
  assert.equal(diff.to, manifest.merkleRoot);
  assert.equal(pages.size, 3);
  for (const data of unpack(second).values()) assert.ok(!data.includes('SECRET-REMOVED'));
});

test('another producer can extend the chain', () => {
  const other = generateKeys();
  const second = create(create(null, [page('a', 'x')]), [page('a', 'y')], 2, other.privateKey);
  assert.deepEqual(readMarweb(second).checkpoints.map((c) => c.publicKey), [keys.publicKey, other.publicKey]);
});

test('history keeps the last 30 checkpoints and their diffs', () => {
  let file = create(null, [page('a', 'v0')]);
  for (let i = 1; i < 35; i++) file = create(file, [page('a', `v${i}`)], i + 1);
  const { checkpoints, diffs } = readMarweb(file);
  assert.equal(checkpoints.length, 30);
  assert.equal(checkpoints[0]!.seq, 5);
  assert.equal(checkpoints.at(-1)!.seq, 34);
  assert.equal(diffs.size, 30);
  assert.equal([...unpack(file).keys()].filter((n) => n.startsWith('diffs/')).length, 30);
});

test('a cycle with no change still records when the site was checked', () => {
  const pages = [page('a', 'x')];
  const { checkpoints, diffs, manifest } = readMarweb(create(create(null, pages), pages, 2));
  assert.equal(manifest.exportedAt, day(2));
  assert.equal(checkpoints[1]!.merkleRoot, checkpoints[0]!.merkleRoot);
  assert.deepEqual([diffs.get(1)!.added, diffs.get(1)!.removed, diffs.get(1)!.modified], [[], [], []]);
});

test('identical content under two URLs is stored once', () => {
  const same = { title: 'T', blocks: [['p', 'same'] as ['p', string]] };
  const file = create(null, [page('a', '', same), page('b', '', same)]);
  assert.equal(readMarweb(file).pages.size, 1);
  assert.equal([...unpack(file).keys()].filter((n) => n.startsWith('pages/')).length, 1);
});

test('a site with every page withdrawn is a valid file', () => {
  const empty = create(create(null, [page('a', 'x')]), [], 2);
  const { manifest, diffs, pages } = readMarweb(empty);
  assert.equal(manifest.pages.length, 0);
  assert.equal(pages.size, 0);
  assert.equal(diffs.get(1)!.removed.length, 1);
});

test('only pages of the sitemap host are accepted', () => {
  const at = (url: string) => create(null, [page('a', 'x', { url })]);
  assert.doesNotThrow(() => at('https://www.example.org/a'));
  assert.throws(() => at('https://evil.test/a'), MarwebError);
  assert.throws(() => at('https://example.org.evil.test/a'), MarwebError);
  assert.throws(() => at('https://user:pw@example.org/a'), MarwebError);
  assert.throws(() => at('https://example.org/a#part'), MarwebError);
  assert.throws(() => at('ftp://example.org/a'), MarwebError);
});

test('the writer refuses inconsistent input', () => {
  const first = create(null, [page('a', 'x')]);
  assert.throws(() => create(null, [page('a', 'x'), page('a', 'y')]), MarwebError);
  assert.throws(() => create(null, [page('a', 'x', { etag: 'é' })]), MarwebError);
  assert.throws(() => create(null, [page('a', 'x', { lang: 'not a tag' })]), MarwebError);
  assert.throws(
    () => create(Buffer.from('nonsense'), [page('a', 'x')]),
    MarwebError,
  );
  assert.doesNotThrow(() => create(first, [page('a', 'x')], 2));
});

test('a peer can prove one page against the signed root', () => {
  const file = readMarweb(create(null, Array.from({ length: 40 }, (_, i) => page(`p${i}`, `text ${i}`))));
  const entry = file.manifest.pages[7]!;
  const proof = provePage(file, entry.url);
  const { bytes } = encodePage(file.pages.get(entry.hash)!);
  assert.ok(verifyPage(bytes, proof, file.checkpoints.at(-1)!.merkleRoot));
  const { bytes: forged } = encodePage({ title: 'T', lang: 'fr', blocks: [['p', 'forged']] });
  assert.equal(verifyPage(forged, proof, file.manifest.merkleRoot), false);
});
