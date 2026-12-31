import { LineChain } from '../components/LineBadge';
import { StopList } from '../components/StopList';
import { useSwipePager } from '../hooks';
import { buildItems } from '../stops';
import { clock } from '../time';
import type { Trip } from '../transit';

interface Props {
  trip: Trip;
  prev?: Trip;
  next?: Trip;
  now: number;
}

export function TrainDetail({ trip, prev, next, now }: Props) {
  // Replaces the history entry, so Back still goes to the list after swiping through trains.
  const go = (t: Trip) => () => location.replace(`#/train/${encodeURIComponent(t.id)}`);
  const pager = useSwipePager(trip.id, next && go(next), prev && go(prev));

  // The trains either side sit just off screen, ready to be dragged in.
  return (
    <div className="screen detail" {...pager.handlers}>
      <div className="track" ref={pager.track}>
        {[prev, trip, next].map((t, i) => t && (
          <div key={t.id} className="pane" style={{ left: `${(i - 1) * 100}%` }} inert={i !== 1}>
            <Stops trip={t} now={now} />
          </div>
        ))}
      </div>
    </div>
  );
}

function Stops({ trip, now }: { trip: Trip; now: number }) {
  const toWork = trip.direction === 'work';
  return (
    <>
      <header className="detail-head">
        <a className="back" href="#/" aria-label="Back to trains">‹</a>
        <div className="head-text">
          <div className="head-title">{clock(trip.depart)} {trip.startName}</div>
          <div className="head-sub">
            Arrive {trip.endName} {clock(trip.arrive)}{toWork ? ` · leave by ${clock(trip.leave)}` : ''}
            {trip.cancelled && ' · cancelled'}
          </div>
        </div>
        <div className="head-chips"><LineChain names={trip.legs} /></div>
      </header>

      <div className="scroll">
        <StopList items={buildItems(trip, now)} />
      </div>
    </>
  );
}
