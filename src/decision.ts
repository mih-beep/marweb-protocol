/**
 * Who crawls what, and which sites a free slot takes. Pure functions: the same
 * inputs give the same decision on every machine. See docs/CRAWLER.md, § 6.
 */
import { hashTuple } from './hash.js';

export const DESIGNATED = 3;
const HOUR = 3_600_000;
export const STEP_MS = 2 * HOUR;
export const MAX_WAIT_MS = 20 * HOUR;
export const SEEN_MS = 48 * HOUR;
export const EXCLUSION_MS = 7 * 24 * HOUR;
/** An approved site is unavailable below this share of its selected URLs. */
export const AVAILABLE = 0.9;
const WEEK_SECONDS = 604_800;

export const weekOf = (now: Date): number => Math.floor(now.getTime() / 1000 / WEEK_SECONDS);

/** `peerId` is the identity of a peer for one site, never the same across sites. */
export interface Subscriber {
  peerId: string;
  /** Pages per site this peer keeps. */
  cap: number;
  /** Milliseconds since 1970. */
  lastSeen: number;
}

export interface Duty {
  week: number;
  /** 1 is first. */
  rank: number;
  /** Peer identities in rank order, mine included. */
  eligible: string[];
  role: 'crawl' | 'download';
  /** How long a downloader waits for a valid copy before crawling the source itself. */
  waitMs: number;
}

const waitForRank = (rank: number): number => (rank <= DESIGNATED ? 0 : Math.min((rank - DESIGNATED) * STEP_MS, MAX_WAIT_MS));

const rankBy = (ids: Iterable<string>, score: (id: string) => string): string[] =>
  [...new Set(ids)].map((id) => [score(id), id] as const).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, id]) => id);

export function duty(input: {
  siteId: string;
  self: { peerId: string; cap: number };
  peers: readonly Subscriber[];
  now: Date;
  /** Peers that did not serve or failed a check, with the time their exclusion ends. */
  excluded?: ReadonlyMap<string, number>;
}): Duty {
  const { siteId, self, now } = input;
  const time = now.getTime();
  const week = weekOf(now);
  const eligible = input.peers.filter(
    (p) => p.cap >= self.cap && time - p.lastSeen < SEEN_MS && (input.excluded?.get(p.peerId) ?? 0) <= time,
  );
  const ranked = rankBy([self.peerId, ...eligible.map((p) => p.peerId)], (id) =>
    hashTuple('MARWEB/1:duty', siteId, id, week),
  );
  const rank = ranked.indexOf(self.peerId) + 1;
  return { week, rank, eligible: ranked, role: rank <= DESIGNATED ? 'crawl' : 'download', waitMs: waitForRank(rank) };
}

/**
 * Share of my selected URLs that some peer was checked to serve. It counts URLs,
 * never peers or copies: a thousand announcements of one page count once.
 */
export function availability(selected: readonly string[], verified: ReadonlySet<string>): number {
  if (selected.length === 0) return 1;
  return selected.filter((url) => verified.has(url)).length / selected.length;
}

export const WINDOW_MS = 7 * 24 * HOUR;

/** One time I asked the holders of a site: the share of my selected URLs that a checked one served. */
export interface Round {
  at: number;
  share: number;
}

/**
 * Availability over the last seven days. Holders do not add up: three of them
 * online one hour a week, at the same hour, make a site almost unavailable.
 * That is also what corrects for poorly connected regions, without knowing
 * where anyone is.
 */
export function availabilityOverTime(rounds: readonly Round[], now: Date): number {
  const recent = rounds.filter((r) => r.at <= now.getTime() && now.getTime() - r.at < WINDOW_MS);
  return recent.length === 0 ? 0 : recent.reduce((sum, r) => sum + r.share, 0) / recent.length;
}

export interface ApprovedSite {
  siteId: string;
  /** From `availability`, or from `availabilityOverTime` once rounds are recorded. */
  availability: number;
  /** Times it was searched for here while not followed. */
  asked?: number;
  /** My identity for this site. */
  peerId: string;
  /** Peers known to have a free slot. */
  freePeers: readonly string[];
}

export interface Adoption {
  siteId: string;
  availability: number;
  rank: number;
  waitMs: number;
}

/**
 * Which approved sites my free slots take, the least available first and, within
 * the same tenth, the most asked for. Adoption is off unless the user turned it
 * on, and only ever takes approved sites.
 */
export function adoptionPlan(input: { enabled: boolean; freeSlots: number; approved: readonly ApprovedSite[] }): Adoption[] {
  if (!input.enabled || input.freeSlots <= 0) return [];
  return input.approved
    .map((site) => {
      const ranked = rankBy([site.peerId, ...site.freePeers], (id) => hashTuple('MARWEB/1:adopt', site.siteId, id));
      const rank = ranked.indexOf(site.peerId) + 1;
      return { siteId: site.siteId, availability: site.availability, asked: site.asked ?? 0, rank, waitMs: waitForRank(rank) };
    })
    .filter((a) => a.availability < AVAILABLE)
    .sort(
      (a, b) =>
        Math.floor(a.availability * 10) - Math.floor(b.availability * 10) ||
        b.asked - a.asked ||
        a.availability - b.availability ||
        (a.siteId < b.siteId ? -1 : 1),
    )
    .slice(0, input.freeSlots)
    .map(({ asked: _asked, ...adoption }) => adoption);
}

/** An adopter frees its slot when the site stays available without it and it is not among the first three. */
export const shouldRelease = (availabilityWithoutMe: number, rank: number): boolean =>
  availabilityWithoutMe >= AVAILABLE && rank > DESIGNATED;
