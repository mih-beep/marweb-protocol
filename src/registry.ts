/**
 * The register of sites the user wanted and could not read: what stood in the
 * way, in normalised words, and when it was last seen. It stays on this machine.
 * Publishing it is a file the user exports and sends by hand, with no page
 * address and nothing about the user. Nothing here tries to get round a block.
 */
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type Motif =
  | 'robots_disallow' | 'tdmrep_optout' | 'http_401' | 'http_403' | 'paywall' | 'captcha' | 'dns_timeout' | 'other';

export interface Block {
  motif: Motif;
  detail: string;
}

/**
 * A refusal the site states (robots.txt, TDMRep), a wall that keeps content for
 * some people (sign-in, subscription), or a technical block that states nothing.
 */
export type Category = 'refusal' | 'restricted' | 'technical';

const CATEGORY: Record<Motif, Category> = {
  robots_disallow: 'refusal',
  tdmrep_optout: 'refusal',
  http_401: 'restricted',
  paywall: 'restricted',
  http_403: 'technical',
  captcha: 'technical',
  dns_timeout: 'technical',
  other: 'technical',
};

export const categoryOf = (motif: Motif): Category => CATEGORY[motif];

/** A short list of hosts whose content is known to be free to read. It proves nothing about any other host. */
const FREE_CONTENT = /(^|\.)(wikipedia|wikisource|wiktionary|wikibooks|wikivoyage|wikiquote|wikiversity|wikinews|wikimedia|wikidata)\.org$|(^|\.)gutenberg\.org$/;

export const isKnownFree = (host: string): boolean => FREE_CONTENT.test(host);

export interface Blocked {
  site: string;
  motif: Motif;
  detail: string;
  since: string;
  checkedAt: string;
  /** The user says this site is public and free. Nobody checked it. */
  declaredFree: boolean;
  /** The site was read; only some of its pages were behind the block. */
  partial: boolean;
}

export interface BlockedView extends Blocked {
  category: Category;
  knownFree: boolean;
}

const DETAIL_LENGTH = 200;

export class Registry {
  constructor(
    private readonly dir: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  list(): BlockedView[] {
    return this.read()
      .map((entry) => ({ ...entry, category: categoryOf(entry.motif), knownFree: isKnownFree(entry.site) }))
      .sort((a, b) => (a.site < b.site ? -1 : 1));
  }

  record(site: string, block: Block, partial = false): void {
    const all = this.read();
    const known = all.find((e) => e.site === site);
    const at = this.now().toISOString();
    const entry: Blocked = {
      site,
      motif: block.motif,
      detail: block.detail.slice(0, DETAIL_LENGTH),
      since: known?.since ?? at,
      checkedAt: at,
      declaredFree: known?.declaredFree ?? false,
      partial,
    };
    this.write([...all.filter((e) => e !== known), entry]);
  }

  /** Looked at again, and nothing new. */
  checked(site: string): void {
    const all = this.read();
    const known = all.find((e) => e.site === site);
    if (!known) return;
    known.checkedAt = this.now().toISOString();
    this.write(all);
  }

  declare(site: string, free: boolean): boolean {
    const all = this.read();
    const known = all.find((e) => e.site === site);
    if (!known) return false;
    known.declaredFree = free;
    this.write(all);
    return true;
  }

  remove(site: string): void {
    const all = this.read();
    if (all.some((e) => e.site === site)) this.write(all.filter((e) => e.site !== site));
  }

  /**
   * What the user may publish: facts about sites. Days instead of times, no
   * detail text (it can quote an address), and nothing about who observed it.
   */
  publishable(): object {
    return {
      format: 'marweb-blocked',
      version: 1,
      note: 'Observations of one machine, not verified by anyone else. Do not use them to harass a site.',
      sites: this.list().map((e) => ({
        site: e.site,
        motif: e.motif,
        category: e.category,
        partial: e.partial,
        knownFree: e.knownFree,
        declaredFree: e.declaredFree,
        checked: e.checkedAt.slice(0, 10),
      })),
    };
  }

  private read(): Blocked[] {
    try {
      const { sites } = JSON.parse(readFileSync(join(this.dir, 'blocked.json'), 'utf8')) as { sites: Blocked[] };
      return Array.isArray(sites) ? sites : [];
    } catch {
      return [];
    }
  }

  private write(sites: Blocked[]): void {
    const file = join(this.dir, 'blocked.json');
    writeFileSync(`${file}.tmp`, JSON.stringify({ sites }, null, 1));
    renameSync(`${file}.tmp`, file);
  }
}
