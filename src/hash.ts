import { createHash } from 'node:crypto';
import { encode, type CborValue } from './cbor.js';

export const sha256 = (data: Uint8Array | string): string => createHash('sha256').update(data).digest('hex');

/** SHA-256 of a domain-separated tuple, over its deterministic CBOR encoding. */
export const hashTuple = (domain: string, ...fields: CborValue[]): string => sha256(encode([domain, ...fields]));

export const isHash = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
