# PSX Portfolio Briefing

A calm daily briefing for a Pakistan Stock Exchange portfolio. Information only, not investment advice.
Plan and design rationale: [PLAN.md](PLAN.md). Rules for contributors/AI: [CLAUDE.md](CLAUDE.md).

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
Price history is off by default (`HISTORY_SOURCE=off`); see PLAN.md sections 1 and 9 before enabling it.

**Terminal 2: frontend** (needs Node 20+)
```
cd frontend
npm install
npm run dev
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

## Layout
- `backend/app/data/`: PSX fetching, HTML parsing, price-history cleaning (no database)
- `backend/app/`: SQLite schema + storage + cache, scheduler jobs, `/health`, FastAPI app
- `backend/config/`: `insights.yaml` (thresholds), `market.yaml` (trading hours, intervals)
- `frontend/src/`: React + TypeScript + Tailwind; `components/ui` are shadcn-style primitives
