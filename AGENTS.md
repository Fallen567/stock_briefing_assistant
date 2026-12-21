# AGENTS.md

PSX (Pakistan Stock Exchange) portfolio briefing web app for two university courses (HCI and Computer Graphics). **The full plan is in `PLAN.md`. Read it before building and follow its phases in order.**

## Hard rules
- **Never output buy/sell/hold advice** anywhere (UI, briefing, voice answers). Facts and context only. Keep the "Information only, not investment advice" disclaimer visible.
- **Numbers are computed deterministically in Python.** Templates or an optional LLM may only rephrase computed facts, never produce numbers.
- What the app says comes only from the insight rules in PLAN.md §4b, with thresholds in `config/insights.yaml`. A unit test must check generated text against the banned-word list in §4b-E.
- **Real data only.** Mocks are allowed only as test fixtures (saved PSX HTML pages in `backend/tests/fixtures/`).
- PSX data comes from scraping the public Data Portal (`dps.psx.com.pk`) inside provider classes. Fetch only from the scheduler, be polite (≥2 s between requests, caching), and **do not try to bypass blocks** (the JSON `/timeseries` endpoints return 403; don't spoof headers to get around it). Use the fallbacks in PLAN.md §1 instead.
- **psxdata works by reusing PSX's anti-bot token (`X-Req-Id`), so do not add any new psxdata calls.** Use the plain `/screener`, `/company/{SYM}` and `/indices/KSE100` pages instead. Price history stays behind `HistoryProvider` until the student decides the source (PLAN §9).
- User requests read SQLite only and never hit external sites directly. To get fresh data for a new holding, the API asks the scheduler to run a one-off job.
- Gain/loss is never shown by color alone: always add a +/− sign and ▲/▼. Use a colorblind-safe diverging blue/orange scale.
- **Frontend must follow PLAN.md §5b (HCI design system).** Every UI choice should map to a principle in that table. The UI should look modern and sleek: Tailwind + shadcn/ui, Inter, 8px grid, light/dark, one accent color, labeled icons, skeleton loaders, ≥44px targets, Home limited to 4 data blocks (plus the greeting and the optional art banner). A landing page (`/welcome`) is shown on the first visit and from "About" only, never forced on returning users. Backgrounds sit behind opaque cards with a dimming layer; anything that loops can be paused and stops with reduced motion.
- Every chart has an ARIA summary and a "show as table" fallback, and is keyboard navigable.
- The developer is new to finance: write plain-language comments for finance concepts (e.g., what beta or a z-score means).
- Currency is PKR ("Rs"), timezone Asia/Karachi, benchmark KSE-100.
- Secrets go in `.env` (never committed). Keep `.env.example` updated.

## Quality bar (the instructor is sceptical, so the demo must be convincing)
- Follow PLAN §5c (motion), §5d (multimodal + options) and §5e (demo readiness).
- A phase is done only when it meets PLAN §8's "definition of done": Playwright screenshots (desktop + mobile, light + dark) of every changed screen, **opened and reviewed by you**, with problems fixed before you report.
- Stop at the end of each phase with a short "how to verify" list for the student.
