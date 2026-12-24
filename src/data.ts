import { useCallback, useEffect, useRef, useState } from 'react';
import { loadAlerts, type Alerts } from './alerts';
import { config } from './config';
import { useStored } from './hooks';
import { MIN, sydneyParams, timeToday } from './time';
import { access, loadStation, mergeTrips, type Direction, type PlanQuery, type Trip } from './transit';

export type Mode = 'now' | 'leave' | 'arrive';

const defaultDirection = (): Direction => (Number(sydneyParams(Date.now()).itdTime.slice(0, 2)) < 12 ? 'work' : 'home');

export function useCommute() {
  const [direction, setDirection] = useState<Direction>(defaultDirection);
  const [mode, setModeState] = useState<Mode>('now');
  const [clockTime, setClockTime] = useStored('clockTime', config.arriveBy);
  const [car, setCar] = useStored<string>('car', config.stations[0].id);
  const [lookback, setLookback] = useState(0);   // extra minutes of earlier trains
  const [count, setCount] = useState(8);          // trips asked of the planner, per station
  const [trips, setTrips] = useState<Trip[]>([]);
  const [alerts, setAlerts] = useState<Alerts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const run = useRef(0);
  const alertsAt = useRef(0);

  const load = useCallback(async () => {
    const mine = ++run.current;
    const t = Date.now();
    const plan: PlanQuery = { mode, at: mode === 'now' ? t : timeToday(clockTime, t) };
    const stations = direction === 'home' ? config.stations.filter(s => s.id === car) : config.stations;
    const failures: string[] = [];

    const lists = await Promise.all(stations.map(s => {
      const offset = direction === 'work' ? access(s) : config.walkMins;
      const base = mode === 'now' ? t - 20 * MIN : plan.at + offset * MIN;
      return loadStation(s, direction, base - lookback * MIN, plan, count).catch(e => { failures.push(String(e.message ?? e)); return []; });
    }));
    if (mine !== run.current) return; // a newer load has started

    if (failures.length === stations.length) {
      setError(failures[0]);
    } else {
      setError(null);
      setTrips(mergeTrips(...lists));
      setUpdatedAt(Date.now());
    }
    setLoading(false);

    if (Date.now() - alertsAt.current > 3 * MIN) {
      alertsAt.current = Date.now();
      loadAlerts().then(setAlerts).catch(() => { alertsAt.current = 0; });
    }
  }, [direction, mode, clockTime, car, lookback, count]);

  // Reload whenever the question changes, then keep it fresh while the page is open.
  useEffect(() => {
    setLoading(true);
    load();
    const id = setInterval(load, 30_000);
    const wake = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', wake);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', wake); };
  }, [load]);

  const reset = () => { setLookback(0); setCount(8); setTrips([]); };
  return {
    direction, mode, clockTime, car, trips, alerts, error, loading, updatedAt,
    plan: { mode, at: mode === 'now' ? Date.now() : timeToday(clockTime) } satisfies PlanQuery,
    swap: () => { reset(); setDirection(d => (d === 'work' ? 'home' : 'work')); setModeState(m => (m === 'arrive' ? 'now' : m)); },
    setMode: (m: Mode) => { reset(); setModeState(m); },
    setClockTime: (v: string) => { reset(); setClockTime(v); },
    setCar: (id: string) => { reset(); setCar(id); },
    earlier: () => setLookback(l => l + 30),
    later: () => setCount(c => c + 6),
    refresh: load,
  };
}

export type Commute = ReturnType<typeof useCommute>;
