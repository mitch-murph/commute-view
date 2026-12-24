import { LineChain } from '../components/LineBadge';
import { StopList } from '../components/StopList';
import { buildItems } from '../stops';
import { clock } from '../time';
import type { Trip } from '../transit';

interface Props {
  trip: Trip;
  prev?: Trip;
  next?: Trip;
  now: number;
  boarded: boolean;
  onBoard: () => void;
}

export function TrainDetail({ trip, prev, next, now, boarded, onBoard }: Props) {
  const toWork = trip.direction === 'work';
  const go = (t?: Trip) => t && `#/train/${encodeURIComponent(t.id)}`;
  return (
    <div className="screen">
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

      <div className="detail-foot">
        <button className="primary" onClick={onBoard} aria-pressed={boarded}>{boarded ? 'Leave this train' : "I'm on this train"}</button>
        <div className="pager">
          {prev ? <a className="btn" href={go(prev)}>‹ Earlier train</a> : <span className="btn off">‹ Earlier train</span>}
          {next ? <a className="btn" href={go(next)}>Later train ›</a> : <span className="btn off">Later train ›</span>}
        </div>
      </div>
    </div>
  );
}
