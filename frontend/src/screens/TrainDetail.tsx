import { LineChain } from '../components/LineBadge';
import { StopList } from '../components/StopList';
import { useSwipe } from '../hooks';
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
  const toWork = trip.direction === 'work';
  // Replaces the history entry, so Back still goes to the list after swiping through trains.
  const go = (t?: Trip) => t && location.replace(`#/train/${encodeURIComponent(t.id)}`);
  const swipe = useSwipe(() => go(next), () => go(prev));
  return (
    <div className="screen detail" {...swipe}>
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

    </div>
  );
}
