/**
 * Who a machine is to the peers its user invited, and the sealed messages they
 * exchange. Two keys: Ed25519 signs, X25519 encrypts. Built on node:crypto
 * only, and not audited. See docs/PEERING.md.
 */
import {
  createCipheriv, createDecipheriv, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync,
  randomBytes, type KeyObject,
} from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PEER_ADDRESS } from './announce.js';
import { hashTuple, sha256 } from './hash.js';
import { generateKeys, signMessage, verifyMessage } from './signature.js';

export const IDENTIFIER_PREFIX = 'marweb-peer:v1:';
export const MAX_ADDRESSES = 3;

const ED25519_HEADER = '302a300506032b6570032100';
const X25519_HEADER = '302a300506032b656e032100';
const KEY = /^[A-Za-z0-9_-]{43}$/;
const TAG = 16;
const IV = 12;

/** Public keys travel as 32 raw bytes in base64url. */
export interface PublicIdentity {
  sign: string;
  box: string;
}

export interface Identity extends PublicIdentity {
  /** DER PKCS#8, hexadecimal. Keep them secret. */
  signPrivate: string;
  boxPrivate: string;
}

const toRaw = (derHex: string): string => Buffer.from(derHex.slice(ED25519_HEADER.length), 'hex').toString('base64url');
const derOf = (header: string, raw: string): Buffer => Buffer.concat([Buffer.from(header, 'hex'), Buffer.from(raw, 'base64url')]);
const publicBox = (raw: string): KeyObject => createPublicKey({ key: derOf(X25519_HEADER, raw), format: 'der', type: 'spki' });
const privateBox = (hex: string): KeyObject => createPrivateKey({ key: Buffer.from(hex, 'hex'), format: 'der', type: 'pkcs8' });
const rawOfKey = (key: KeyObject): string => key.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64url');

export function generateIdentity(): Identity {
  const signing = generateKeys();
  const box = generateKeyPairSync('x25519');
  return {
    sign: toRaw(signing.publicKey),
    box: rawOfKey(box.publicKey),
    signPrivate: signing.privateKey,
    boxPrivate: box.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('hex'),
  };
}

/** The identity of this machine, made once per data folder. */
export function loadIdentity(dir: string): Identity {
  mkdirSync(join(dir, 'keys'), { recursive: true, mode: 0o700 });
  const file = join(dir, 'keys', 'identity.key');
  try {
    writeFileSync(file, JSON.stringify(generateIdentity()), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  return JSON.parse(readFileSync(file, 'utf8')) as Identity;
}

/** Short enough to read aloud, and it covers both keys. */
export const fingerprintOf = (who: PublicIdentity): string => hashTuple('MARWEB/1:identity', who.sign, who.box).slice(0, 16);

export interface Invitation extends PublicIdentity {
  addresses: string[];
}

const checksum = (text: string): string => sha256(text).slice(0, 8);

export function writeIdentifier(who: PublicIdentity, addresses: readonly string[]): string {
  const body = `${IDENTIFIER_PREFIX}${who.sign}.${who.box}@${addresses.slice(0, MAX_ADDRESSES).join(',')}`;
  return `${body}#${checksum(body)}`;
}

/** Null when this is not a whole, well-formed identifier. */
export function readIdentifier(text: string): Invitation | null {
  const clean = text.replace(/\s+/g, '');
  const hash = clean.lastIndexOf('#');
  if (!clean.startsWith(IDENTIFIER_PREFIX) || hash < 0 || clean.length > 1000) return null;
  const body = clean.slice(0, hash);
  if (checksum(body) !== clean.slice(hash + 1)) return null;
  const at = body.indexOf('@');
  const [sign, box, ...rest] = body.slice(IDENTIFIER_PREFIX.length, at).split('.');
  const addresses = body.slice(at + 1).split(',');
  if (at < 0 || rest.length > 0 || !KEY.test(sign ?? '') || !KEY.test(box ?? '')) return null;
  if (addresses.length > MAX_ADDRESSES || !addresses.every((a) => PEER_ADDRESS.test(a))) return null;
  return { sign: sign!, box: box!, addresses };
}

// --- sealed messages -----------------------------------------------------------------------------------------------------

export interface Envelope {
  v: 1;
  /** Ephemeral X25519 public key. */
  e: string;
  n: string;
  /** Ciphertext followed by its tag. */
  c: string;
}

export interface Letter {
  from: PublicIdentity;
  /** Milliseconds since 1970, strictly increasing from one sender. */
  time: number;
  type: string;
  body: unknown;
}

/** Seals and opens the replies to one message. */
export interface ReplyKey {
  seal(plain: Uint8Array): Buffer;
  open(sealed: Uint8Array): Buffer;
}

const derive = (shared: Buffer, label: string, ephemeral: string, recipient: string): Buffer =>
  Buffer.from(hkdfSync('sha256', shared, Buffer.alloc(0), `MARWEB/1:private:${label}\0${ephemeral}\0${recipient}`, 32));

function encrypt(key: Buffer, iv: Buffer, plain: Uint8Array): Buffer {
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  return Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
}

function decrypt(key: Buffer, iv: Buffer, sealed: Uint8Array): Buffer {
  if (sealed.length < TAG) throw new Error('too short');
  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG });
  decipher.setAuthTag(sealed.subarray(sealed.length - TAG));
  return Buffer.concat([decipher.update(sealed.subarray(0, sealed.length - TAG)), decipher.final()]);
}

const replyKey = (key: Buffer): ReplyKey => ({
  seal(plain) {
    const iv = randomBytes(IV);
    return Buffer.concat([iv, encrypt(key, iv, plain)]);
  },
  open: (sealed) => decrypt(key, Buffer.from(sealed.subarray(0, IV)), sealed.subarray(IV)),
});

const signed = (ephemeral: string, recipient: PublicIdentity, from: PublicIdentity, time: number, type: string, body: string): string =>
  `MARWEB/1:sig:${hashTuple('MARWEB/1:private', ephemeral, recipient.sign, recipient.box, from.sign, from.box, time, type, body)}`;

const spki = (raw: string): string => derOf(ED25519_HEADER, raw).toString('hex');

export function seal(
  me: Identity,
  to: PublicIdentity,
  letter: { time: number; type: string; body: unknown },
): { envelope: Envelope; reply: ReplyKey } {
  const ephemeral = generateKeyPairSync('x25519');
  const e = rawOfKey(ephemeral.publicKey);
  const shared = diffieHellman({ privateKey: ephemeral.privateKey, publicKey: publicBox(to.box) });
  const body = JSON.stringify(letter.body ?? null);
  const from = { sign: me.sign, box: me.box };
  const plain = JSON.stringify({
    from, time: letter.time, type: letter.type, body,
    signature: signMessage(signed(e, to, from, letter.time, letter.type, body), me.signPrivate),
  });
  const iv = randomBytes(IV);
  const c = encrypt(derive(shared, 'request', e, to.box), iv, Buffer.from(plain));
  return {
    envelope: { v: 1, e, n: iv.toString('base64url'), c: c.toString('base64url') },
    reply: replyKey(derive(shared, 'reply', e, to.box)),
  };
}

/** The letter inside an envelope meant for me, or null. Never throws: it comes from a stranger. */
export function open(me: Identity, envelope: unknown): { letter: Letter; reply: ReplyKey } | null {
  try {
    const { v, e, n, c } = envelope as Envelope;
    if (v !== 1 || !KEY.test(e)) return null;
    const shared = diffieHellman({ privateKey: privateBox(me.boxPrivate), publicKey: publicBox(e) });
    const plain = decrypt(derive(shared, 'request', e, me.box), Buffer.from(n, 'base64url'), Buffer.from(c, 'base64url'));
    const { from, time, type, body, signature } = JSON.parse(plain.toString('utf8')) as {
      from: PublicIdentity; time: number; type: string; body: string; signature: string;
    };
    if (!KEY.test(from.sign) || !KEY.test(from.box) || !Number.isSafeInteger(time) || typeof type !== 'string') return null;
    if (typeof body !== 'string' || !verifyMessage(signed(e, me, from, time, type, body), signature, spki(from.sign))) return null;
    return {
      letter: { from: { sign: from.sign, box: from.box }, time, type, body: JSON.parse(body) as unknown },
      reply: replyKey(derive(shared, 'reply', e, me.box)),
    };
  } catch {
    return null;
  }
}
