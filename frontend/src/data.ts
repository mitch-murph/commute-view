import { useCallback, useEffect, useRef, useState } from 'react';
import { loadAlerts, type Alerts } from './alerts';
import { config } from './config';
import { useStored } from './hooks';
import { MIN, sydneyParams, timeToday } from './time';
import { access, loadStation, mergeTrips, type Direction, type PlanQuery, type Trip } from './transit';

export type Mode = 'now' | 'leave' | 'arrive';

/** How far back "Leave now" goes. */
const PAST = 120 * MIN;

/** How far infinite scroll goes: a batch is 10 trips per station, so this is several hours. */
const MAX_PAGES = 5;

interface Batch { at: number; trips: Trip[] }

const lastDeparture = (trips: Trip[], otherwise: number) => Math.max(otherwise, ...trips.map(t => t.depart));

const defaultDirection = (): Direction => (Number(sydneyParams(Date.now()).itdTime.slice(0, 2)) < 12 ? 'work' : 'home');

export function useCommute() {
  const [direction, setDirection] = useState<Direction>(defaultDirection);
  const [mode, setModeState] = useState<Mode>('now');
  const [clockTime, setClockTime] = useStored('clockTime', config.arriveBy);
  const [car, setCar] = useStored<string>('car', config.stations[0].id);
  const [pages, setPages] = useState(1);         // batches of trains wanted, per station
  const [shown, setShown] = useState({ pages: 0, more: false });
  const [trips, setTrips] = useState<Trip[]>([]);
  const [alerts, setAlerts] = useState<Alerts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const run = useRef(0);
  const alertsAt = useRef(0);
  const cache = useRef(new Map<string, Batch>()); // the past and later batches, by station and number

  const load = useCallback(async () => {
    const mine = ++run.current;
    const t = Date.now();
    const plan: PlanQuery = { mode, at: mode === 'now' ? t : timeToday(clockTime, t) };
    const stations = direction === 'home' ? config.stations.filter(s => s.id === car) : config.stations;
    const failures: string[] = [];

    const batches = cache.current;
    const paging = !(mode === 'arrive' && direction === 'work'); // nothing to add after a deadline

    // The first batch is fetched every time, for live times. The rest are only refreshed now and then.
    const lists = await Promise.all(stations.map(async s => {
      const offset = direction === 'work' ? access(s) : config.walkMins;
      const base = mode === 'now' ? t - 5 * MIN : plan.at + offset * MIN;
      const cached = async (key: string, from: number) => {
        let batch = batches.get(`${s.id}|${key}`);
        if (!batch || t - batch.at > 3 * MIN) {
          batch = { at: t, trips: await loadStation(s, direction, from, plan) };
          batches.set(`${s.id}|${key}`, batch);
        }
        return batch.trips;
      };
      // Batch after batch from two hours ago, until they reach the first batch.
      const earlier = async (until: number) => {
        const found: Trip[] = [];
        for (let i = 0, from = t - PAST; i < 4 && from < until; i++) {
          const batch = await cached(`past${i}`, from);
          found.push(...batch);
          const last = lastDeparture(batch, from);
          if (last === from) break;
          from = last + MIN;
        }
        return found;
      };
      try {
        // A request holds only 10 trips, so the past gets its own and leaves the first batch for what's next.
        const [found, past] = await Promise.all([
          loadStation(s, direction, base, plan),
          mode === 'now' ? earlier(base) : Promise.resolve([]),
        ]);
        let end = lastDeparture(found, base);
        let more = paging;
        for (let i = 1; i < pages && more; i++) {
          const batch = await cached(String(i), end + MIN);
          found.push(...batch);
          const next = lastDeparture(batch, end);
          more = next > end;
          end = next;
        }
        found.push(...past.filter(p => p.depart < base && p.depart >= t - PAST));
        return { trips: found, end, more };
      } catch (e) {
        failures.push(String((e as Error).message ?? e));
        return null;
      }
    }));
    if (mine !== run.current) return; // a newer load has started

    const ok = lists.filter(l => l !== null);
    if (failures.length) setError(failures[0]);
    else setError(null);
    if (ok.length) {
      // Stop where the first station runs out, so later batches never slot trains in above.
      const horizon = Math.min(...ok.map(l => (l.more ? l.end : Infinity)));
      setTrips(mergeTrips(...ok.map(l => l.trips)).filter(t => t.depart <= horizon));
      setShown({ pages: failures.length ? 0 : pages, more: ok.some(l => l.more) });
      setUpdatedAt(Date.now());
    }
    setLoading(false);

    if (Date.now() - alertsAt.current > 3 * MIN) {
      alertsAt.current = Date.now();
      loadAlerts().then(setAlerts).catch(() => { alertsAt.current = 0; });
    }
  }, [direction, mode, clockTime, car, pages]);

  // Reload whenever the question changes, then keep it fresh while the page is open.
  useEffect(() => {
    setLoading(true);
    load();
    const id = setInterval(load, 30_000);
    const wake = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', wake);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', wake); };
  }, [load]);

  const reset = () => { cache.current = new Map(); setPages(1); setShown({ pages: 0, more: false }); setTrips([]); };
  return {
    direction, mode, clockTime, car, trips, alerts, error, loading, updatedAt,
    plan: { mode, at: mode === 'now' ? Date.now() : timeToday(clockTime) } satisfies PlanQuery,
    swap: () => { reset(); setDirection(d => (d === 'work' ? 'home' : 'work')); setModeState(m => (m === 'arrive' ? 'now' : m)); },
    setMode: (m: Mode) => { reset(); setModeState(m); },
    setClockTime: (v: string) => { reset(); setClockTime(v); },
    setCar: (id: string) => { reset(); setCar(id); },
    hasMore: shown.more && pages < MAX_PAGES,
    loadingMore: pages > 1 && shown.pages < pages,
    loadMore: () => { if (shown.pages === pages && pages < MAX_PAGES) setPages(pages + 1); },
    refresh: load,
  };
}

export type Commute = ReturnType<typeof useCommute>;
