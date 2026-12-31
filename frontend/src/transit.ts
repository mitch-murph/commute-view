import { api } from './api';
import { config, type Station, destinations, type Destination } from './config';
import { MIN, mins, sydneyParams } from './time';

export type Direction = 'work' | 'home';

export interface Stop { name: string; time: number }

export interface Leg {
  name: string;          // "T2"
  bus: boolean;
  towards: string;
  from: string;
  fromPlatform: string;
  depart: number;
  plannedDepart: number;
  to: string;
  arrive: number;
  /** Intermediate stops that have a time (express runs skip the rest). */
  stops: Stop[];
  cancelled: boolean;
  /** Minutes late leaving the first stop of this leg. */
  delay: number;
}

export interface Trip {
  id: string;
  station: Station;
  direction: Direction;
  depart: number;
  plannedDepart: number;
  arrive: number;
  startName: string;
  endName: string;
  cancelled: boolean;
  live: boolean;
  delay: number;
  /** When to leave the front door (work) or your desk (home). */
  leave: number;
  /** When you are at your desk (work) or your front door (home). */
  done: number;
  legs: Leg[];
}

// ---- Trip planner response shapes (only the fields we use) ----
interface ApiStop {
  name: string;
  id?: string;
  disassembledName?: string;
  parent?: { id?: string };
  properties?: { platformName?: string };
  departureTimePlanned?: string;
  departureTimeEstimated?: string;
  arrivalTimePlanned?: string;
  arrivalTimeEstimated?: string;
}
interface ApiLeg {
  origin: ApiStop;
  destination: ApiStop;
  isCancelled?: boolean;
  realtimeStatus?: string[];
  isRealtimeControlled?: boolean;
  stopSequence?: ApiStop[];
  transportation?: { disassembledName?: string; number?: string; product?: { class?: number }; destination?: { name?: string } };
}
interface ApiJourney { legs: ApiLeg[] }

export const lineCode = (name?: string) => /^(T\d+|M\d+)/.exec(name ?? '')?.[1];
// "Granville Station, Platform 3, Granville" -> "Granville"
export const stationName = (stop: { name: string }) => stop.name.split(',')[0].replace(/ Station$/, '');

const isWalk = (leg: ApiLeg) => [99, 100].includes(leg.transportation?.product?.class ?? -1);
const isCancelled = (leg: ApiLeg) => Boolean(leg.isCancelled || leg.realtimeStatus?.includes('CANCELLED'));
const at = (stop: ApiStop, kind: 'departure' | 'arrival') =>
  Date.parse((stop as any)[`${kind}TimeEstimated`] ?? (stop as any)[`${kind}TimePlanned`]);

/** Minutes from the front door to the platform. */
export const access = (station: Station) => station.driveMins + config.parkMins;

export function parseJourney(journey: ApiJourney, station: Station, direction: Direction, city: Destination = destinations[0]): Trip | null {
  const legs = journey.legs.filter(l => !isWalk(l));
  if (!legs.length) return null;
  const first = legs[0];
  const start = journey.legs[0];
  const end = journey.legs[journey.legs.length - 1];
  const depart = at(isWalk(start) ? start.origin : first.origin, 'departure');
  const arrive = at(end.destination, 'arrival');
  const toWork = direction === 'work';
  const plannedDepart = Date.parse(first.origin.departureTimePlanned ?? '') || depart;

  return {
    id: `${station.id}|${first.origin.departureTimePlanned}|${end.destination.arrivalTimePlanned}`,
    station,
    direction,
    depart,
    plannedDepart,
    arrive,
    startName: stationName(start.origin),
    endName: stationName(end.destination),
    cancelled: legs.some(isCancelled),
    live: legs.some(l => l.isRealtimeControlled),
    delay: mins(depart - plannedDepart),
    leave: depart - (toWork ? access(station) : city.walkMins) * MIN,
    done: arrive + (toWork ? city.walkMins : access(station)) * MIN,
    legs: legs.map(l => {
      const legDepart = at(l.origin, 'departure');
      const legPlanned = Date.parse(l.origin.departureTimePlanned ?? '') || legDepart;
      return {
        name: l.transportation?.disassembledName ?? l.transportation?.number ?? '?',
        bus: ![1, 2].includes(l.transportation?.product?.class ?? 1),
        towards: l.transportation?.destination?.name?.replace(/ Station.*$/, '') ?? '',
        from: stationName(l.origin),
        fromPlatform: l.origin.properties?.platformName ?? '',
        depart: legDepart,
        plannedDepart: legPlanned,
        to: stationName(l.destination),
        arrive: at(l.destination, 'arrival'),
        stops: (l.stopSequence ?? []).slice(1, -1)
          .map(p => ({
            name: stationName({ name: p.name || p.disassembledName || '' }),
            time: Date.parse(p.departureTimeEstimated ?? p.arrivalTimeEstimated ?? p.departureTimePlanned ?? p.arrivalTimePlanned ?? ''),
          }))
          .filter(p => Number.isFinite(p.time)),
        cancelled: isCancelled(l),
        delay: mins(legDepart - legPlanned),
      };
    }),
  };
}

/** Minutes between getting off one leg and boarding the next. */
export const changeWaits = (t: Trip) => t.legs.slice(1).map((l, i) => mins(l.depart - t.legs[i].arrive));

export const TIGHT_MINS = 3;

export interface PlanQuery {
  mode: 'now' | 'leave' | 'arrive';
  /** The chosen clock time as a moment (ignored for "now"). */
  at: number;
}

/** The most trips the planner will take in one request: ask for more and it returns only 5. */
export const MAX_TRIPS = 10;

/** Trains leaving from a time onwards, or the latest ones getting off by a time. */
export type When = { from: number } | { arriveBy: number };

/** Trips for one station and direction. */
export async function loadStation(station: Station, direction: Direction, when: When, city: Destination = destinations[0], count = MAX_TRIPS): Promise<Trip[]> {
  const toWork = direction === 'work';
  const data = await api<{ journeys?: ApiJourney[] }>('trip', {
    depArrMacro: 'arriveBy' in when ? 'arr' : 'dep',
    type_origin: 'any', name_origin: toWork ? station.id : city.id,
    type_destination: 'any', name_destination: toWork ? city.id : station.id,
    calcNumberOfTrips: String(count), TfNSWTR: 'true', ...sydneyParams('arriveBy' in when ? when.arriveBy : when.from),
  });
  return (data.journeys ?? [])
    .map(j => parseJourney(j, station, direction, city))
    .filter((t): t is Trip => t !== null && ('arriveBy' in when || t.depart >= when.from - MIN));
}

/** Soonest arrival first; fewer changes break ties. For "arrive by", the latest start wins. */
export function compareTrips(plan: PlanQuery, toWork: boolean) {
  const arriving = plan.mode === 'arrive' && toWork;
  return (a: Trip, b: Trip) =>
    (arriving ? Math.floor(b.leave / MIN) - Math.floor(a.leave / MIN) : 0) ||
    Math.floor(a.done / MIN) - Math.floor(b.done / MIN) ||
    a.legs.length - b.legs.length;
}

/** The trip to recommend: still catchable, not cancelled, and in time if there is a deadline. */
export function pickBest(trips: Trip[], plan: PlanQuery, now: number): Trip | undefined {
  const toWork = trips[0]?.direction === 'work';
  return trips
    .filter(t => !t.cancelled && t.leave >= now - MIN
      && !(plan.mode === 'leave' && t.leave < plan.at - MIN)
      && !(plan.mode === 'arrive' && toWork && t.done > plan.at))
    .sort(compareTrips(plan, toWork))[0];
}

/**
 * Merge trip lists (several stations) into one row per train.
 * The planner offers the same train with and without a change at the end; keep the better of
 * the two (the earlier arrival, but a direct trip wins if it is within 2 minutes).
 */
export function mergeTrips(...lists: Trip[][]): Trip[] {
  const better = (a: Trip, b: Trip) =>
    Math.abs(a.arrive - b.arrive) <= 2 * MIN ? a.legs.length <= b.legs.length : a.arrive < b.arrive;
  const byTrain = new Map<string, Trip>();
  for (const t of lists.flat()) {
    const key = `${t.station.id}|${t.legs[0].plannedDepart}|${t.legs[0].name}`;
    const seen = byTrain.get(key);
    if (!seen || !better(seen, t)) byTrain.set(key, t);
  }
  return [...byTrain.values()].sort((a, b) => a.depart - b.depart);
}
