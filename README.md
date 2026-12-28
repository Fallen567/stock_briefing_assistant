# PSX Portfolio Briefing

A calm daily briefing for a Pakistan Stock Exchange portfolio. Information only, not investment advice.

## HCI and Computer Graphics

Home ranks daily changes in rupees by stock or sector. Switch between Beginner, Standard and Advanced in the impact panel. Expand a stock row to inspect its recent closing prices, the number of rising days and how often its moves were unusual. The level of detail depends on your selected mode and available history. Try Wind trails or Tidal flow in Settings > Appearance > Background, or choose Plain. Explore market in 3D opens the interactive WebGL terrain.

See [implementation notes and release checklist](docs/product-review.md). The app saves holdings in this browser. The server checks entries and calculates results in memory. Export CSV from Holdings to back up your data. Never expose the legacy local API to the public internet.

## Quick start for a portfolio

Open /welcome and choose Import portfolio CSV or Enter manually. The template uses symbol,shares,buy_price,buy_date with dates in YYYY-MM-DD. Only confirmed rows are saved. Reopen About this app to see the landing page again. A new port or domain starts a separate browser portfolio. Existing server portfolios are not migrated automatically.

## Distribution

- [Hosting without accounts](docs/hosting.md) requires PUBLIC_PORTFOLIOS=true, HTTPS and a dedicated database.
- [Windows desktop](desktop/README.md) includes a build script, a launcher and an isolated local database.
- [Phone installation and Android packaging](mobile/README.md) covers the installable web app and the Android build helper.
- [Continue from a second computer](HANDOFF.md) lists the repository branch, verification commands and outstanding release steps.

## Run it (two terminals)

**Terminal 1: backend** (needs Python 3.11+)
```
cd backend
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --port 8000
```
On start it loads every PSX listing and the KSE-100 table from the portal in the background (a few
seconds), plus company pages for the stocks you hold. Check progress at http://localhost:8000/health
and API docs at http://localhost:8000/docs.
Set `RUN_SCHEDULER=false` in `backend/.env` to run the API without fetching anything.
Price history comes from PSX's public daily market summary file (`HISTORY_SOURCE=psx_file`, the default): one ~23 KB download per trading day with every share's open, high, low, close and volume. The first start reads about a year of days in the background (about 120 days per run, a run every 30 minutes); after that only days the app missed. See PLAN.md section 9.

**Terminal 2: frontend** (needs Node 20+)
```
cd frontend
npm install
npm run dev   # first time: also copies the hand-tracking files and downloads the gesture model (8.4 MB, once)
```
Open http://localhost:5173 (the port is fixed; the backend only allows that origin).

## Tests
```
cd backend && python -m pytest -q
cd frontend && npm run build && npm run lint && npm test
cd frontend && npm run e2e
```
`npm run e2e` runs the browser tests and writes screenshots to `frontend/e2e/screenshots/`. It starts its
own servers (ports 8010 and 5183) on a throw-away database built from saved PSX pages, so it never
contacts PSX or touches your data. First time on a new computer: `npx playwright install chromium`.

### Accessibility and evaluation (Phase 9)
```
cd frontend
npm run e2e:a11y        # axe-core on every screen and state, keyboard-only, reflow, target-size and study-mode tests (starts its own servers)
npm run lighthouse      # Lighthouse on a production build (own ports 8020/5190 and database), 5 runs, medians; add -- --runs 3
```
`npm run lighthouse` never touches your data or PSX. Results are written to `frontend/lighthouse-report/` and
`frontend/e2e/a11y-report/` (not committed). Study mode (a usability-study tool) is opened from Settings; see `docs/accessibility.md`,
`docs/demo.md` and `docs/design-rationale.md`.

## Layout
- `backend/app/data/`: PSX fetching, HTML parsing, price-history cleaning (no database)
- `backend/app/`: SQLite schema + storage + cache, scheduler jobs, `/health`, FastAPI app
- `backend/config/`: `insights.yaml` (thresholds), `market.yaml` (trading hours, intervals)
- `frontend/src/`: React + TypeScript + Tailwind; `components/ui` are shadcn-style primitives
