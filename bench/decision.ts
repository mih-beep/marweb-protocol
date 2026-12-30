/** Time to decide my duty on 100,000 sites with 10 subscribers each. Run: npx tsx bench/decision.ts */
import { duty } from '../src/decision.js';

const now = new Date('2026-12-30T00:00:00Z');
const peers = Array.from({ length: 9 }, (_, i) => ({ peerId: `peer-${i}`, cap: 5000, lastSeen: now.getTime() }));
const start = performance.now();
for (let i = 0; i < 100_000; i++) duty({ siteId: `site-${i}`, self: { peerId: 'me', cap: 5000 }, peers, now });
console.log(`100,000 sites, 10 subscribers each: ${((performance.now() - start) / 1000).toFixed(1)} s`);
