# commute-view

Sydney train departure board for one daily commute. An installable PWA, used mainly on a phone.
Live at https://mitch-murph.github.io/commute-view/

## Layout

- `frontend/`: Vite + React + TypeScript. Run npm commands from here.
  - `src/transit.ts`, `src/alerts.ts`: data layer, no React. `src/stops.ts`: stop list.
  - `src/config.ts`: stations, office, drive and walk times.
- `backend/index.mjs`: Lambda that forwards `trip` and `add_info` to Transport for NSW. Plain JS, no build.
- `template.yaml`: CloudFormation for the Lambda and its Function URL.

## Commands

- `npm run dev` (http://localhost:5173), `npm test`, `npm run build`, `npm run smoke` (live API check)
- Local dev needs `frontend/.env.local` with `VITE_TFNSW_API_KEY`. Never commit it: the repo is public.

## Deploy

Pushing to `main` deploys to production. `frontend/**` goes to GitHub Pages; `backend/**` and
`template.yaml` go to AWS (ap-southeast-2). Don't push without being asked.

IAM roles live in the separate `aws-bootstrap` repo (`../aws-bootstrap`), one file per role in
`stacks/`, deployed when a pull request is merged. This repo's deploy role can't manage IAM, so if
the Lambda needs more access, change it there.

## Preferences

- The phone layout is liked as it is. Don't change it unless asked. Desktop is a two-pane layout at
  900px and wider (the breakpoint is in both `App.tsx` and `styles.css`).
- Keep tooling light: no SAM or CDK.
- Explain things simply and briefly.

## Gotchas

- The browser can't call Transport for NSW directly: the API rejects any request with an `Origin`
  header. Local dev uses the Vite proxy; production uses the Lambda, and `VITE_API_BASE` (a GitHub
  repository variable) points the app at it. The backend must not forward `Origin`.
- The installed app caches itself with a service worker, so after a deploy it may need reopening to
  show changes.
- On Windows, after editing files with a script, Vite can serve a stale copy. `touch` the file.
