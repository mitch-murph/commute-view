// Live check of the data layer against Transport for NSW. Run: npm run smoke
import { readFileSync } from 'node:fs';
const env = readFileSync('.env.local', 'utf8').match(/VITE_TFNSW_API_KEY=(.*)/)?.[1] ?? '';
(globalThis as any).process.env.VITE_TFNSW_API_KEY = env.trim();

const { apiBase } = await import('../src/api');
apiBase.value = 'https://api.transport.nsw.gov.au/v1/tp';
const { config } = await import('../src/config');
const { loadStation, mergeTrips, pickBest, changeWaits } = await import('../src/transit');
const { loadAlerts, summarise } = await import('../src/alerts');
const { clock, MIN } = await import('../src/time');

const now = Date.now();
const plan = { mode: 'now' as const, at: now };
const from = now - 20 * MIN;
const lists = await Promise.all(config.stations.map(s => loadStation(s, 'work', from, plan)));
const trips = mergeTrips(...lists);
console.log(`${trips.length} trips, window starts ${clock(from)}, now ${clock(now)}`);
const best = pickBest(trips, plan, now);
for (const t of trips) {
  console.log(
    (t === best ? 'BEST ' : '     ') + clock(t.depart), t.legs.map(l => l.name).join('>'), t.startName,
    `arr ${clock(t.arrive)} delay ${t.delay} ${t.cancelled ? 'CANCELLED ' : ''}${t.live ? 'live ' : ''}waits ${changeWaits(t)} stops ${t.legs.map(l => l.stops.length)}`,
  );
}
const alerts = await loadAlerts();
console.log('works', alerts.works.length, 'summary', summarise(alerts, new Set(['T2', 'T8', 'T9'])));
