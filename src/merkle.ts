/**
 * Bucketed Merkle tree over the (url, contentHash) pairs of a site.
 *
 * URLs are spread over 256 buckets by the hash of the URL, so inserting or
 * removing one URL changes exactly one bucket. Two peers with different roots
 * only need to exchange the buckets that differ.
 */
import { hashTuple, isHash, sha256 } from './hash.js';

export interface Leaf {
  url: string;
  hash: string;
}

export interface ProofStep {
  /** Side of the sibling relative to the current node. */
  side: 'left' | 'right';
  hash: string;
}

export interface InclusionProof {
  url: string;
  hash: string;
  /** Path from the leaf to the root of its bucket. */
  bucket: ProofStep[];
  /** Path from the bucket root to the site root (always 8 steps). */
  top: ProofStep[];
}

export const BUCKET_COUNT = 256;
const TOP_DEPTH = 8;

export const bucketOf = (url: string): number => Number.parseInt(sha256(url).slice(0, 2), 16);

const EMPTY = hashTuple('MARWEB/1:empty');
const leafHash = (url: string, hash: string): string => hashTuple('MARWEB/1:leaf', url, hash);
const nodeHash = (left: string, right: string): string => hashTuple('MARWEB/1:node', left, right);
const byUrl = (a: Leaf, b: Leaf): number => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0);

/** Reduces one level at a time; an odd last element is promoted, never duplicated. */
function reduce(leaves: string[], index = -1, steps: ProofStep[] = []): string {
  if (leaves.length === 0) return EMPTY;
  let level = leaves;
  let i = index;
  while (level.length > 1) {
    if (i >= 0) {
      const sibling = level[i ^ 1];
      if (sibling !== undefined) steps.push({ side: i % 2 === 0 ? 'right' : 'left', hash: sibling });
      i >>= 1;
    }
    const next: string[] = [];
    for (let j = 0; j < level.length; j += 2) {
      const right = level[j + 1];
      next.push(right === undefined ? level[j]! : nodeHash(level[j]!, right));
    }
    level = next;
  }
  return level[0]!;
}

function split(leaves: readonly Leaf[]): Leaf[][] {
  const buckets: Leaf[][] = Array.from({ length: BUCKET_COUNT }, () => []);
  for (const leaf of leaves) buckets[bucketOf(leaf.url)]!.push(leaf);
  for (const bucket of buckets) bucket.sort(byUrl);
  return buckets;
}

const rootOfBucket = (bucket: readonly Leaf[]): string => reduce(bucket.map((l) => leafHash(l.url, l.hash)));

export const bucketRoots = (leaves: readonly Leaf[]): string[] => split(leaves).map(rootOfBucket);

export const merkleRoot = (leaves: readonly Leaf[]): string => reduce(bucketRoots(leaves));

/** Indexes of the buckets that differ between two sets of bucket roots. */
export function differingBuckets(a: readonly string[], b: readonly string[]): number[] {
  if (a.length !== BUCKET_COUNT || b.length !== BUCKET_COUNT) throw new RangeError('expected 256 bucket roots');
  return a.flatMap((root, i) => (root === b[i] ? [] : [i]));
}

export function proveInclusion(leaves: readonly Leaf[], url: string): InclusionProof {
  const buckets = split(leaves);
  const index = bucketOf(url);
  const bucket = buckets[index]!;
  const position = bucket.findIndex((l) => l.url === url);
  if (position < 0) throw new RangeError(`URL is not in the tree: ${url}`);
  const bucketPath: ProofStep[] = [];
  reduce(
    bucket.map((l) => leafHash(l.url, l.hash)),
    position,
    bucketPath,
  );
  const top: ProofStep[] = [];
  reduce(buckets.map(rootOfBucket), index, top);
  return { url, hash: bucket[position]!.hash, bucket: bucketPath, top };
}

/** Never throws: the proof comes from another peer. */
export function verifyInclusion(proof: InclusionProof, root: string): boolean {
  try {
    if (typeof proof.url !== 'string' || !isHash(proof.hash) || !isHash(root)) return false;
    if (!Array.isArray(proof.bucket) || proof.bucket.length > 32) return false;
    if (!Array.isArray(proof.top) || proof.top.length !== TOP_DEPTH) return false;
    // The top path must lead to the bucket this URL belongs to.
    const index = bucketOf(proof.url);
    if (!proof.top.every((step, level) => step.side === ((index >> level) & 1 ? 'left' : 'right'))) return false;
    let current = leafHash(proof.url, proof.hash);
    for (const step of [...proof.bucket, ...proof.top]) {
      if (!isHash(step.hash) || (step.side !== 'left' && step.side !== 'right')) return false;
      current = step.side === 'left' ? nodeHash(step.hash, current) : nodeHash(current, step.hash);
    }
    return current === root;
  } catch {
    return false;
  }
}
