# commute-view

A Sydney train departure board for a daily commute, built as an installable PWA.
It follows design **A** (list-first, closest to TripView): the trains fill the screen, the best
one is marked, and tapping a train shows every stop, the changes, with passed stops faded. Swipe left or right there for the later or earlier train.

- **Departures**: trains from your stations to the office (and back), one row per train, with
  live delays, cancellations, change warnings and a "leave by" countdown.
- **Train detail**: all stops, change times, GET ON / CHANGE / GET OFF markers.
- **City station**: tap the route to head somewhere other than the office; it goes back after an hour away.
- **Homeward**: swap direction; pick which station the car is at.
- **Leave now / Leave at / Arrive by**, service alerts, and upcoming bus replacements.
- Light and dark follow the phone. Installs to the home screen and the app shell works offline
  (live data needs a connection).

Data: Transport for NSW Open Data trip planner and alerts.

## Run it

```
cd frontend
npm install
cp .env.example .env.local    # add your Transport for NSW API key
npm run dev                   # http://localhost:5173, also on your Wi-Fi for the phone
```

Open the "Network" URL on your phone, then Share > Add to Home Screen.

Your stations, drive times and city destinations are in `frontend/src/config.ts`.

Run these from `frontend/`:

| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server with the `/api` proxy |
| `npm run build` | Typecheck, then build to `dist/` (includes the service worker) |
| `npm test` | Unit tests |
| `npm run smoke` | Calls the live API and prints what the app would show |
| `npm run icons` | Regenerates the PNG icons in `public/` |

## Deploying

The site goes to GitHub Pages and the proxy to AWS Lambda (`template.yaml`, `backend/`). Both deploy
from GitHub Actions on push to `main`. The proxy holds the API key, so the public site doesn't.

One-time setup, in this order:

1. Deploy [aws-bootstrap](https://github.com/mitch-murph/aws-bootstrap), then add the role ARN it outputs
   as a repository variable `AWS_DEPLOY_ROLE_ARN`, and add a secret `TFNSW_API_KEY`.
2. Run the **Deploy backend** workflow. It prints the proxy URL.
3. Add a repository variable `VITE_API_BASE` with that URL.
4. Under Settings > Pages, set the source to **GitHub Actions**.
5. Run the **Deploy frontend** workflow.

The proxy URL is public. CORS stops other websites using it from a browser, but not scripts.

## Layout

- `frontend/` is the app. In `src/`, `transit.ts` and `alerts.ts` are the data layer (no React),
  `stops.ts` builds the stop list, `screens/` and `components/` are the UI.
- `backend/` is the Lambda that forwards calls to Transport for NSW.
- `template.yaml` is the CloudFormation stack for the Lambda.
