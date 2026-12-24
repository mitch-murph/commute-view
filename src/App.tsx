import { useEffect } from 'react';
import { useCommute } from './data';
import { useNow, useRoute, useStored } from './hooks';
import { Departures } from './screens/Departures';
import { TrainDetail } from './screens/TrainDetail';
import { MIN } from './time';
import type { Trip } from './transit';

export default function App() {
  const c = useCommute();
  const now = useNow(15_000);
  const route = useRoute();
  const [boarded, setBoarded] = useStored<Trip | null>('boarded', null);

  // Keep the saved trip in step with live updates, and drop it once the journey is over.
  useEffect(() => {
    if (!boarded) return;
    if (boarded.arrive < Date.now() - 5 * MIN) { setBoarded(null); return; }
    const fresh = c.trips.find(t => t.id === boarded.id);
    if (fresh && JSON.stringify(fresh) !== JSON.stringify(boarded)) setBoarded(fresh);
  }, [c.trips, boarded, now, setBoarded]);

  if (route.name === 'train') {
    const i = c.trips.findIndex(t => t.id === route.id);
    const trip = c.trips[i] ?? (boarded?.id === route.id ? boarded : undefined);
    if (!trip) {
      return (
        <div className="screen">
          <header className="detail-head"><a className="back" href="#/" aria-label="Back to trains">‹</a></header>
          <p className="muted pad">{c.loading ? 'Loading train…' : 'That train is no longer in the list.'}</p>
        </div>
      );
    }
    return (
      <TrainDetail
        trip={trip} now={now}
        prev={i > 0 ? c.trips[i - 1] : undefined}
        next={i >= 0 ? c.trips[i + 1] : undefined}
        boarded={boarded?.id === trip.id}
        onBoard={() => setBoarded(boarded?.id === trip.id ? null : trip)}
      />
    );
  }
  return <Departures c={c} now={now} boarded={boarded} />;
}
