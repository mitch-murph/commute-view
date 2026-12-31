import { useCallback, useEffect, useRef, useState } from 'react';
import { loadAlerts, type Alerts } from './alerts';
import { config, destinations } from './config';
import { useStored } from './hooks';
import { MIN, sydneyParams, timeToday } from './time';
import { access, loadStation, mergeTrips, type Direction, type PlanQuery, type Trip, type When } from './transit';

export type Mode = 'now' | 'leave' | 'arrive';

/** Out of view this long, and the destination goes back to the office. */
const FORGET_DESTINATION = 60 * MIN;

/** How far infinite scroll goes each way: a batch is 10 trips per station, so this is several hours. */
const MAX_PAGES = 5;

/** Not loaded for this long, and what was fetched before no longer joins up with what's next. */
const STALE = 30 * MIN;

interface Batch { at: number; trips: Trip[] }

/** What has been fetched for one station, apart from the first batch. */
interface Store {
  batches: Map<string, Batch>;   // by direction and number
  first: Trip[];                 // the last first batch
  gone: Trip[];                  // trains that have since dropped out of it
  anchor?: number;               // where paging backwards starts
}

const newCache = () => ({ question: '', loadedAt: 0, stations: new Map<string, Store>() });

const lastDeparture = (trips: Trip[], otherwise: number) => Math.max(otherwise, ...trips.map(t => t.depart));
const firstDeparture = (trips: Trip[], otherwise: number) => Math.min(otherwise, ...trips.map(t => t.depart));
const firstArrival = (trips: Trip[], otherwise: number) => (trips.length ? Math.min(...trips.map(t => t.arrive)) : otherwise);

const defaultDirection = (): Direction => (Number(sydneyParams(Date.now()).itdTime.slice(0, 2)) < 12 ? 'work' : 'home');

export function useCommute() {
  const [direction, setDirection] = useState<Direction>(defaultDirection);
  const [city, setCityState] = useState(destinations[0]); // never saved
  const [mode, setModeState] = useState<Mode>('now');
  const [clockTime, setClockTime] = useStored('clockTime', config.arriveBy);
  const [car, setCar] = useStored<string>('car', config.stations[0].id);
  const [extra, setExtra] = useState({ earlier: 0, later: 0 }); // batches scrolled for, each way
  const [shown, setShown] = useState({ earlier: 0, later: 0, moreEarlier: false, moreLater: false });
  const [trips, setTrips] = useState<Trip[]>([]);
  const [alerts, setAlerts] = useState<Alerts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const run = useRef(0);
  const alertsAt = useRef(0);
  const cache = useRef(newCache());

  const load = useCallback(async () => {
    const mine = ++run.current;
    const t = Date.now();
    const plan: PlanQuery = { mode, at: mode === 'now' ? t : timeToday(clockTime, t) };
    const stations = direction === 'home' ? config.stations.filter(s => s.id === car) : config.stations;
    const failures: string[] = [];

    const arriving = mode === 'arrive' && direction === 'work';
    // One batch comes with the first: the trains before, or for a deadline, the ones after it.
    const wanted = { earlier: extra.earlier + (arriving ? 0 : 1), later: extra.later + (arriving ? 1 : 0) };

    const question = mode === 'now' ? 'now' : String(plan.at);
    if (cache.current.question !== question || (mode === 'now' && t - cache.current.loadedAt > STALE)) {
      cache.current = { ...newCache(), question };
    }
    const { stations: stores } = cache.current;
    cache.current.loadedAt = t;

    // The first batch is fetched every time, for live times. The rest are only refreshed now and then.
    const lists = await Promise.all(stations.map(async s => {
      const offset = direction === 'work' ? access(s) : city.walkMins;
      const base = mode === 'now' ? t - 5 * MIN : plan.at + offset * MIN;
      const start: When = arriving ? { arriveBy: plan.at - city.walkMins * MIN } : { from: base };
      let store = stores.get(s.id);
      if (!store) stores.set(s.id, store = { batches: new Map(), first: [], gone: [] });
      const { batches } = store;
      const cached = async (key: string, when: When) => {
        if (mine !== run.current) return []; // replaced by a newer load: don't spend requests on it
        let batch = batches.get(key);
        if (!batch || t - batch.at > 3 * MIN) {
          batch = { at: t, trips: await loadStation(s, direction, when, city) };
          batches.set(key, batch);
        }
        return batch.trips;
      };
      try {
        const first = await loadStation(s, direction, start, city);
        if (mine !== run.current) return null;
        // As time moves on, trains drop off the front of the first batch. Hold on to them.
        if (mode === 'now') store.gone = mergeTrips(store.first.filter(p => p.depart < base), store.gone);
        store.first = first;
        // The overlap picks up slower trains that left before the first batch.
        store.anchor ??= firstArrival(first, base) + 10 * MIN;

        const earlier = async () => {
          const found: Trip[] = [];
          let until = store.anchor!;
          let top = firstDeparture(first, arriving ? Infinity : base);
          let more = true;
          for (let i = 0; i < wanted.earlier && more; i++) {
            const batch = await cached(`earlier${i}`, { arriveBy: until });
            found.push(...batch);
            const next = firstDeparture(batch, top);
            more = next < top;
            top = next;
            until = firstArrival(batch, until) - MIN;
          }
          return { found, top, more };
        };
        const later = async () => {
          const found: Trip[] = [];
          let end = lastDeparture(first, arriving ? 0 : base);
          let more = end > 0;
          for (let i = 0; i < wanted.later && more; i++) {
            const batch = await cached(`later${i}`, { from: end + MIN });
            found.push(...batch);
            const next = lastDeparture(batch, end);
            more = next > end;
            end = next;
          }
          return { found, end, more };
        };

        const [before, after] = await Promise.all([earlier(), later()]);
        return { trips: mergeTrips(first, after.found, store.gone, before.found), before, after };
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
      // Stop where the first station runs out, so later batches never slot trains into the middle.
      const floor = Math.max(...ok.map(l => (l.before.more ? l.before.top : -Infinity)));
      const horizon = Math.min(...ok.map(l => (l.after.more ? l.after.end : Infinity)));
      setTrips(mergeTrips(...ok.map(l => l.trips)).filter(t => t.depart >= floor && t.depart <= horizon));
      setShown({
        ...(failures.length ? { earlier: -1, later: -1 } : extra),
        moreEarlier: ok.some(l => l.before.more),
        moreLater: ok.some(l => l.after.more),
      });
      setUpdatedAt(Date.now());
    }
    setLoading(false);

    if (Date.now() - alertsAt.current > 3 * MIN) {
      alertsAt.current = Date.now();
      loadAlerts().then(setAlerts).catch(() => { alertsAt.current = 0; });
    }
  }, [direction, city, mode, clockTime, car, extra]);

  // Reload whenever the question changes, then keep it fresh while the page is open.
  useEffect(() => {
    setLoading(true);
    load();
    const id = setInterval(load, 30_000);
    const wake = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', wake);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', wake); };
  }, [load]);

  const reset = () => {
    cache.current = newCache();
    setExtra({ earlier: 0, later: 0 });
    setShown({ earlier: 0, later: 0, moreEarlier: false, moreLater: false });
    setTrips([]);
  };
  const hiddenAt = useRef(0);
  useEffect(() => {
    const on = () => {
      if (document.visibilityState === 'hidden') hiddenAt.current = Date.now();
      else if (city !== destinations[0] && Date.now() - hiddenAt.current > FORGET_DESTINATION) {
        reset();
        setCityState(destinations[0]);
      }
    };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, [city]);

  return {
    city,
    setCity: (id: string) => {
      const next = destinations.find(d => d.id === id);
      if (next && next !== city) { reset(); setCityState(next); }
    },
    direction, mode, clockTime, car, trips, alerts, error, loading, updatedAt,
    plan: { mode, at: mode === 'now' ? Date.now() : timeToday(clockTime) } satisfies PlanQuery,
    swap: () => { reset(); setDirection(d => (d === 'work' ? 'home' : 'work')); setModeState(m => (m === 'arrive' ? 'now' : m)); },
    setMode: (m: Mode) => { reset(); setModeState(m); },
    setClockTime: (v: string) => { reset(); setClockTime(v); },
    setCar: (id: string) => { reset(); setCar(id); },
    hasEarlier: shown.moreEarlier && extra.earlier < MAX_PAGES,
    loadingEarlier: shown.earlier < extra.earlier,
    loadEarlier: () => { if (shown.earlier === extra.earlier && extra.earlier < MAX_PAGES) setExtra({ ...extra, earlier: extra.earlier + 1 }); },
    hasLater: shown.moreLater && extra.later < MAX_PAGES,
    loadingLater: shown.later < extra.later,
    loadLater: () => { if (shown.later === extra.later && extra.later < MAX_PAGES) setExtra({ ...extra, later: extra.later + 1 }); },
    refresh: load,
  };
}

export type Commute = ReturnType<typeof useCommute>;
