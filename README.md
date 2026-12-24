# commute-view

A Sydney train departure board for a daily commute, built as an installable PWA.
It follows design **A** (list-first, closest to TripView): the trains fill the screen, the best
one is marked, and tapping a train shows every stop, the changes, and where the train is now.

- **Departures**: trains from your stations to the office (and back), one row per train, with
  live delays, cancellations, change warnings and a "leave by" countdown.
- **Train detail**: all stops, change times, GET ON / CHANGE / GET OFF markers, a NOW marker.
- **On board**: tap "I'm on this train" to pin it, with next stops and the upcoming change.
- **Homeward**: swap direction; pick which station the car is at.
- **Leave now / Leave at / Arrive by**, service alerts, and upcoming bus replacements.
- Light and dark follow the phone. Installs to the home screen and the app shell works offline
  (live data needs a connection).

Data: Transport for NSW Open Data trip planner and alerts.

## Run it

```
npm install
cp .env.example .env.local    # add your Transport for NSW API key
npm run dev                   # http://localhost:5173, also on your Wi-Fi for the phone
```

Open the "Network" URL on your phone, then Share > Add to Home Screen.

Your stations, drive times and office are in `src/config.ts`.

| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server with the `/api` proxy |
| `npm run build` | Typecheck, then build to `dist/` (includes the service worker) |
| `npm test` | Unit tests |
| `npm run smoke` | Calls the live API and prints what the app would show |
| `npm run icons` | Regenerates the PNG icons in `public/` |

## Deploying

`dist/` is a static site. `public/_redirects` forwards `/api/*` to Transport for NSW
(Cloudflare Pages and Netlify both understand it).

**The API key is bundled into the client**, so anyone who opens the deployed site can read it.
Use a key you are happy to rotate, or put the proxy in front with the key added server-side.

## Layout

- `src/` is the app. `transit.ts` and `alerts.ts` are the data layer (no React), `stops.ts` builds
  the stop list, `screens/` and `components/` are the UI.
- `poc/` is the first plain-JS prototype, kept for reference. It has things the app doesn't yet:
  hand-built multi-train routes through interchanges, "find faster ways home", and backup trains
  if you miss a change.
