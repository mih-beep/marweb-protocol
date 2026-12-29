/**
 * What a site says robots may not do: robots.txt (RFC 9309) and the TDM
 * Reservation Protocol (W3C Community Group report). Pure functions.
 */

/**
 * Prefix match where "*" matches any run of characters and a final "$" anchors
 * the end. No regular expression: a hostile pattern cannot make it explode.
 */
export function matchPattern(pattern: string, path: string): boolean {
  const glob = pattern.endsWith('$') ? pattern.slice(0, -1) : `${pattern}*`;
  let p = 0;
  let s = 0;
  let star = -1;
  let resume = 0;
  while (s < path.length) {
    if (glob[p] === '*') {
      star = p++;
      resume = s;
    } else if (glob[p] === path[s]) {
      p++;
      s++;
    } else if (star >= 0) {
      p = star + 1;
      s = ++resume;
    } else {
      return false;
    }
  }
  while (glob[p] === '*') p++;
  return p === glob.length;
}

/** Same spelling for both sides: unreserved characters decoded, everything non-ASCII percent-encoded. */
function normalizeEscapes(value: string): string {
  // The round trip through UTF-8 replaces lone surrogates, which cannot be encoded.
  return Buffer.from(value, 'utf8')
    .toString('utf8')
    .replace(/[^\x21-\x7e]+/g, (run) => encodeURIComponent(run))
    .replace(/%([0-9a-fA-F]{2})/g, (_, hex: string) => {
      const char = String.fromCharCode(parseInt(hex, 16));
      return /[A-Za-z0-9._~-]/.test(char) ? char : `%${hex.toUpperCase()}`;
    });
}

/** The part of a URL that rules are matched against. A literal "*" or "$" in it is escaped. */
export const rulePath = (url: URL): string =>
  normalizeEscapes(url.pathname + url.search).replace(/\*/g, '%2A').replace(/\$/g, '%24');

export interface Robots {
  allows(url: URL): boolean;
  /** Seconds, if the site asks for it. */
  crawlDelay: number | null;
  sitemaps: string[];
}

type Group = { agents: string[]; rules: { allow: boolean; pattern: string }[]; delay: number | null };

export function parseRobots(text: string, agent = 'marweb'): Robots {
  const groups: Group[] = [];
  const sitemaps: string[] = [];
  let group: Group | null = null;
  let namingAgents = false;
  for (const line of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const clean = line.split('#', 1)[0]!;
    const colon = clean.indexOf(':');
    if (colon < 0) continue;
    const key = clean.slice(0, colon).trim().toLowerCase();
    const value = clean.slice(colon + 1).trim();
    if (key === 'sitemap') {
      if (value) sitemaps.push(value);
    } else if (key === 'user-agent') {
      if (!namingAgents) {
        group = { agents: [], rules: [], delay: null };
        groups.push(group);
        namingAgents = true;
      }
      group!.agents.push(value.split('/', 1)[0]!.trim().toLowerCase());
    } else if (key === 'allow' || key === 'disallow' || key === 'crawl-delay') {
      namingAgents = false;
      if (!group) continue;
      if (key === 'crawl-delay') {
        const seconds = Number(value);
        if (value !== '' && Number.isFinite(seconds) && seconds >= 0) group.delay = seconds;
      } else if (value !== '') {
        group.rules.push({ allow: key === 'allow', pattern: normalizeEscapes(value) });
      }
    }
  }
  let mine = groups.filter((g) => g.agents.includes(agent));
  if (mine.length === 0) mine = groups.filter((g) => g.agents.includes('*'));
  const rules = mine.flatMap((g) => g.rules);
  const delays = mine.flatMap((g) => (g.delay === null ? [] : [g.delay]));
  return {
    sitemaps,
    crawlDelay: delays.length > 0 ? Math.max(...delays) : null,
    allows(url) {
      const path = rulePath(url);
      if (path === '/robots.txt') return true;
      let allowed = true;
      let length = -1;
      for (const rule of rules) {
        // The longest rule wins; on a tie, "allow" wins.
        if (rule.pattern.length < length || (rule.pattern.length === length && !rule.allow)) continue;
        if (matchPattern(rule.pattern, path)) {
          allowed = rule.allow;
          length = rule.pattern.length;
        }
      }
      return allowed;
    },
  };
}

export const ALLOW_ALL: Robots = parseRobots('');

export interface TdmRule {
  location: string;
  reserved: boolean;
}

/** The content of /.well-known/tdmrep.json, or null if this is not such a document. */
export function parseTdmrep(text: string): TdmRule[] | null {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
  if (!Array.isArray(data)) return null;
  const rules: TdmRule[] = [];
  for (const item of data as unknown[]) {
    if (typeof item !== 'object' || item === null) return null;
    const { location, 'tdm-reservation': reservation } = item as Record<string, unknown>;
    if (typeof location !== 'string') return null;
    rules.push({ location: normalizeEscapes(location), reserved: reservation === 1 || reservation === '1' });
  }
  return rules;
}

/** The first rule that matches decides. */
export function tdmReserves(rules: readonly TdmRule[], url: URL): boolean {
  const path = rulePath(url);
  return rules.find((rule) => matchPattern(rule.location, path))?.reserved ?? false;
}
