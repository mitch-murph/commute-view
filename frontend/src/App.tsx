import { useEffect } from 'react';
import { useCommute } from './data';
import { useMediaQuery, useNow, useRoute, useStored } from './hooks';
import { Departures } from './screens/Departures';
import { TrainDetail } from './screens/TrainDetail';
import { MIN } from './time';
import { pickBest, type Trip } from './transit';

export default function App() {
  const c = useCommute();
  const now = useNow(15_000);
  const route = useRoute();
  const wide = useMediaQuery('(min-width: 900px)');
  const [boarded, setBoarded] = useStored<Trip | null>('boarded', null);

  // Keep the saved trip in step with live updates, and drop it once the journey is over.
  useEffect(() => {
    if (!boarded) return;
    if (boarded.arrive < Date.now() - 5 * MIN) { setBoarded(null); return; }
    const fresh = c.trips.find(t => t.id === boarded.id);
    if (fresh && JSON.stringify(fresh) !== JSON.stringify(boarded)) setBoarded(fresh);
  }, [c.trips, boarded, now, setBoarded]);

  const routeId = route.name === 'train' ? route.id : null;
  const find = (id: string) => c.trips.find(t => t.id === id) ?? (boarded?.id === id ? boarded : undefined);

  const detail = (trip: Trip) => {
    const i = c.trips.findIndex(t => t.id === trip.id);
    return (
      <TrainDetail
        key={trip.id} trip={trip} now={now}
        prev={i > 0 ? c.trips[i - 1] : undefined}
        next={i >= 0 ? c.trips[i + 1] : undefined}
        boarded={boarded?.id === trip.id}
        onBoard={() => setBoarded(boarded?.id === trip.id ? null : trip)}
      />
    );
  };

  // Desktop: the list and one train's stops side by side. With nothing picked,
  // show your train if you're on one, otherwise the best one.
  if (wide) {
    const trip = (routeId ? find(routeId) : undefined) ?? boarded ?? pickBest(c.trips, c.plan, now) ?? c.trips[0];
    return (
      <div className="desktop">
        <Departures c={c} now={now} boarded={boarded} selected={trip?.id} />
        {trip ? detail(trip) : (
          <div className="screen">
            <p className="muted pad">{c.loading ? 'Loading trains…' : 'No train to show.'}</p>
          </div>
        )}
      </div>
    );
  }

  if (routeId !== null) {
    const trip = find(routeId);
    if (!trip) {
      return (
        <div className="screen">
          <header className="detail-head"><a className="back" href="#/" aria-label="Back to trains">‹</a></header>
          <p className="muted pad">{c.loading ? 'Loading train…' : 'That train is no longer in the list.'}</p>
        </div>
      );
    }
    return detail(trip);
  }
  return <Departures c={c} now={now} boarded={boarded} />;
}
