/**
 * What this machine observed, week by week, and what it changes for the next
 * week: how often each site is read, which sites are set aside, which ones were
 * asked for without being followed. It stays in the data folder and is never
 * sent anywhere. See docs/CRAWLER.md, § 9.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { weekOf } from './decision.js';

export const WEEKS_KEPT = 8;
/** Days between two readings. A site that does not change moves one step to the right each week. */
export const INTERVALS = [1, 2, 4, 7] as const;
/** Days before a site that refused is tried again. */
export const RETRY_DAYS = [7, 14, 28] as const;
/** Demand is a list of host names, never of queries, and it is kept short. */
const MAX_ASKED = 50;
const SUGGESTIONS = 5;
const HOST = /^(?=.{4,253}$)([a-z0-9-]+\.)+[a-z][a-z0-9-]+$/;

export interface Reading {
  site: string;
  at: string;
  pages: number;
  /** Pages added, removed or modified since the reading before. */
  changed: number;
  /** A first reading says nothing about how a site changes. */
  first: boolean;
}

export interface WeekLog {
  week: number;
  readings: Reading[];
  refusals: { site: string; at: string; reason: string }[];
  /** Host names searched for while not followed, with how many times. */
  asked: Record<string, number>;
}

export interface Weight {
  /** Share of the pages that changed during the week. */
  churn: number;
  everyDays: number;
}

export interface Weights {
  week: number;
  sites: Record<string, Weight>;
  previous: Record<string, Weight>;
}

export interface SetAside {
  reason: string;
  since: string;
  times: number;
  retryAt: string;
}

const UNKNOWN: Weight = { churn: 0, everyDays: INTERVALS[0] };

/** The weights of a week, from those of the week before and what was observed during it. */
export function adapt(before: Readonly<Record<string, Weight>>, log: WeekLog): Record<string, Weight> {
  const seen = new Map<string, { changed: number; pages: number }>();
  for (const reading of log.readings) {
    if (reading.first) continue;
    const total = seen.get(reading.site) ?? { changed: 0, pages: 0 };
    seen.set(reading.site, { changed: total.changed + reading.changed, pages: reading.pages });
  }
  const after = { ...before };
  for (const [site, { changed, pages }] of seen) {
    const step = INTERVALS.indexOf((before[site] ?? UNKNOWN).everyDays as (typeof INTERVALS)[number]);
    after[site] = {
      churn: changed / Math.max(pages, 1),
      everyDays: changed > 0 ? INTERVALS[0] : INTERVALS[Math.min(step + 1, INTERVALS.length - 1)]!,
    };
  }
  return after;
}

export class Observations {
  constructor(
    private readonly dir: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  reading(site: string, reading: Omit<Reading, 'site' | 'at'>): void {
    this.record((log) => log.readings.push({ site, at: this.now().toISOString(), ...reading }));
    this.accepted(site);
  }

  /** Sets a site aside, longer each time a scheduled retry is refused again. */
  refused(site: string, reason: string): void {
    const now = this.now();
    this.record((log) => log.refusals.push({ site, at: now.toISOString(), reason }));
    const all = this.read<Record<string, SetAside>>('refused.json') ?? {};
    const known = all[site];
    // A try made by hand before the date does not push it further.
    if (known && now.getTime() < Date.parse(known.retryAt)) return;
    const times = (known?.times ?? 0) + 1;
    const days = RETRY_DAYS[Math.min(times, RETRY_DAYS.length) - 1]!;
    all[site] = {
      reason,
      since: known?.since ?? now.toISOString(),
      times,
      retryAt: new Date(now.getTime() + days * 86_400_000).toISOString(),
    };
    this.write('refused.json', all);
  }

  accepted(site: string): void {
    const all = this.read<Record<string, SetAside>>('refused.json');
    if (!all?.[site]) return;
    delete all[site];
    this.write('refused.json', all);
  }

  setAside(site: string): SetAside | null {
    return this.read<Record<string, SetAside>>('refused.json')?.[site] ?? null;
  }

  asked(host: string): void {
    if (!HOST.test(host)) return;
    this.record((log) => {
      if (log.asked[host] === undefined && Object.keys(log.asked).length >= MAX_ASKED) return;
      log.asked[host] = (log.asked[host] ?? 0) + 1;
    });
  }

  /** Hosts asked for this week or the last one and not followed, the most asked first. */
  suggestions(followed: ReadonlySet<string>): { site: string; times: number }[] {
    const week = weekOf(this.now());
    const total = new Map<string, number>();
    for (const log of [this.log(week - 1), this.log(week)]) {
      for (const [host, times] of Object.entries(log?.asked ?? {})) total.set(host, (total.get(host) ?? 0) + times);
    }
    return [...total]
      .filter(([site]) => !followed.has(site))
      .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))
      .slice(0, SUGGESTIONS)
      .map(([site, times]) => ({ site, times }));
  }

  /** Recomputes the weights when a new week has started. */
  weights(): Weights {
    const week = weekOf(this.now());
    const current = this.read<Weights>('weights.json');
    if (current && current.week >= week) return current;
    let sites = current?.sites ?? {};
    for (let done = current?.week ?? week; done < week; done++) {
      const log = this.log(done);
      if (log) sites = adapt(sites, log);
    }
    const next: Weights = { week, sites, previous: current?.sites ?? {} };
    this.write('weights.json', next);
    this.purge(week);
    return next;
  }

  weight(site: string): Weight {
    return this.weights().sites[site] ?? UNKNOWN;
  }

  /** A site that is no longer followed leaves no trace. */
  forget(site: string): void {
    this.accepted(site);
    const weights = this.weights();
    delete weights.sites[site];
    delete weights.previous[site];
    this.write('weights.json', weights);
    for (const week of this.weeks()) {
      const log = this.log(week)!;
      log.readings = log.readings.filter((r) => r.site !== site);
      log.refusals = log.refusals.filter((r) => r.site !== site);
      this.write(join('observations', `${week}.json`), log);
    }
  }

  log(week: number): WeekLog | null {
    return this.read<WeekLog>(join('observations', `${week}.json`));
  }

  private weeks(): number[] {
    const folder = join(this.dir, 'observations');
    if (!existsSync(folder)) return [];
    return readdirSync(folder).flatMap((name) => (/^\d+\.json$/.test(name) ? [Number.parseInt(name, 10)] : []));
  }

  private purge(week: number): void {
    for (const old of this.weeks().filter((w) => w < week - WEEKS_KEPT)) {
      rmSync(join(this.dir, 'observations', `${old}.json`), { force: true });
    }
  }

  private record(add: (log: WeekLog) => void): void {
    this.weights(); // closes the week that ended before writing into the new one
    const week = weekOf(this.now());
    const log = this.log(week) ?? { week, readings: [], refusals: [], asked: {} };
    add(log);
    this.write(join('observations', `${week}.json`), log);
  }

  /** A missing or damaged file counts as nothing observed. */
  private read<T>(name: string): T | null {
    try {
      return JSON.parse(readFileSync(join(this.dir, name), 'utf8')) as T;
    } catch {
      return null;
    }
  }

  private write(name: string, value: unknown): void {
    mkdirSync(join(this.dir, 'observations'), { recursive: true });
    const file = join(this.dir, name);
    writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 1));
    renameSync(`${file}.tmp`, file);
  }
}
