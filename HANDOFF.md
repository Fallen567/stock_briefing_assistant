# Continuing PSX Briefing

Use the proposal-features branch. On a new machine, start with the [README](README.md) and [PLAN](PLAN.md). The working database, browser data, .env, desktop ZIPs and Android signing keys are intentionally outside Git. A fresh clone has no personal holdings.

## Current state

- Phases 15 to 17 added opt-in learning, launch artwork and advanced statistics.
- Phase 18 added optional browser-scoped portfolios. The default remains local. Hosted access lasts 90 days from first entry. Anyone sharing a browser profile has the same access.
- Phase 19 added public-mode privacy controls, deletion, workload limits and the VPS guide. The owner will deploy the server and choose the domain.
- Phase 20 added an unsigned Windows launcher. Run `python desktop/build.py` after installing frontend dependencies. Run `python desktop/verify.py` with Playwright Chromium and backend dependencies to test the packaged shell.
- Phase 21 added installation instructions and shortcuts. Android packaging awaits the live HTTPS domain and owner-managed signing. No store release has been made.

## Verification

Run `python -m pytest -q` from backend. In frontend run `npm ci`, `npm run build`, `npm run lint`, `npm test`, and `npm run e2e -- --config playwright.public.config.ts`. The public tests start isolated fixture services and exercise two separate browser profiles. Run `npm run e2e -- install.prod.spec.ts phase8.prod.spec.ts --project=prod` to verify mobile installation and offline handling. Only run the local test servers with unused test ports.

Before release verify HTTPS, public mode, data permissions and backup retention using [the hosting checklist](docs/hosting.md). Test the installed app on real phones, including media permissions. The existing automated mobile checks emulate a narrow touch screen in Chromium.
