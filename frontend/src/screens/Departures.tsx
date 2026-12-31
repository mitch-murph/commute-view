import { Fragment, useMemo, useState } from 'react';
import { useListScroll, useNearView } from '../hooks';
import { period, summarise } from '../alerts';
import { LineBadge } from '../components/LineBadge';
import { PullToRefresh } from '../components/PullToRefresh';
import { TripRow } from '../components/TripRow';
import { config, destinations } from '../config';
import type { Commute } from '../data';
import { clock, DAY, MIN, relative, shortDate } from '../time';
import { pickBest, lineCode } from '../transit';

interface Props { c: Commute; now: number; selected?: string }

export function Departures({ c, now, selected }: Props) {
  const { trips, direction, mode } = c;
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [busesOpen, setBusesOpen] = useState(false);
  const toWork = direction === 'work';
  const top = useNearView(c.loadEarlier, c.loadingEarlier, 100);
  const bottom = useNearView(c.loadLater, c.loadingLater);
  const place = toWork ? ['Home', c.city.name] : [c.city.name, 'Home'];
  const [picking, setPicking] = useState(false);

  const best = useMemo(() => pickBest(trips, c.plan, now), [trips, c.plan.mode, c.plan.at, now]); // eslint-disable-line react-hooks/exhaustive-deps

  // Where the list opens: the next train, the first from the chosen time, or for a deadline the
  // best one with a few earlier trains showing above it.
  const start = (mode === 'leave' ? trips.find(t => t.leave >= c.plan.at - MIN) : mode === 'arrive' ? best : undefined)
    ?? trips.find(t => t.depart >= now);
  const list = useListScroll(trips, start?.id, mode === 'arrive' && best ? 3 : 0);

  // The lines worth warning about: your usual ones, plus any on the trips shown.
  const mine = useMemo(() => {
    const set = new Set(config.stations.map(s => s.mainLine));
    for (const t of trips.filter(t => t.depart >= now - MIN).slice(0, 8)) for (const l of t.legs) { const code = lineCode(l.name); if (code) set.add(code); }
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

      {upcoming.length > 0 && (
        <>
          <button className={bannerWork ? 'works-bar' : 'alert-bar'} onClick={() => setBusesOpen(o => !o)} aria-expanded={busesOpen}>
            <span>{bannerWork
              ? `${/bus/i.test(bannerWork.text) ? 'Buses replace' : 'No'} ${bannerWork.lines.filter(l => home.has(l)).join(', ')} trains ${period(bannerWork)}`
              : 'Upcoming bus replacements'}</span>
            <span>{busesOpen ? '⌃' : '›'}</span>
          </button>
          {busesOpen && (
            <div className="panel" role="region" aria-label="Upcoming bus replacements">
              {upcoming.map((w, i) => (
                <div key={i} className="bus-row">
                  <span>{w.lines.filter(l => mine.has(l)).map(l => <LineBadge key={l} name={l} />)}</span>
                  <div>
                    <b>{period(w)}</b>
                    <div className="muted">{w.url?.startsWith('https://') ? <a href={w.url} target="_blank" rel="noopener">{w.text}</a> : w.text}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {best && (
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

      <div className="scroll list" {...list}>
        <PullToRefresh onRefresh={c.refresh} />
        {c.error && <p className="error" role="alert">Couldn't update trains. {c.error}{trips.length ? ' Showing the last results.' : ''}</p>}

        {c.hasEarlier && trips.length > 0 && <p ref={top} className="muted pad">Loading earlier trains…</p>}
        {trips.map(t => <TripRow key={t.id} trip={t} now={now} best={t.id === best?.id} selected={t.id === selected} />)}
        {!trips.length && !c.loading && !c.error && <p className="muted pad">No trains found for this time.</p>}
        {c.loading && !trips.length && <p className="muted pad">Loading trains…</p>}
        {c.hasLater && trips.length > 0 && <p ref={bottom} className="muted pad">Loading more trains…</p>}
      </div>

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
        {picking && (
          <div className="seg" role="group" aria-label="City station">
            {destinations.map(d => (
              <button key={d.id} aria-pressed={d.id === c.city.id} onClick={() => { c.setCity(d.id); setPicking(false); }}>{d.name}</button>
            ))}
          </div>
        )}
        <div className="route">
          <button className="place" onClick={() => setPicking(p => !p)} aria-expanded={picking} aria-label={`${place[0]} to ${place[1]}. Change city station`}>
            {place.map((name, i) => (
              <Fragment key={name}>
                {i > 0 && ' → '}
                <span className={name === c.city.name && c.city !== destinations[0] ? 'elsewhere' : undefined}>{name}</span>
              </Fragment>
            ))}
            <span className="muted">{picking ? ' ▴' : ' ▾'}</span>
          </button>
          <button className="swap" onClick={c.swap} aria-label="Swap direction">⇅ Swap</button>
        </div>
      </div>
    </div>
  );
}
