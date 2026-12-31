/**
 * What a peer says on the network: one signed announcement per shared site,
 * with the key of that site, never a list (docs/ANONYMITY.md). Free slots are
 * announced apart, under another key, once adoption is written.
 */
import type { Subscriber } from './decision.js';
import { SEEN_MS } from './decision.js';
import type { CborValue } from './cbor.js';
import { MAX_PAGES, normalizeSitemapUrl } from './format.js';
import { hashTuple, isHash } from './hash.js';
import { isPublicKey, peerIdOf, publicKeyOf, signMessage, verifyMessage } from './signature.js';

/** `head` and `merkleRoot` of a peer that shares a site and holds nothing of it yet. */
export const NO_COPY = '0'.repeat(64);
/** A host name, an IPv4 address or a bracketed IPv6 address, then a port: nothing that could bend a URL. */
export const PEER_ADDRESS = /^(\[[0-9a-fA-F:.]{2,45}\]|[a-zA-Z0-9.-]{1,253}):\d{1,5}$/;
const DATE_LENGTH = 40;

/** How far ahead of my clock an announcement may be dated. */
const CLOCK_SKEW_MS = 10 * 60_000;

export type SiteAnnouncement = {
  publicKey: string;
  /** host:port */
  address: string;
  time: string;
  sitemapUrl: string;
  cap: number;
  head: string;
  merkleRoot: string;
  createdAt: string;
  signature: string;
};

const messageOf = (a: Omit<SiteAnnouncement, 'signature'>): string => {
  const fields: CborValue[] = [a.publicKey, a.address, a.time, a.sitemapUrl, a.cap, a.head, a.merkleRoot, a.createdAt];
  return `MARWEB/1:sig:${hashTuple('MARWEB/1:announce', ...fields)}`;
};

export function announceSite(
  fields: Omit<SiteAnnouncement, 'publicKey' | 'signature'>,
  privateKey: string,
): SiteAnnouncement {
  const unsigned = { ...fields, publicKey: publicKeyOf(privateKey) };
  return { ...unsigned, signature: signMessage(messageOf(unsigned), privateKey) };
}

/** The subscriber an announcement describes, or null. Never throws: it comes from a stranger. */
export function readAnnouncement(value: SiteAnnouncement, now: Date): (Subscriber & { sitemapUrl: string }) | null {
  try {
    const { signature, ...a } = value;
    const time = Date.parse(a.time);
    const age = now.getTime() - time;
    if (!isPublicKey(a.publicKey) || !isHash(a.head) || !isHash(a.merkleRoot)) return null;
    if (typeof a.address !== 'string' || !PEER_ADDRESS.test(a.address)) return null;
    for (const date of [a.time, a.createdAt]) if (typeof date !== 'string' || date.length > DATE_LENGTH) return null;
    if (typeof a.sitemapUrl !== 'string' || a.sitemapUrl.length > 2048) return null;
    if (!Number.isInteger(a.cap) || a.cap < 1 || a.cap > MAX_PAGES) return null;
    if (!(age < SEEN_MS && age > -CLOCK_SKEW_MS)) return null;
    if (normalizeSitemapUrl(a.sitemapUrl) !== a.sitemapUrl) return null;
    if (!verifyMessage(messageOf(a), signature, a.publicKey)) return null;
    return { peerId: peerIdOf(a.publicKey), cap: a.cap, lastSeen: time, sitemapUrl: a.sitemapUrl };
  } catch {
    return null;
  }
}
