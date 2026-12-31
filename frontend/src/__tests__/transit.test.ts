import { describe, expect, it } from 'vitest';
import { config } from '../config';
import { changeWaits, mergeTrips, parseJourney, pickBest, stationName, type Trip } from '../transit';

const station = config.stations[0];
const stop = (name: string, dep: string, extra: object = {}) => ({
  name, departureTimePlanned: dep, arrivalTimePlanned: dep, ...extra,
});
const leg = (line: string, from: string, depart: string, to: string, arrive: string, stops: any[] = []) => ({
  origin: stop(`${from} Station, Platform 1, ${from}`, depart),
  destination: stop(`${to} Station, Platform 2, ${to}`, arrive),
  transportation: { disassembledName: line, product: { class: 1 }, destination: { name: `${to} Station` } },
  isRealtimeControlled: true,
  stopSequence: [stop('', depart), ...stops, stop('', arrive)],
});

describe('stationName', () => {
  it('keeps just the station', () => {
    expect(stationName({ name: 'Granville Station, Platform 3, Granville' })).toBe('Granville');
  });
});

describe('parseJourney', () => {
  it('uses the full stop name when disassembledName is only a platform (airport stations)', () => {
    const airport = { name: 'Domestic Airport Station, Platform 1, Mascot', disassembledName: ', Platform 1', departureTimePlanned: '2026-12-25T00:21:00Z' };
    const t = parseJourney({ legs: [leg('T8', 'Holsworthy', '2026-12-25T00:00:00Z', 'Wynyard', '2026-12-25T00:40:00Z', [airport])] } as any, station, 'work')!;
    expect(t.legs[0].stops.map(s => s.name)).toEqual(['Domestic Airport']);
  });

  it('reports change waits and delay from realtime estimates', () => {
    const first = leg('T2', 'Warwick Farm', '2026-12-25T00:00:00Z', 'Strathfield', '2026-12-25T00:30:00Z');
    (first.origin as any).departureTimeEstimated = '2026-12-25T00:03:00Z';
    const second = leg('T9', 'Strathfield', '2026-12-25T00:33:00Z', 'Wynyard', '2026-12-25T00:51:00Z');
    const t = parseJourney({ legs: [first, second] } as any, station, 'work')!;
    expect(t.delay).toBe(3);
    expect(changeWaits(t)).toEqual([3]);
  });
});

const trip = (over: Partial<Trip>): Trip => ({
  id: Math.random().toString(), station, direction: 'work', depart: 0, plannedDepart: 0, arrive: 0, startName: '', endName: '',
  cancelled: false, live: true, delay: 0, leave: 0, done: 0, legs: [{ name: 'T2', plannedDepart: 0 } as any], ...over,
});

describe('mergeTrips', () => {
  it('keeps one row per train, preferring the direct trip when arrivals are within 2 minutes', () => {
    const direct = trip({ arrive: 10 * 60_000, legs: [{ name: 'T8', plannedDepart: 1 } as any] });
    const withChange = trip({ arrive: 9 * 60_000, legs: [{ name: 'T8', plannedDepart: 1 } as any, { name: 'T1', plannedDepart: 2 } as any] });
    expect(mergeTrips([withChange, direct])).toEqual([direct]);
  });
});

describe('pickBest', () => {
  const now = 1_000_000;
  const plan = { mode: 'now' as const, at: now };
  it('skips cancelled and uncatchable trains, then takes the earliest finish', () => {
    const cancelled = trip({ cancelled: true, leave: now + 10 * 60_000, done: now + 50 * 60_000 });
    const missed = trip({ leave: now - 10 * 60_000, done: now + 30 * 60_000 });
    const slow = trip({ leave: now + 5 * 60_000, done: now + 70 * 60_000 });
    const good = trip({ leave: now + 8 * 60_000, done: now + 60 * 60_000 });
    expect(pickBest([cancelled, missed, slow, good], plan, now)).toBe(good);
  });

  it('never picks a train from before the chosen "leave at" time', () => {
    const at = now + 60 * 60_000;
    const before = trip({ leave: at - 20 * 60_000, done: at + 30 * 60_000 });
    const after = trip({ leave: at + 5 * 60_000, done: at + 60 * 60_000 });
    expect(pickBest([before, after], { mode: 'leave', at }, now)).toBe(after);
  });
});
