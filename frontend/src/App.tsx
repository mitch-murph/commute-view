import { useCommute } from './data';
import { useMediaQuery, useNow, useRoute } from './hooks';
import { Departures } from './screens/Departures';
import { TrainDetail } from './screens/TrainDetail';
import { pickBest, type Trip } from './transit';

export default function App() {
  const c = useCommute();
  const now = useNow(15_000);
  const route = useRoute();
  const wide = useMediaQuery('(min-width: 900px)');
  const routeId = route.name === 'train' ? route.id : null;
  const find = (id: string) => c.trips.find(t => t.id === id);

  const detail = (trip: Trip) => {
    const i = c.trips.findIndex(t => t.id === trip.id);
    return (
      <TrainDetail
        key={trip.id} trip={trip} now={now}
        prev={i > 0 ? c.trips[i - 1] : undefined}
        next={i >= 0 ? c.trips[i + 1] : undefined}
      />
    );
  };

  // Desktop: the list and one train's stops side by side. With nothing picked,
  // show the best one.
  if (wide) {
    const trip = (routeId ? find(routeId) : undefined) ?? pickBest(c.trips, c.plan, now) ?? c.trips[0];
    return (
      <div className="desktop">
        <Departures c={c} now={now} selected={trip?.id} />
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
  return <Departures c={c} now={now} />;
}
