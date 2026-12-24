const { apiKey, office, stations, routes = [], hubs = [], townHall } = window.CONFIG;
const MIN = 60000;
const TZ = 'Australia/Sydney';

// Settings are a per-phone convenience, so storage failures are ignored.
const store = {
  get(k, fallback) {
    try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; }
  },
  set(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch {}
  },
};

let direction = 'work';
let car = store.get('car', 'any');
const times = { walk: window.CONFIG.walkMins, park: window.CONFIG.parkMins ?? 5, ...Object.fromEntries(stations.map(s => [s.id, s.driveMins])), townHall: townHall.walkMins, ...store.get('times', {}) };

const $ = id => document.getElementById(id);

// Minutes from your front door to the platform.
const access = station => times[station.id] + times.park;

// 'now', 'leave' (set off at a time) or 'arrive' (be at work by a time).
let plan = { mode: 'now', time: '' };

// Today's usual commute if you can still make it, otherwise the next one.
function usualPlan() {
  const { itdTime } = sydneyParams(Date.now());
  const hhmm = `${itdTime.slice(0, 2)}:${itdTime.slice(2)}`;
  const { arriveBy, leaveWork } = window.CONFIG;
  if (direction === 'work') return hhmm < '08:00' || hhmm >= '12:00' ? { mode: 'arrive', time: arriveBy } : { mode: 'now', time: '' };
  return hhmm < leaveWork ? { mode: 'leave', time: leaveWork } : { mode: 'now', time: '' };
}

// The chosen clock time as a moment. A time already past today means tomorrow.
function planTime() {
  const now = Math.floor(Date.now() / MIN) * MIN;
  if (plan.mode === 'now' || !plan.time) return now;
  const { itdTime } = sydneyParams(now);
  const [h, m] = plan.time.split(':').map(Number);
  let diff = h * 60 + m - (Number(itdTime.slice(0, 2)) * 60 + Number(itdTime.slice(2)));
  if (diff < -5) diff += 24 * 60;
  return now + diff * MIN;
}

const arriving = () => direction === 'work' && plan.mode === 'arrive' && Boolean(plan.time);
const routeWalk = route => (route.direction === 'home' ? times.townHall : times.walk);

// Best first: when arriving by a time you want the latest start, otherwise the earliest arrival.
const compare = (a, b) =>
  (arriving() ? Math.floor(b.leave / MIN) - Math.floor(a.leave / MIN) : 0) ||
  Math.floor(a.done / MIN) - Math.floor(b.done / MIN) || a.changes - b.changes;

// Builds elements with text nodes only, so API text is never parsed as HTML.
function el(tag, props = {}, ...kids) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids.flat().filter(k => k !== null && k !== false && k !== undefined));
  return node;
}

const clock = t => new Intl.DateTimeFormat('en-AU', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(t);
const mins = ms => Math.round(ms / MIN);

async function api(endpoint, params, retries = 1) {
  const query = new URLSearchParams({ outputFormat: 'rapidJSON', coordOutputFormat: 'EPSG:4326', ...params });
  try {
    const res = await fetch(`api/${endpoint}?${query}`, {
      headers: { Authorization: `apikey ${apiKey}` },
      signal: AbortSignal.timeout(15000),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`Transport NSW request failed (${res.status})`);
    return await res.json();
  } catch (e) {
    if (retries > 0) return api(endpoint, params, retries - 1);
    throw e;
  }
}

function sydneyParams(time) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-AU', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(time).map(x => [x.type, x.value]));
  return { itdDate: p.year + p.month + p.day, itdTime: p.hour + p.minute };
}

const lineCode = name => /^(T\d+|M\d+)/.exec(name ?? '')?.[1];

// "Granville Station, Platform 3, Granville" -> "Granville"
const stationName = stop => stop.name.split(',')[0].replace(/ Station$/, '');

const isWalk = leg => [99, 100].includes(leg.transportation?.product?.class);
const at = (stop, kind) => new Date(stop[`${kind}TimeEstimated`] ?? stop[`${kind}TimePlanned`]);

// Turns one API journey into door-to-door times. `walk` is the walk between the office and its station.
function parseJourney(journey, station, walk = times.walk) {
  const legs = journey.legs.filter(l => !isWalk(l));
  if (!legs.length) return null;
  const first = legs[0];
  const start = journey.legs[0];
  const end = journey.legs[journey.legs.length - 1];
  // Walks at either end count: some trips finish a station away from where you're going.
  const depart = at(isWalk(start) ? start.origin : first.origin, 'departure');
  const arrive = at(end.destination, 'arrival');
  const toWork = direction === 'work';
  return {
    station,
    // Timetabled times, so a trip keeps its identity while live estimates move.
    id: `${first.origin.departureTimePlanned}|${end.destination.arrivalTimePlanned}`,
    depart,
    arrive,
    startName: stationName(start.origin),
    endName: stationName(end.destination),
    cancelled: legs.some(isCancelled),
    live: legs.some(l => l.isRealtimeControlled),
    delay: mins(at(first.origin, 'departure') - new Date(first.origin.departureTimePlanned)),
    leave: new Date(depart - (toWork ? access(station) : walk) * MIN),
    done: new Date(arrive.getTime() + (toWork ? walk : times[station.id]) * MIN),
    changes: legs.length - 1,
    lines: legs.map(l => ({
      name: l.transportation?.disassembledName ?? l.transportation?.number ?? '?',
      bus: ![1, 2].includes(l.transportation?.product?.class),
      towards: l.transportation?.destination?.name?.replace(/ Station.*$/, '') ?? '',
      from: stationName(l.origin),
      fromId: l.origin.parent?.id ?? l.origin.id,
      fromPlatform: l.origin.properties?.platformName ?? '',
      depart: at(l.origin, 'departure'),
      to: stationName(l.destination),
      arrive: at(l.destination, 'arrival'),
      usuallyEarly: l.usuallyEarly,
      // The stations in between. Ones without a time are left out: the train runs straight through.
      stops: (l.stopSequence ?? []).slice(1, -1).map(p => ({
        name: stationName({ name: p.disassembledName ?? p.name }),
        time: Date.parse(p.departureTimeEstimated ?? p.arrivalTimeEstimated ?? p.departureTimePlanned ?? p.arrivalTimePlanned) || null,
      })).filter(p => p.time),
    })),
  };
}

// Trips you can still catch, and that get you there in time if there's a deadline.
const usable = j => j && j.leave >= Date.now() - MIN && (!arriving() || j.done <= planTime());

// `from` searches forward from that time instead of following the plan, to find neighbouring trains.
const catchable = (j, from) => (from ? j && j.depart >= Date.now() - MIN : usable(j));

async function loadStation(station, from) {
  const toWork = direction === 'work';
  const byDeadline = arriving() && !from;
  const when = byDeadline ? planTime() - times.walk * MIN : (from ?? planTime()) + (toWork ? access(station) : times.walk) * MIN;
  const data = await api('trip', {
    depArrMacro: byDeadline ? 'arr' : 'dep',
    type_origin: 'any', name_origin: toWork ? station.id : office.id,
    type_destination: 'any', name_destination: toWork ? office.id : station.id,
    calcNumberOfTrips: '6', TfNSWTR: 'true', ...sydneyParams(when),
  });
  return (data.journeys ?? [])
    .map(j => parseJourney(j, station))
    .filter(j => catchable(j, from) && (byDeadline || j.depart >= when - MIN))
    .sort(compare);
}

const isCancelled = leg => leg.isCancelled || leg.realtimeStatus?.includes('CANCELLED');

// Single-train options between two stops: no metro, light rail or buses, and no changes.
async function directTrains(from, to, when, macro = 'dep') {
  const data = await api('trip', {
    depArrMacro: macro,
    type_origin: 'any', name_origin: from,
    type_destination: 'any', name_destination: to,
    calcNumberOfTrips: '10', TfNSWTR: 'true', excludedMeans: 'checkbox', exclMOT_2: '1', exclMOT_4: '1', exclMOT_5: '1', exclMOT_7: '1', exclMOT_9: '1', exclMOT_11: '1', ...sydneyParams(when),
  });
  const stationId = stop => stop.parent?.id ?? stop.id;
  return (data.journeys ?? [])
    .map(j => j.legs.filter(l => !isWalk(l)))
    .filter(legs => legs.length === 1 && !isCancelled(legs[0]) && stationId(legs[0].origin) === from && stationId(legs[0].destination) === to)
    .map(([leg]) => ({
      leg,
      depart: at(leg.origin, 'departure').getTime(),
      arrive: at(leg.destination, 'arrival').getTime(),
    }));
}

// Moves an on-time arrival forward by the head start you usually get. Late trains are left alone.
function arriveEarly(train, mins) {
  const planned = new Date(train.leg.destination.arrivalTimePlanned).getTime();
  if (!mins || train.arrive > planned) return train;
  const arrive = Math.min(train.arrive, planned - mins * MIN);
  const destination = { ...train.leg.destination, arrivalTimeEstimated: new Date(arrive).toISOString() };
  return { ...train, arrive, leg: { ...train.leg, destination, usuallyEarly: mins } };
}

// The trip planner won't suggest tight cross-platform changes, so join the trains up here.
async function loadRoute(route, from) {
  const station = stations.find(s => s.id === route.station);
  const toWork = direction === 'work';
  const stops = toWork ? [station.id, ...route.via, office.id] : [...route.via, station.id];
  const walk = routeWalk(route);
  const gap = route.minChangeMins * MIN;
  const early = i => route.earlyMins?.[stops[i]];
  let chains;

  if (arriving() && !from) {
    // Work backwards from the deadline, taking the latest train that still connects.
    const deadline = planTime() - walk * MIN;
    const last = stops.length - 2;
    chains = (await directTrains(stops[last], stops[last + 1], deadline, 'arr'))
      .filter(t => t.arrive <= deadline)
      .sort((a, b) => b.arrive - a.arrive)
      .slice(0, 4)
      .map(t => [t]);
    for (let i = last - 1; i >= 0 && chains.length; i--) {
      const latest = Math.max(...chains.map(c => c[0].depart - gap)) + (early(i + 1) ?? 0) * MIN;
      const options = (await directTrains(stops[i], stops[i + 1], latest, 'arr')).map(t => arriveEarly(t, early(i + 1)));
      chains = chains.flatMap(chain => {
        const previous = options.filter(o => o.arrive <= chain[0].depart - gap).sort((a, b) => b.depart - a.depart)[0];
        return previous ? [[previous, ...chain]] : [];
      });
    }
  } else {
    const earliest = (from ?? planTime()) + (toWork ? access(station) : walk) * MIN;
    chains = (await directTrains(stops[0], stops[1], earliest))
      .filter(t => t.depart >= earliest - MIN)
      .slice(0, from ? 6 : 4)
      .map(t => [arriveEarly(t, early(1))]);
    for (let i = 1; i < stops.length - 1 && chains.length; i++) {
      const ready = chain => chain[chain.length - 1].arrive + gap;
      const options = await directTrains(stops[i], stops[i + 1], Math.min(...chains.map(ready)));
      chains = chains.flatMap(chain => {
        const next = options.filter(o => o.depart >= ready(chain)).sort((a, b) => a.arrive - b.arrive)[0];
        return next ? [[...chain, arriveEarly(next, early(i + 1))]] : [];
      });
    }
  }

  return chains
    .map(chain => parseJourney({ legs: chain.map(t => t.leg) }, station, walk))
    .filter(j => catchable(j, from))
    .sort(compare);
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const trainId = leg => leg.transportation?.properties?.RealtimeTripId ?? leg.properties?.RealtimeTripId ?? leg.transportation?.id;

// Starts at most four requests a second, to stay under the rate limit.
let nextSlot = 0;
async function paced(...args) {
  const wait = Math.max(0, nextSlot - Date.now());
  nextSlot = Date.now() + wait + 250;
  await sleep(wait);
  return directTrains(...args).catch(() => []);
}

// Tries one change at each hub, from Wynyard and from Town Hall.
async function findFaster(onProgress) {
  const targets = stations.filter(s => car === 'any' || s.id === car);
  const origins = [{ id: office.id, walk: times.walk }, { id: townHall.id, walk: times.townHall }];
  const found = [];
  let done = 0;

  await Promise.all(hubs.map(async hub => {
    const firsts = (await Promise.all(origins.map(async origin => {
      const when = planTime() + origin.walk * MIN;
      const trains = await paced(origin.id, hub.id, when);
      return trains.filter(t => t.depart >= when - MIN).slice(0, 3).map(train => ({ train, origin }));
    }))).flat();

    if (firsts.length) {
      const ready = f => f.train.arrive + 2 * MIN;
      await Promise.all(targets.map(async station => {
        const seconds = await paced(hub.id, station.id, Math.min(...firsts.map(ready)));
        for (const f of firsts) {
          const next = seconds
            .filter(o => o.depart >= ready(f) && trainId(o.leg) !== trainId(f.train.leg))
            .sort((a, b) => a.arrive - b.arrive)[0];
          if (next) found.push(parseJourney({ legs: [f.train.leg, next.leg] }, station, f.origin.walk));
        }
      }));
    }
    onProgress(Math.round((++done / hubs.length) * 100));
  }));
  return found.sort(compare);
}

const TIGHT_MINS = 3;
const backupCache = new Map();

// If you miss a tight change, when would you get there instead?
async function backupArrival(fromId, missed, station) {
  const toWork = direction === 'work';
  const to = toWork ? office.id : station.id;
  const key = `${fromId}:${to}:${missed.getTime()}`;
  const cached = backupCache.get(key);
  if (cached && Date.now() - cached.at < MIN) return cached.value;

  const data = await api('trip', {
    depArrMacro: 'dep',
    type_origin: 'any', name_origin: fromId,
    type_destination: 'any', name_destination: to,
    calcNumberOfTrips: '5', TfNSWTR: 'true', ...sydneyParams(missed.getTime() + MIN),
  });
  const value = (data.journeys ?? [])
    .map(j => parseJourney(j, station))
    .filter(j => j && !j.cancelled && j.depart > missed)
    .sort((a, b) => a.done - b.done)[0] ?? null;
  backupCache.set(key, { at: Date.now(), value });
  return value;
}

// Checked one request at a time to stay under the rate limit.
async function addBackups(trips) {
  for (const j of trips) {
    if (!j || j.cancelled) continue;
    for (let i = 1; i < j.lines.length; i++) {
      const prev = j.lines[i - 1];
      const next = j.lines[i];
      if (mins(next.depart - prev.arrive) > TIGHT_MINS) continue;
      try { prev.backup = await backupArrival(next.fromId, next.depart, j.station); } catch {}
    }
  }
}

// The alert feed keeps old notices open forever, so check the actual trip and validity times.
function readAlerts(list) {
  const now = Date.now();
  const lines = {};
  const line = code => (lines[code] ??= { cancelled: new Set(), late: new Set(), other: new Set(), notices: new Map() });

  for (const info of list) {
    const affected = info.affected?.lines ?? [];
    if (info.type === 'tripMessage') {
      for (const l of affected) {
        const code = lineCode(l.number);
        if (!code) continue;
        for (const trip of l.trips ?? []) {
          const start = new Date(trip.departureTimePlannedJourneyOrigin).getTime();
          if (!(start > now - 90 * MIN && start < now + 120 * MIN)) continue;
          const id = trip.realtimeTripId ?? `${trip.tripCode}-${start}`;
          const kind = info.subtitle === 'Cancelled' ? 'cancelled' : info.subtitle === 'Running late' ? 'late' : 'other';
          line(code)[kind].add(id);
        }
      }
    } else if (info.type === 'lineInfo' && info.priority !== 'veryLow') {
      const active = (info.timestamps?.validity ?? []).some(v => new Date(v.from) <= now && new Date(v.to) >= now);
      if (!active) continue;
      for (const l of affected) {
        const code = lineCode(l.number);
        if (code) line(code).notices.set(info.id, { text: info.subtitle, url: info.url, trackwork: info.properties?.announcementType === 'trackwork' });
      }
    }
  }
  return lines;
}

const DAY = 24 * 60 * MIN;

// Bus replacements and closures in the next two weeks, soonest first.
function readWorks(list) {
  const now = Date.now();
  return list.flatMap(info => {
    if (info.type !== 'lineInfo' || !/bus(es)? replace|do not run/i.test(info.subtitle ?? '')) return [];
    const lines = [...new Set((info.affected?.lines ?? []).map(l => lineCode(l.number)).filter(Boolean))];
    return (info.timestamps?.validity ?? [])
      .map(v => ({ from: new Date(v.from), to: new Date(v.to), lines, text: info.subtitle, url: info.url }))
      .filter(w => w.to >= now && w.from <= now + 14 * DAY);
  }).sort((a, b) => a.from - b.from);
}

const dayKey = t => sydneyParams(t).itdDate;
const date = t => new Intl.DateTimeFormat('en-AU', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }).format(t);

// "Today", "Tomorrow", "Saturday", then the date once it is a week or more away.
function dayName(t) {
  if (t <= Date.now()) return 'now';
  if (dayKey(t) === dayKey(Date.now())) return 'today';
  if (dayKey(t) === dayKey(Date.now() + DAY)) return 'tomorrow';
  return t - Date.now() < 6 * DAY ? new Intl.DateTimeFormat('en-AU', { timeZone: TZ, weekday: 'long' }).format(t) : date(t);
}

// Night works finish in the early hours, which still counts as the day before.
function period(w) {
  const last = new Date(w.to - 3 * 60 * MIN);
  const startsLate = Number(sydneyParams(w.from).itdTime.slice(0, 2)) >= 4;
  const start = `${date(w.from)}${startsLate ? ` from ${clock(w.from)}` : ''}`;
  return dayKey(last) > dayKey(w.from) ? `${start} to ${date(last)}` : start;
}

function lineStatus(data) {
  if (!data) return { level: 'good', label: 'No problems reported' };
  const cancelled = data.cancelled.size;
  const late = data.late.size;
  const notices = [...data.notices.values()];
  const buses = notices.some(n => /buses replace|do not run/i.test(n.text));
  const counts = [cancelled && `${cancelled} cancelled`, late && `${late} running late`].filter(Boolean).join(', ');

  // Thresholds are a judgement call; tune them if the colours feel wrong.
  if (cancelled >= 3 || late + cancelled >= 8) return { level: 'bad', label: `Major disruption: ${counts}` };
  if (buses) return { level: 'warn', label: ['Trackwork or closures on part of the line', counts].filter(Boolean).join(', ') };
  if (cancelled || late >= 3) return { level: 'warn', label: `Some disruption: ${counts}` };
  if (notices.length) return { level: 'warn', label: 'Service notices' };
  return { level: 'good', label: counts ? `Mostly fine: ${counts}` : 'No problems reported' };
}

// Line colours from the Transport for NSW colour chart.
const LINE_COLOURS = {
  T1: '#F99D1C', T2: '#0098CD', T3: '#F37021', T4: '#005AA3', T5: '#C4258F',
  T6: '#7C3E21', T7: '#6F818E', T8: '#00954C', T9: '#D11F2F', M1: '#168388',
};

function coloured(node, name, bus) {
  node.style.setProperty('--line-colour', bus ? '#00B5EF' : LINE_COLOURS[lineCode(name)] ?? '#6F818E');
  return node;
}

// T1's orange is too light for white text.
const badge = l => coloured(
  el('span', { className: `badge${l.bus || lineCode(l.name) === 'T1' ? ' dark-text' : ''}` }, l.bus ? `Bus ${l.name}` : l.name),
  l.name, l.bus);

// A trip as a coloured line: board, ride, change, ride, get off.
function steps(j) {
  const now = Date.now();
  const stop = (time, name, detail, kind = '') => el('li', { className: `stop ${kind}${time < now ? ' passed' : ''}` },
    el('span', { className: 'time' }, clock(time)),
    el('span', { className: 'dot' }),
    el('div', {}, el('strong', {}, name), detail ? el('div', { className: 'muted' }, detail) : null));

  const walking = text => el('li', { className: 'change' },
    el('span', {}), el('span', { className: 'walk' }), el('div', { className: 'muted' }, text));
  const endWalk = mins(j.arrive - j.lines[j.lines.length - 1].arrive);
  const startWalk = mins(j.lines[0].depart - j.depart);

  const items = j.lines.flatMap((l, i) => {
    const next = j.lines[i + 1];
    const ride = coloured(el('li', { className: 'ride' },
      el('span', {}),
      el('span', { className: 'bar' }),
      el('div', {}, badge(l), el('span', { className: 'muted' }, l.towards ? `towards ${l.towards}` : ''))), l.name, l.bus);
    // Where the train is, going by the times. Trips saved earlier may still hold stations without one.
    const stations = (l.stops ?? []).filter(p => p.time);
    const passed = stations.map(p => p.time < now);
    const riding = l.depart <= now && now < l.arrive;
    const upcoming = riding ? passed.indexOf(false) : -1;
    const nextStop = 'Next stop';
    const between = stations.map((p, n) => {
      const row = coloured(stop(p.time, p.name, n === upcoming ? nextStop : null, 'via'), l.name, l.bus);
      row.classList.toggle('next', n === upcoming);
      return row;
    });
    const last = coloured(stop(l.arrive, l.to, riding && upcoming < 0 ? nextStop : next ? null : 'Get off'), l.name, l.bus);
    last.classList.toggle('next', riding && upcoming < 0);
    const out = [
      coloured(stop(l.depart, l.from, l.fromPlatform, 'board'), l.name, l.bus),
      ride,
      ...between,
      last,
    ];
    if (next) {
      const wait = mins(next.depart - l.arrive);
      out.push(el('li', { className: 'change' },
        el('span', {}),
        el('span', { className: 'walk' }),
        el('div', { className: wait <= TIGHT_MINS ? 'warn-text' : 'muted' },
          `${l.to === next.from ? 'Change' : `Walk to ${next.from}`} · ${wait} min`,
          l.backup ? el('div', { className: 'muted' }, `Miss it: ${direction === 'work' ? 'at work' : 'home'} ${clock(l.backup.done)}, next ${l.backup.lines[0].name} ${clock(l.backup.depart)}`) : null,
          l.usuallyEarly ? el('div', { className: 'muted' }, `Assumes your usual ${l.usuallyEarly} min early arrival`) : null)));
    }
    return out;
  });
  if (startWalk >= 2) items.unshift(stop(j.depart, j.startName), walking(`Walk ${startWalk} min`));
  if (endWalk >= 2) items.push(walking(`Walk ${endWalk} min`), stop(j.arrive, j.endName));
  return el('ol', { className: 'steps' }, items);
}

// The one train to show per option: the soonest arrival that isn't cancelled.
const pick = trips => trips.find(t => !t.cancelled) ?? trips[0];

// Remembers what you opened or closed, so the minute-by-minute refresh doesn't undo it.
const openState = new Map();
function collapsible(key, openByDefault, className, summary, ...body) {
  const node = el('details', { className, open: openState.get(key) ?? openByDefault });
  node.append(el('summary', { onclick: () => openState.set(key, !node.open) }, summary), ...body.flat().filter(Boolean));
  return node;
}

const status = j => el('span', { className: `pill ${j.cancelled ? 'bad' : j.delay >= 3 ? 'warn' : j.live ? 'good' : ''}` },
  j.cancelled ? 'Cancelled' : j.delay >= 1 ? `${j.delay} min late` : j.live ? 'On time' : 'Timetable');

const lineStrip = j => el('div', { className: 'strip' },
  j.lines.flatMap((l, i) => [i ? el('span', { className: 'muted' }, '›') : null, badge(l)]));

// Warnings and fallbacks for the trip shown, used by the top card and the alternatives.
function notes(r, j) {
  const toWork = direction === 'work';
  const later = arriving() ? [] : r.trips.filter(t => !t.cancelled && t.leave > j.leave && t.done > j.done).sort((a, b) => a.leave - b.leave).slice(0, 2);
  const skipped = r.trips.indexOf(j);
  return [
    later.length ? el('div', { className: 'muted' }, `Later: ${later.map(t => `leave ${clock(t.leave)}, ${toWork ? 'there' : 'home'} ${clock(t.done)}`).join(' · ')}`) : null,
    skipped ? el('div', { className: 'bad-text' }, `${skipped} faster option${skipped > 1 ? 's' : ''} cancelled`) : null,
  ];
}

// Each tight change opens to show the trip you'd take if you missed it.
function missed(r, j) {
  const where = direction === 'work' ? 'at work' : 'home';
  return j.lines.slice(0, -1).map((l, i) => {
    const b = l.backup;
    if (!b) return null;
    const extra = mins(b.done - j.done);
    return collapsible(`miss:${direction}:${r.name}:${j.id}:${i}`, false, 'miss',
      `Tight at ${l.to}. Miss it and you're ${where} ${clock(b.done)}`,
      el('div', { className: 'alternative' },
        el('strong', {}, extra > 0 ? `${extra} min later` : 'No later than planned'),
        lineStrip(b),
        steps(b)));
  });
}

const changesText = j => (j.lines.length > 1 ? `change at ${j.lines.slice(1).map(l => l.from).join(', ')}` : 'direct');

function optionCard(r, best) {
  const j = pick(r.trips);
  if (!j) {
    return el('div', { className: 'card' },
      el('h3', {}, r.name),
      el('p', { className: r.error ? 'bad-text' : 'muted' }, r.error ?? 'No trains found.'));
  }
  const toWork = direction === 'work';
  const behind = best ? mins(arriving() ? best.leave - j.leave : j.done - best.done) : 0;
  const slower = best ? mins(j.done - best.done) : 0;
  const rank = !behind ? (arriving() && slower > 0 ? `Arrives ${slower} min later` : 'Same time') : arriving() ? `Leave ${behind} min earlier` : `+${behind} min`;

  return el('div', { className: 'card option' }, collapsible(`${direction}:${r.name}`, false, 'trip',
    el('div', {},
      el('div', { className: 'row' },
        el('h3', {}, r.name),
        el('span', { className: 'delta muted' }, rank)),
      el('div', { className: 'row' },
        el('span', { className: 'times' }, `Train ${clock(j.lines[0].depart)}`),
        status(j)),
      el('div', { className: 'muted' }, `${toWork ? 'At work' : 'Home'} ${clock(j.done)}`),
      lineStrip(j),
      el('div', { className: 'muted' },
        `Leave ${toWork ? 'home' : 'work'} ${clock(j.leave)} · ${changesText(j)}`),
      ...notes(r, j)),
    steps(j)), missed(r, j));
}

// Trips you've been shown are saved on this phone, so one you've set off on can still be swiped back to.
function revive(t) {
  for (const k of ['depart', 'arrive', 'leave', 'done']) t[k] = new Date(t[k]);
  for (const l of t.lines) {
    l.depart = new Date(l.depart);
    l.arrive = new Date(l.arrive);
    if (l.backup) revive(l.backup);
  }
  return t;
}
const history = store.get('history', {});
Object.values(history).forEach(revive);
const tripKey = (name, t) => `${direction}|${name}|${t.lines[0].depart.getTime()}`;

// Kept until half an hour after you would have arrived.
function remember(name, trips) {
  for (const t of trips) if (t && !t.cancelled) history[tripKey(name, t)] = { ...t, route: name };
  for (const [key, t] of Object.entries(history)) if (Date.now() > t.done.getTime() + 30 * MIN) delete history[key];
  store.set('history', history);
}

// Every route's saved trips that you'd already have left for.
const gone = () => Object.entries(history)
  .filter(([key, t]) => key.startsWith(`${direction}|`) && t.leave < Date.now() && Date.now() < t.done.getTime() + 30 * MIN)
  .map(([, t]) => t);

let results = [];
let alerts = null;
let works = [];

let countdownTo = null;
let topRoute = null;

function tick() {
  const node = $('countdown');
  if (!node || !countdownTo) return;
  const left = mins(countdownTo - Date.now());
  // No countdown when you're planning well ahead.
  node.hidden = left > 90;
  node.textContent = left > 0 ? `Leave in ${left} min` : left === 0 ? 'Leave now' : `You needed to leave ${-left} min ago`;
}

function render() {
  const toWork = direction === 'work';
  $('route').textContent = toWork ? `Home → ${office.name}` : `${office.name} → Home`;

  $('car').hidden = toWork;
  $('carChips').replaceChildren(...[{ id: 'any', name: 'Either' }, ...stations].map(s => {
    const b = el('button', { type: 'button', onclick: () => { car = s.id; store.set('car', car); render(); } }, s.name);
    b.setAttribute('aria-pressed', String(car === s.id));
    return b;
  }));

  // Best first; options with no usable train go last.
  const running = r => { const j = pick(r.trips); return j && !j.cancelled ? j : null; };
  const shown = results
    .filter(r => toWork || car === 'any' || r.station.id === car)
    .sort((a, b) => {
      const [x, y] = [running(a), running(b)];
      return x && y ? compare(x, y) : Number(!x) - Number(!y);
    });
  const winner = shown.length && running(shown[0]) ? shown[0] : null;
  const best = winner && pick(winner.trips);

  topRoute = winner;
  for (const r of results) remember(r.name, [pick(r.trips)]);
  const failed = shown.filter(r => r.error).map(r => r.name);
  $('verdict').replaceChildren(...(best ? [] : [el('div', { className: 'card' }, !results.length ? 'Loading trains…' : arriving() ? `Nothing gets you there by ${clock(planTime())} now. Switch to "Leave now".` : 'No trains found.')]));
  carousel(winner, best, failed);

  countdownTo = best?.leave ?? null;
  tick();

  $('options').replaceChildren(...shown.filter(r => r !== winner).map(r => optionCard(r, best)));
  renderScout(best);
  renderHealth();
}

// One train per route and departure time, earliest first, including ones that have left.
function departures(r, best) {
  const byTime = new Map();
  const add = (name, t) => { const key = tripKey(name, t); if (!byTime.has(key)) byTime.set(key, t); };
  if (best) for (const t of [best, ...r.trips, ...(r.nearby ?? [])]) add(r.name, t);
  for (const t of gone()) add(t.route, t);
  return [...byTime.values()].sort((a, b) => a.lines[0].depart - b.lines[0].depart);
}

function heroCard(r, j, label, recommended, failed) {
  return el('div', { className: 'hero' }, collapsible(`hero:${direction}:${r.name}:${j.id}`, false, 'trip', el('div', {},
      el('div', { className: 'row' },
        el('span', { className: 'label' }, label),
        status(j)),
      el('div', { className: 'name' }, r.name),
      recommended ? el('div', { className: 'countdown', id: 'countdown' }) : null,
      el('div', { className: 'label' }, `Train departs ${j.lines[0].from}${j.lines[0].fromPlatform ? `, ${j.lines[0].fromPlatform}` : ''}`),
      el('div', { className: 'train' }, clock(j.lines[0].depart)),
      el('div', { className: 'hero-times' },
        el('div', {}, el('div', { className: 'label' }, 'Leave by'), el('div', { className: 'big' }, clock(j.leave))),
        el('div', {}, el('div', { className: 'label' }, direction === 'work' ? 'At work' : 'Home'), el('div', { className: 'big' }, clock(j.done)))),
      lineStrip(j),
      el('div', { className: 'muted' }, changesText(j).replace(/^./, c => c.toUpperCase())),
      failed.length ? el('div', { className: 'label' }, `${failed.join(', ')} didn't load, so it isn't compared`) : null),
    steps(j)), missed(r, j));
}

// The train you swiped to, kept across the minute-by-minute refresh.
const swiped = new Map();

function carousel(r, best, failed) {
  // With no recommendation (no signal, say) the saved trips are still shown.
  const key = `${direction}:${r?.name}`;
  const trips = departures(r, best);
  if (!trips.length) return;
  const home = best ? trips.indexOf(best) : trips.length - 1;
  const saved = trips.findIndex(t => t.id === swiped.get(key));
  let index = saved < 0 ? home : saved;

  const label = (t, i) => (best && i === home ? (direction === 'work' ? 'Best way to work' : 'Best way home')
    : t.lines[0].depart < Date.now() ? 'Already left' : i < home ? 'Earlier train' : 'Later train');
  const track = el('div', { className: 'track' }, trips.map((t, i) => heroCard(t.route ? { name: t.route } : r, t, label(t, i), Boolean(best) && i === home, failed)));
  if (best) remember(r.name, trips.filter(t => !t.route));
  const step = () => track.clientWidth + 10;
  const prev = el('button', { type: 'button', onclick: () => track.scrollTo({ left: (index - 1) * step(), behavior: 'smooth' }) }, '‹ Earlier');
  const next = el('button', { type: 'button', onclick: () => track.scrollTo({ left: (index + 1) * step(), behavior: 'smooth' }) }, 'Later ›');
  const count = el('span', { className: 'muted' });

  // Matches the height to the card in view, so an open card doesn't leave a gap beside it.
  const show = () => {
    prev.disabled = index <= 0;
    next.disabled = index >= trips.length - 1;
    count.textContent = `${index + 1} of ${trips.length}`;
    track.style.height = `${track.children[index].offsetHeight}px`;
  };
  track.onscroll = () => {
    if (!track.isConnected) return;
    const at = Math.max(0, Math.min(trips.length - 1, Math.round(track.scrollLeft / step())));
    if (at === index) return;
    index = at;
    if (index === home) swiped.delete(key); else swiped.set(key, trips[index].id);
    show();
  };
  // Cards change height after they're drawn: opening steps, the countdown appearing, text wrapping.
  const sizes = new ResizeObserver(() => track.isConnected && show());
  for (const card of track.children) sizes.observe(card);

  $('verdict').append(track, el('div', { className: 'pager' }, prev, count, next));
  track.scrollLeft = index * step();
  show();
}

let scout = { status: 'idle', trips: [] };

function renderScout(best) {
  const box = $('scout');
  box.hidden = direction !== 'home';
  if (box.hidden) return;

  const button = el('button', {
    type: 'button', className: 'wide', disabled: scout.status === 'busy',
    onclick: async () => {
      const search = scout = { status: 'busy', trips: [], percent: 0 };
      render();
      const trips = await findFaster(percent => { search.percent = percent; if (scout === search) render(); });
      if (scout !== search) return; // the plan changed while searching
      Object.assign(search, { status: 'done', trips });
      render();
    },
  }, scout.status === 'busy' ? `Searching… ${scout.percent}%` : 'Search for faster ways home');

  // Only worth showing if it beats the best option above, one per hub and station.
  const seen = new Set();
  const faster = scout.trips.filter(t => (!best || t.done < best.done) && !seen.has(`${t.lines[1].from}:${t.station.id}`) && seen.add(`${t.lines[1].from}:${t.station.id}`)).slice(0, 3);

  box.replaceChildren(button,
    ...(scout.status === 'done' && !faster.length ? [el('p', { className: 'muted' }, 'Nothing found that beats the options above.')] : []),
    ...faster.map(t => collapsible(`scout:${t.lines[1].from}:${t.station.id}`, false, 'card option',
      el('div', {},
        el('div', { className: 'row' },
          el('h3', {}, `${t.station.name} via ${t.lines[1].from}`),
          el('span', { className: 'delta good-text' }, best ? `${mins(best.done - t.done)} min sooner` : '')),
        el('div', { className: 'times' }, `Train ${clock(t.lines[0].depart)}`),
        el('div', { className: 'muted' }, `Home ${clock(t.done)}`),
        lineStrip(t),
        el('div', { className: 'muted' }, `Leave work ${clock(t.leave)} from ${t.lines[0].from} · ${mins(t.lines[1].depart - t.lines[0].arrive)} min change`)),
      steps(t))));
}

function renderHealth() {
  const title = el('h2', { className: 'title' }, 'Network health right now');
  // The top warning sticks to your home lines, so works far down other lines don't cry wolf.
  const home = stations.map(s => s.mainLine);
  const soon = works.filter(w => w.from <= Date.now() + 7 * DAY && w.lines.some(l => home.includes(l)));
  $('works').hidden = !soon.length;
  if (soon.length) {
    const hit = soon[0].lines.filter(l => home.includes(l)).join(', ');
    $('works').textContent = `⚠ ${hit}: ${/bus/i.test(soon[0].text) ? 'buses replace trains' : 'trains not running'} ${dayName(soon[0].from)}${soon.length > 1 ? ` · ${soon.length - 1} more` : ''}`;
  }

  const short = $('netline');
  if (!alerts) {
    short.className = 'netline';
    short.textContent = 'Network status unknown';
    $('health').replaceChildren(title, el('div', { className: 'card' }, 'Alerts unavailable. Disruption status is unknown.'));
    return;
  }
  // Your two home lines, plus any line used by the trips on screen.
  const mine = new Set(stations.map(s => s.mainLine));
  for (const r of results) for (const l of pick(r.trips)?.lines ?? []) if (lineCode(l.name)) mine.add(lineCode(l.name));

  const all = Object.values(alerts);
  const total = key => new Set(all.flatMap(d => [...d[key]])).size;
  const cancelled = total('cancelled');
  const late = total('late');
  const level = cancelled >= 15 || late + cancelled >= 50 ? 'bad' : cancelled >= 5 || late >= 15 ? 'warn' : 'good';

  const rows = [...mine].sort().map(code => {
    const data = alerts[code];
    const state = lineStatus(data);
    const notices = [...(data?.notices.values() ?? [])];
    const head = el('div', { className: 'line-row' }, badge({ name: code }), el('span', { className: `${state.level}-text` }, state.label));
    if (!notices.length) return head;
    return collapsible(`line:${code}`, false, 'line', head,
      el('ul', {}, notices.map(n => el('li', {}, n.url?.startsWith('https://') ? el('a', { href: n.url, target: '_blank', rel: 'noopener' }, n.text) : n.text))));
  });

  const headline = { good: 'Network looks OK', warn: 'Network is struggling', bad: 'Network has gone to shit' }[level];
  const summary = () => [el('strong', {}, headline), el('div', {}, `${cancelled} cancelled, ${late} running late across Sydney trains`)];
  short.className = `netline banner ${level}`;
  short.replaceChildren(...summary());

  const upcoming = works.filter(w => w.lines.some(l => mine.has(l)));
  const planned = upcoming.length ? el('div', { className: 'card', id: 'planned' },
    el('h3', {}, 'Coming up on your lines'),
    upcoming.map(w => el('div', { className: 'work' },
      el('div', { className: 'strip' }, w.lines.filter(l => mine.has(l)).map(code => badge({ name: code })), el('strong', {}, period(w))),
      w.url?.startsWith('https://') ? el('a', { href: w.url, target: '_blank', rel: 'noopener' }, w.text) : el('div', {}, w.text)))) : '';

  $('health').replaceChildren(title, planned,
    el('div', { className: 'card' },
      el('div', { className: `banner ${level}` }, summary()),
      rows));
}

let alertsAt = 0;
let run = 0;
let updatedAt = null;

async function refresh() {
  const mine = ++run;
  $('updated').textContent = 'Updating…';

  const alertsJob = Date.now() - alertsAt < 3 * MIN ? null : api('add_info', { filterPublicationStatus: 'current', filterMOTType: '1' })
    .then(d => { alerts = readAlerts(d.infos?.current ?? []); works = readWorks(d.infos?.current ?? []); alertsAt = Date.now(); })
    .catch(() => { alerts = null; works = []; alertsAt = 0; });

  const load = (name, station, job) => job
    .then(trips => ({ name, station, trips }))
    .catch(e => ({ name, station, trips: [], error: e.message }));
  const next = await Promise.all([
    ...stations.map(s => load(s.name, s, loadStation(s))),
    ...routes.filter(r => (r.direction ?? 'work') === direction).map(r => load(r.name, stations.find(s => s.id === r.station), loadRoute(r))),
  ]);
  await alertsJob;
  if (mine !== run) return; // a newer refresh has started

  // Hold on to the neighbouring trains until they are reloaded, so the swipe position stays put.
  for (const r of next) r.nearby = results.find(old => old.name === r.name)?.nearby;
  results = next;
  const failed = next.every(r => r.error);
  if (!failed) updatedAt = new Date();
  $('error').hidden = !failed;
  $('error').textContent = failed ? `Couldn't load trains. ${next[0].error}` : '';
  const day = new Intl.DateTimeFormat('en-AU', { timeZone: TZ, weekday: 'short' }).format(planTime());
  const planning = plan.mode === 'now' ? '' : `${arriving() ? 'Arriving by' : 'Leaving'} ${day} ${clock(planTime())} · `;
  $('updated').textContent = planning + (updatedAt ? `Updated ${clock(updatedAt)}` : 'Not updated');
  render();
  await addBackups(next.map(r => pick(r.trips)));
  if (mine !== run) return;
  render();
  const top = topRoute;
  if (!top) return;
  const route = routes.find(r => r.name === top.name);
  const best = pick(top.trips);
  const from = Math.max(Date.now() - access(best.station) * MIN, best.leave - 20 * MIN);
  // One search reaches back before the recommended train, the other starts just after it.
  const found = await Promise.all([from, best.leave.getTime() + 2 * MIN]
    .map(t => (route ? loadRoute(route, t) : loadStation(best.station, t)).catch(() => [])));
  top.nearby = found.flat();
  if (mine !== run) return;
  render();
  await addBackups(departures(top, best));
  if (mine === run) render();
}

$('swap').onclick = () => { direction = direction === 'work' ? 'home' : 'work'; setPlan(usualPlan()); };
$('netline').onclick = () => $('health').scrollIntoView({ behavior: 'smooth' });
$('works').onclick = () => $('planned')?.scrollIntoView({ behavior: 'smooth' });
$('refresh').onclick = () => { alertsAt = 0; refresh(); };

function setPlan(next) {
  plan = next;
  $('mode').querySelector('[value=arrive]').hidden = direction !== 'work';
  $('mode').value = plan.mode;
  $('planAt').value = plan.time;
  $('planAt').hidden = plan.mode === 'now';
  results = [];
  scout = { status: 'idle', trips: [] };
  render();
  refresh();
}
$('mode').onchange = e => {
  const mode = e.target.value;
  const fallback = mode === 'arrive' ? window.CONFIG.arriveBy : direction === 'home' ? window.CONFIG.leaveWork : sydneyParams(Date.now()).itdTime.replace(/(..)(..)/, '$1:$2');
  setPlan({ mode, time: mode === 'now' ? '' : plan.time || fallback });
};
$('planAt').onchange = e => setPlan({ mode: plan.mode, time: e.target.value });

$('fields').replaceChildren(...[...stations.map(s => [s.id, `Drive to ${s.name} (min)`]), ['park', 'Park and get to platform (min)'], ['walk', 'Walk to Wynyard (min)'], ['townHall', 'Walk to Town Hall (min)']].map(([key, text]) =>
  el('label', {}, text, el('input', {
    type: 'number', min: 0, max: 90, inputMode: 'numeric', value: times[key],
    onchange: e => { times[key] = Math.max(0, Number(e.target.value) || 0); store.set('times', times); refresh(); },
  }))));

// Keep the screen current while it is being looked at.
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
setInterval(() => { if (!document.hidden) refresh(); }, MIN);
setInterval(tick, 5000);

setPlan(usualPlan());
