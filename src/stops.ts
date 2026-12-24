import { lineColour } from './components/LineBadge';
import { MIN, mins } from './time';
import { TIGHT_MINS, type Trip } from './transit';

export type Item =
  | { kind: 'stop'; key: string; time: number; name: string; colour: string; major: boolean; tag?: string; passed: boolean }
  | { kind: 'change'; key: string; wait: number; tight: boolean; walk?: string; station: string; next: string; nextStatus: string; nextLate: boolean }
  | { kind: 'now'; key: string; label: string; colour: string; status: string };

const legStatus = (delay: number, cancelled: boolean, live: boolean) =>
  cancelled ? 'cancelled' : delay >= 1 ? `${delay} min late` : live ? 'on time' : '';

/**
 * Every stop of a trip as list items: board, stops between, get off or change, with a
 * "now" marker where the train is by the clock.
 */
export function buildItems(trip: Trip, now: number): Item[] {
  const items: Item[] = [];
  const last = trip.legs.length - 1;

  trip.legs.forEach((leg, i) => {
    const colour = lineColour(leg.name, leg.bus);
    const stop = (time: number, name: string, major: boolean, tag?: string): Item =>
      ({ kind: 'stop', key: `${i}-${name}-${time}`, time, name, colour, major, tag, passed: time < now });

    items.push(stop(leg.depart, leg.from, true, i === 0 ? 'GET ON' : `BOARD ${leg.name}`));
    for (const s of leg.stops) items.push(stop(s.time, s.name, false));
    items.push(stop(leg.arrive, leg.to, true, i === last ? 'GET OFF' : 'CHANGE'));

    const next = trip.legs[i + 1];
    if (next) {
      const wait = mins(next.depart - leg.arrive);
      items.push({
        kind: 'change', key: `change-${i}`, wait, tight: wait <= TIGHT_MINS,
        walk: leg.to === next.from ? undefined : `Walk to ${next.from}`, station: leg.to,
        next: next.name, nextStatus: legStatus(next.delay, next.cancelled, true), nextLate: next.delay >= 1,
      });
    }
  });

  // Where the train is, going by the times.
  const riding = trip.legs.find(l => l.depart <= now && now < l.arrive);
  if (riding) {
    const colour = lineColour(riding.name, riding.bus);
    const stops = items.filter((x): x is Extract<Item, { kind: 'stop' }> => x.kind === 'stop' && x.colour === colour);
    const nextIdx = items.findIndex(x => x.kind === 'stop' && x.time >= now && x.colour === colour);
    const prev = stops.filter(s => s.time < now).at(-1);
    const next = nextIdx >= 0 ? (items[nextIdx] as Extract<Item, { kind: 'stop' }>) : undefined;
    if (prev && next) {
      const status = legStatus(riding.delay, riding.cancelled, true);
      items.splice(nextIdx, 0, {
        kind: 'now', key: 'now', colour,
        label: now - prev.time < 2 * MIN ? `Just left ${prev.name}` : `Between ${prev.name} and ${next.name}`,
        status: status ? ` · ${status}` : '',
      });
    }
  }
  return items;
}

/** The change coming up that is worth a warning, if any. */
export function nextTightChange(trip: Trip, now: number) {
  for (let i = 1; i < trip.legs.length; i++) {
    const prev = trip.legs[i - 1];
    const wait = mins(trip.legs[i].depart - prev.arrive);
    if (prev.arrive > now && wait <= TIGHT_MINS) return { station: prev.to, wait, mins: mins(prev.arrive - now), arriving: prev, next: trip.legs[i] };
  }
  return null;
}
