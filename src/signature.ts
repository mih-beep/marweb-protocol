/**
 * Ed25519 signatures with node:crypto. Keys travel as DER in hexadecimal.
 * A signature says which key signed some bytes, not that their content is true.
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from 'node:crypto';
import { hashTuple } from './hash.js';

export interface KeyPair {
  /** DER SPKI, hexadecimal. */
  publicKey: string;
  /** DER PKCS#8, hexadecimal. Keep it secret. */
  privateKey: string;
}

/** An Ed25519 SPKI key is a fixed 12-byte header followed by 32 bytes. */
const PUBLIC_KEY = /^302a300506032b6570032100[0-9a-f]{64}$/;
const SIGNATURE = /^[0-9a-f]{128}$/;

export const isPublicKey = (value: unknown): value is string => typeof value === 'string' && PUBLIC_KEY.test(value);
export const isSignature = (value: unknown): value is string => typeof value === 'string' && SIGNATURE.test(value);

export function generateKeys(): KeyPair {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('hex'),
    privateKey: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('hex'),
  };
}

function loadPrivate(privateKey: string): KeyObject {
  const key = createPrivateKey({ key: Buffer.from(privateKey, 'hex'), format: 'der', type: 'pkcs8' });
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('not an Ed25519 private key');
  return key;
}

export const publicKeyOf = (privateKey: string): string =>
  createPublicKey(loadPrivate(privateKey)).export({ format: 'der', type: 'spki' }).toString('hex');

export const signMessage = (message: string, privateKey: string): string =>
  sign(null, Buffer.from(message, 'utf8'), loadPrivate(privateKey)).toString('hex');

/** Never throws. */
export function verifyMessage(message: string, signature: string, publicKey: string): boolean {
  if (!isPublicKey(publicKey) || !isSignature(signature)) return false;
  try {
    const key = createPublicKey({ key: Buffer.from(publicKey, 'hex'), format: 'der', type: 'spki' });
    return verify(null, Buffer.from(message, 'utf8'), key, Buffer.from(signature, 'hex'));
  } catch {
    return false;
  }
}

export const peerIdOf = (publicKey: string): string => hashTuple('MARWEB/1:peer', publicKey);
