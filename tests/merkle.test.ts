import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sha256 } from '../src/hash.js';
import { bucketOf, bucketRoots, differingBuckets, merkleRoot, proveInclusion, verifyInclusion } from '../src/merkle.js';

const leaves = Array.from({ length: 700 }, (_, i) => ({ url: `https://example.org/${i}`, hash: sha256(`content ${i}`) }));

test('the root does not depend on the order of the leaves', () => {
  assert.equal(merkleRoot([...leaves].reverse()), merkleRoot(leaves));
});

test('inserting, removing or changing one URL changes exactly one bucket', () => {
  const extra = { url: 'https://example.org/new', hash: sha256('new') };
  const variants = [
    [...leaves, extra],
    leaves.slice(1),
    [{ ...leaves[0]!, hash: sha256('edited') }, ...leaves.slice(1)],
  ];
  const touched = [extra.url, leaves[0]!.url, leaves[0]!.url];
  variants.forEach((variant, i) => {
    assert.notEqual(merkleRoot(variant), merkleRoot(leaves));
    assert.deepEqual(differingBuckets(bucketRoots(leaves), bucketRoots(variant)), [bucketOf(touched[i]!)]);
  });
});

test('every leaf has a proof that verifies, including promoted ones', () => {
  const root = merkleRoot(leaves);
  for (const leaf of leaves) assert.ok(verifyInclusion(proveInclusion(leaves, leaf.url), root), leaf.url);
});

test('a proof is refused if anything in it is changed', () => {
  const root = merkleRoot(leaves);
  const proof = proveInclusion(leaves, leaves[5]!.url);
  const other = sha256('other');
  assert.equal(verifyInclusion({ ...proof, hash: other }, root), false);
  assert.equal(verifyInclusion({ ...proof, url: 'https://example.org/6' }, root), false);
  assert.equal(verifyInclusion(proof, other), false);
  assert.equal(verifyInclusion({ ...proof, top: proof.top.slice(1) }, root), false);
  const flipped = proof.top.map((s) => ({ ...s, side: s.side === 'left' ? ('right' as const) : ('left' as const) }));
  assert.equal(verifyInclusion({ ...proof, top: flipped }, root), false);
  assert.equal(verifyInclusion(null as never, root), false);
});

test('proving an unknown URL throws', () => {
  assert.throws(() => proveInclusion(leaves, 'https://example.org/absent'), RangeError);
});
