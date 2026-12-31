import { clock, mins, relative } from '../time';
import { changeWaits, TIGHT_MINS, type Trip } from '../transit';
import { LineChain } from './LineBadge';

function status(t: Trip, now: number): { text: string; cls: string } {
  if (t.cancelled) return { text: 'Cancelled', cls: 'bad' };
  if (t.depart < now) return { text: 'Departed', cls: 'sub' };
  if (t.delay >= 1) return { text: `${t.delay} min late`, cls: 'late' };
  return t.live ? { text: 'On time', cls: 'ok' } : { text: 'Scheduled', cls: 'sub' };
}

export function TripRow({ trip, now, best, selected = false }: { trip: Trip; now: number; best: boolean; selected?: boolean }) {
  const departed = trip.depart < now;
  const st = status(trip, now);
  const tight = Math.min(...changeWaits(trip), Infinity);
  const late = trip.delay >= 1 && !trip.cancelled;
  const place = trip.direction === 'work' ? trip.startName : `to ${trip.endName}`;

  return (
    <a
      className={`row${best ? ' best' : ''}${departed ? ' departed' : ''}${trip.cancelled ? ' cancelled' : ''}${selected ? ' selected' : ''}`}
      aria-current={selected || undefined}
      data-id={trip.id}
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
        <span className="duration">{mins(trip.arrive - trip.depart)} min</span>
        <div className={`arr-time${trip.cancelled ? ' strike' : ''}`}>{clock(trip.arrive)}</div>
      </div>
    </a>
  );
}
