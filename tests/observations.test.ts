import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import {
  adapt, adoptionPlan, availabilityOverTime, Observations, weekOf, type Weight, type WeekLog,
} from '../src/index.js';
import { dueForReview } from '../src/crawler.js';

const DAY = 86_400_000;
const START = new Date('2026-12-31T00:00:00Z'); // a Thursday: the first day of a week
const SITE = 'https://example.org/';

const log = (readings: [changed: number, first?: boolean][]): WeekLog => ({
  week: 1,
  refusals: [],
  asked: {},
  readings: readings.map(([changed, first = false]) => ({ site: SITE, at: START.toISOString(), pages: 100, changed, first })),
});

const journal = (t: TestContext) => {
  const dir = mkdtempSync(join(tmpdir(), 'marweb-journal-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let time = START.getTime();
  const seen = new Observations(dir, () => new Date(time));
  return { dir, seen, pass: (days: number) => (time += days * DAY) };
};

test('a site that does not change is read less often, down to once a week', () => {
  let weights: Record<string, Weight> = {};
  const steps: number[] = [];
  for (let week = 0; week < 5; week++) {
    weights = adapt(weights, log([[0], [0]]));
    steps.push(weights[SITE]!.everyDays);
  }
  assert.deepEqual(steps, [2, 4, 7, 7, 7]);
  assert.deepEqual(adapt(weights, log([[0], [3]]))[SITE], { churn: 0.03, everyDays: 1 });
});

test('a first reading and an empty week change nothing', () => {
  const before = { [SITE]: { churn: 0, everyDays: 4 } };
  assert.deepEqual(adapt(before, log([[100, true]])), before);
  assert.deepEqual(adapt(before, log([])), before);
});

test('the weights move when the week ends, and two machines that saw the same agree', (t) => {
  const [one, two] = [journal(t), journal(t)];
  for (const { seen } of [one, two]) seen.reading(SITE, { pages: 100, changed: 0, first: false });
  assert.equal(one.seen.weight(SITE).everyDays, 1, 'still the same week');
  one.pass(7);
  two.pass(7);
  assert.equal(one.seen.weight(SITE).everyDays, 2);
  assert.deepEqual(one.seen.weights(), two.seen.weights());
  one.pass(7); // a week in which nothing was read
  assert.equal(one.seen.weight(SITE).everyDays, 2);
});

test('a site that refuses waits one week, then two, then four', (t) => {
  const { seen, pass } = journal(t);
  const waits: number[] = [];
  for (let i = 0; i < 4; i++) {
    seen.refused(SITE, 'robots');
    const aside = seen.setAside(SITE)!;
    const days = Math.round((Date.parse(aside.retryAt) - (START.getTime() + waits.reduce((a, b) => a + b, 0) * DAY)) / DAY);
    waits.push(days);
    seen.refused(SITE, 'robots'); // tried again by hand, too early to count
    assert.equal(seen.setAside(SITE)!.retryAt, aside.retryAt);
    pass(days);
  }
  assert.deepEqual(waits, [7, 14, 28, 28]);
  seen.reading(SITE, { pages: 1, changed: 0, first: true });
  assert.equal(seen.setAside(SITE), null, 'a site that accepts again is no longer set aside');
});

test('demand keeps host names only, and forgets after two weeks', (t) => {
  const { dir, seen, pass } = journal(t);
  for (const host of ['lapresse.test', 'lapresse.test', 'autre.test', 'suivi.test']) seen.asked(host);
  seen.asked('ce que je cherche');
  seen.asked('__proto__');
  assert.deepEqual(seen.suggestions(new Set(['suivi.test'])), [
    { site: 'lapresse.test', times: 2 },
    { site: 'autre.test', times: 1 },
  ]);
  const file = join(dir, 'observations', `${weekOf(START)}.json`);
  assert.ok(!readFileSync(file, 'utf8').includes('cherche'));
  pass(14);
  assert.deepEqual(seen.suggestions(new Set()), []);
  pass(70);
  seen.asked('neuf.test');
  assert.ok(!existsSync(file), 'old weeks are erased');
  assert.equal(readdirSync(join(dir, 'observations')).length, 1);
});

test('an unfollowed site leaves no trace in the journal', (t) => {
  const { dir, seen, pass } = journal(t);
  seen.reading(SITE, { pages: 10, changed: 1, first: false });
  seen.refused(SITE, 'tdm');
  pass(7);
  seen.weights();
  seen.forget(SITE);
  const files = ['weights.json', 'refused.json', ...readdirSync(join(dir, 'observations')).map((f) => join('observations', f))];
  for (const file of files) assert.ok(!readFileSync(join(dir, file), 'utf8').includes('example.org'), file);
});

test('copies online at the same rare hour do not add up', () => {
  const now = START;
  const hourly = (share: (hour: number) => number) =>
    Array.from({ length: 7 * 24 }, (_, hour) => ({ at: now.getTime() - hour * 3_600_000, share: share(hour) }));
  const alwaysOn = availabilityOverTime(hourly(() => 1), now);
  // Three holders, all online the same hour of the week: one round out of 168.
  const rarelyOn = availabilityOverTime(hourly((hour) => (hour === 20 ? 1 : 0)), now);
  assert.equal(alwaysOn, 1);
  assert.equal(rarelyOn, 1 / 168);
  assert.equal(availabilityOverTime([{ at: now.getTime() - 8 * DAY, share: 1 }], now), 0, 'older than a week');

  const site = (siteId: string, availability: number, asked = 0) => ({ siteId, availability, asked, peerId: 'me', freePeers: [] });
  const plan = (sites: ReturnType<typeof site>[]) => adoptionPlan({ enabled: true, freeSlots: 5, approved: sites }).map((a) => a.siteId);
  assert.deepEqual(plan([site('rich', alwaysOn), site('poor', rarelyOn)]), ['poor']);
  assert.deepEqual(plan([site('quiet', 0.51), site('wanted', 0.55, 3), site('gone', 0.05)]), ['gone', 'wanted', 'quiet']);
});

test('the monthly review skips no page when readings are days apart', () => {
  const urls = Array.from({ length: 300 }, (_, i) => `https://example.org/${i}`);
  for (const every of [1, 2, 4, 7]) {
    const reviewed = new Set<string>();
    for (let day = every; day <= 30 + every; day += every) {
      const now = new Date(START.getTime() + day * DAY);
      const since = new Date(now.getTime() - every * DAY);
      for (const url of urls) if (dueForReview(url, now, since)) reviewed.add(url);
    }
    assert.equal(reviewed.size, urls.length, `read every ${every} days`);
  }
});
