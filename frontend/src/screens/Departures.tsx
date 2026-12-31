import { useMemo, useState } from 'react';
import { period, summarise } from '../alerts';
import { LineBadge, LineChain } from '../components/LineBadge';
import { StopList } from '../components/StopList';
import { TripRow } from '../components/TripRow';
import { config } from '../config';
import type { Commute } from '../data';
import { buildItems, nextTightChange } from '../stops';
import { clock, DAY, mins, MIN, relative, shortDate } from '../time';
import { pickBest, lineCode, type Trip } from '../transit';

interface Props { c: Commute; now: number; boarded: Trip | null; selected?: string }

export function Departures({ c, now, boarded, selected }: Props) {
  const { trips, direction, mode } = c;
  const [alertsOpen, setAlertsOpen] = useState(false);
  const toWork = direction === 'work';
  const place = toWork ? ['Home', config.office.name] : [config.office.name, 'Home'];

  const best = useMemo(() => pickBest(trips, c.plan, now), [trips, c.plan.mode, c.plan.at, now]); // eslint-disable-line react-hooks/exhaustive-deps
  const others = boarded ? trips.filter(t => t.id !== boarded.id) : trips;

  // The lines worth warning about: your usual ones, plus any on the trips shown.
  const mine = useMemo(() => {
    const set = new Set(config.stations.map(s => s.mainLine));
    for (const t of trips.filter(t => t.depart > now - 30 * MIN).slice(0, 8)) for (const l of t.legs) { const code = lineCode(l.name); if (code) set.add(code); }
    return set;
  }, [trips, now]);
  const summary = summarise(c.alerts, mine);
  const notices = c.alerts ? [...mine].flatMap(code => [...(c.alerts!.lines[code]?.notices.values() ?? [])].map(n => ({ code, ...n }))) : [];

  const home = new Set(config.stations.map(s => s.mainLine));
  const works = (c.alerts?.works ?? []).filter(w => w.from <= now + 7 * DAY && w.lines.some(l => home.has(l)));
  const bannerWork = works[0];
  const upcoming = (c.alerts?.works ?? []).filter(w => w.lines.some(l => mine.has(l)));

  const carStation = config.stations.find(s => s.id === c.car) ?? config.stations[0];
  const otherStation = config.stations.find(s => s.id !== carStation.id) ?? carStation;

  const tight = boarded ? nextTightChange(boarded, now) : null;

  return (
    <div className="screen">
      <button className="alert-bar" onClick={() => setAlertsOpen(o => !o)} aria-expanded={alertsOpen}>
        <span><b className={summary.level === 'good' ? 'ok' : summary.level === 'bad' ? 'bad' : 'late'}>{summary.level === 'good' ? '✓' : '▲'} {summary.label}</b></span>
        <span>{summary.counts ? <b className="late">{summary.counts} </b> : null}{alertsOpen ? '⌃' : '›'}</span>
      </button>
      {alertsOpen && (
        <div className="panel" role="region" aria-label="Service notices">
          {notices.length === 0 && <p className="muted">No notices for {[...mine].join(', ')}.</p>}
          {notices.map((n, i) => (
            <div key={i} className="notice">
              <LineBadge name={n.code} />
              <div>{n.url?.startsWith('https://') ? <a href={n.url} target="_blank" rel="noopener">{n.text}</a> : n.text}</div>
            </div>
          ))}
        </div>
      )}

      {bannerWork && (
        <a className="works-bar" href="#buses" onClick={e => { e.preventDefault(); document.getElementById('buses')?.scrollIntoView({ behavior: 'smooth' }); }}>
          <span>{/bus/i.test(bannerWork.text) ? 'Buses replace' : 'No'} {bannerWork.lines.filter(l => home.has(l)).join(', ')} trains {period(bannerWork)}</span>
          <span>Details ↓</span>
        </a>
      )}

      {best && !boarded && (
        <div className="best-bar">
          <span className="best-title">
            {toWork
              ? `Leave by ${clock(best.leave)} · ${relative(best.leave, now) === 'Now' ? 'now' : `in ${relative(best.leave, now)}`}`
              : `${clock(best.depart)} ${best.legs[0].name} from ${best.startName} · ${relative(best.depart, now)}`}
          </span>
          <span className="best-arrive">{toWork ? 'Arrive' : 'Home'} {clock(best.arrive)}</span>
        </div>
      )}

      {!toWork && (
        <div className="car-bar">
          <span>Car is at {carStation.name}</span>
          {otherStation.id !== carStation.id && <button onClick={() => c.setCar(otherStation.id)}>Show {otherStation.name}</button>}
        </div>
      )}

      <div className="scroll">
        {c.error && <p className="error" role="alert">Couldn't update trains. {c.error}{trips.length ? ' Showing the last results.' : ''}</p>}

        {boarded && (
          <>
            <h2 className="section">YOUR TRAIN · ON BOARD</h2>
            <TripRow trip={boarded} now={now} best={false} onboard selected={boarded.id === selected} />
            {tight && (
              <details className="tight-card" open>
                <summary>
                  <b>⚠ {tight.mins} min to change at {tight.station}</b>
                  <span>{tight.arriving.delay >= 1 ? `Your ${tight.arriving.name} is running ${tight.arriving.delay} min late` : `Then ${tight.next.name} at ${clock(tight.next.depart)}, ${tight.wait} min to change`}</span>
                </summary>
              </details>
            )}
            <h2 className="section">NEXT STOPS</h2>
            <StopList items={nextStops(boarded, now)} />
            <h2 className="section">OTHER TRAINS FROM {toWork ? 'HOME' : config.office.name.toUpperCase()}</h2>
          </>
        )}

        <button className="more" onClick={c.earlier}>↑ Earlier{boarded ? ' and missed' : ''} trains</button>
        {others.map(t => <TripRow key={t.id} trip={t} now={now} best={t.id === best?.id && !boarded} selected={t.id === selected} />)}
        {!trips.length && !c.loading && !c.error && <p className="muted pad">No trains found for this time.</p>}
        {c.loading && !trips.length && <p className="muted pad">Loading trains…</p>}
        <button className="more" onClick={c.later}>↓ Later trains</button>

        {upcoming.length > 0 && (
          <section id="buses" className="buses">
            <h2>Upcoming bus replacements</h2>
            {upcoming.map((w, i) => (
              <div key={i} className="bus-row">
                <span>{w.lines.filter(l => mine.has(l)).map(l => <LineBadge key={l} name={l} />)}</span>
                <div>
                  <b>{period(w)}</b>
                  <div className="muted">{w.url?.startsWith('https://') ? <a href={w.url} target="_blank" rel="noopener">{w.text}</a> : w.text}</div>
                </div>
              </div>
            ))}
          </section>
        )}
      </div>

      {boarded && (
        <a className="onboard-bar" href={`#/train/${encodeURIComponent(boarded.id)}`}>
          <span>
            <b>On the {clock(boarded.depart)}{boarded.legs.length > 1 ? ` · ${boarded.legs.find(l => l.arrive > now)?.to ?? boarded.endName} in ${mins((boarded.legs.find(l => l.arrive > now)?.arrive ?? boarded.arrive) - now)} min` : ` · ${boarded.endName} in ${Math.max(0, mins(boarded.arrive - now))} min`}</b>
            <br /><span className="small">{boarded.legs.length > 1 ? `Then ${boarded.legs[1].name} ${clock(boarded.legs[1].depart)} · ${boarded.endName} ${clock(boarded.arrive)}` : `${boarded.endName} ${clock(boarded.arrive)}`}</span>
          </span>
          <b>All stops ›</b>
        </a>
      )}

      <div className="controls">
        <div className="seg" role="group" aria-label="When">
          {([['now', 'Leave now'], ['leave', 'Leave at'], ['arrive', 'Arrive by']] as const).map(([m, label]) => (
            <button key={m} aria-pressed={mode === m} disabled={m === 'arrive' && !toWork} onClick={() => c.setMode(m)}>{label}</button>
          ))}
        </div>
        {mode !== 'now' && (
          <label className="when">
            <span>{mode === 'leave' ? 'Leave at' : 'Arrive by'} <span className="muted small">{shortDate(c.plan.at)}</span></span>
            <input type="time" value={c.clockTime} onChange={e => e.target.value && c.setClockTime(e.target.value)} />
          </label>
        )}
        <button className="route" onClick={c.swap} aria-label={`${place[0]} to ${place[1]}. Swap direction`}>
          <span>{place[0]} → {place[1]}</span><span className="swap">⇅ Swap</span>
        </button>
      </div>
    </div>
  );
}

/** From the last stop passed onward, so the list starts at where you are. */
function nextStops(trip: Trip, now: number) {
  const items = buildItems(trip, now);
  const firstUpcoming = items.findIndex(i => i.kind === 'stop' && !i.passed);
  return items.slice(Math.max(0, firstUpcoming - 1));
}

export { LineChain };
