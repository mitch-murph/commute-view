import { clock, relative } from '../time';
import { changeWaits, TIGHT_MINS, type Trip } from '../transit';
import { LineChain } from './LineBadge';

function status(t: Trip, now: number, onboard: boolean): { text: string; cls: string } {
  if (t.cancelled) return { text: 'Cancelled', cls: 'bad' };
  if (onboard) return t.delay >= 1 ? { text: `${t.delay} min late`, cls: 'late' } : { text: 'On board', cls: 'ok' };
  if (t.depart < now) return { text: 'Departed', cls: 'sub' };
  if (t.delay >= 1) return { text: `${t.delay} min late`, cls: 'late' };
  return t.live ? { text: 'On time', cls: 'ok' } : { text: 'Scheduled', cls: 'sub' };
}

export function TripRow({ trip, now, best, onboard = false, selected = false }: { trip: Trip; now: number; best: boolean; onboard?: boolean; selected?: boolean }) {
  const departed = trip.depart < now && !onboard;
  const st = status(trip, now, onboard);
  const tight = Math.min(...changeWaits(trip), Infinity);
  const late = trip.delay >= 1 && !trip.cancelled;
  const place = trip.direction === 'work' ? trip.startName : `to ${trip.endName}`;

  return (
    <a
      className={`row${best ? ' best' : ''}${departed ? ' departed' : ''}${trip.cancelled ? ' cancelled' : ''}${selected ? ' selected' : ''}`}
      aria-current={selected || undefined}
      href={`#/train/${encodeURIComponent(trip.id)}`}
    >
      <div>
        <div className="big">
          <span className={trip.cancelled ? 'strike' : ''}>{clock(trip.depart)}</span>
          {late && <s className="was">{clock(trip.plannedDepart)}</s>}
        </div>
        <div className="rel">{trip.cancelled ? '—' : relative(trip.depart, now)}</div>
      </div>
      <div className="mid">
        <div className="chips">
          <LineChain names={trip.legs} />
          {best && <span className="best-tag">BEST</span>}
          {tight <= TIGHT_MINS && <span className="warn-text">⚠ {tight} min</span>}
        </div>
        <div className="sub-line">
          <span className={`status ${st.cls}`}>{st.text}</span>
          <span>{place}</span>
        </div>
      </div>
      <div className="arr">
        <div className={`arr-time${trip.cancelled ? ' strike' : ''}`}>{clock(trip.arrive)}</div>
        <div className="arr-label">arrive</div>
      </div>
    </a>
  );
}
