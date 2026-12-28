# PSX Briefing review guide

The `frontend-showcase` branch starts from `main` at `74c35ce`. It changes only the frontend. The public Vercel deployment stays on the reviewed main build.

## Try it locally

1. With dependencies installed, run `python stage.py --build` in `backend`. Open [Welcome](http://localhost:8098/welcome). The existing staging database contains saved market data. For a new machine with a populated local market database, see [private preview](../docs/hosting.md#private-preview).
2. Import [three stocks](../sample-portfolios/01-three-stocks.csv) in a fresh browser profile. Check the rows before confirming. Reload Holdings and open Portfolio. Importing the same CSV again adds entries.
3. Open Comfort and choose **Reset to HCI grounded defaults**. Check that the holdings and totals stay the same, the page becomes compact and the animated decoration disappears. Use **Undo preset** or **Restore full showcase**. Follow system motion preference returns motion control to the device.
4. On Market, use the arrow keys in the daily change chart, open a symbol with Enter and try the table. Press B for the briefing or A for Ask when shortcuts are enabled.

## Page and component changes

Paths below are relative to `src`. The design builds on existing screens and controls. Calculations, insight rules and portfolio storage stay with their existing implementations.

| Area | Change and HCI rationale | Main files |
| --- | --- | --- |
| Navigation | Market joins the primary navigation and command palette. Current location, clear focus and consistent labels help recognition. | `components/AppShell.tsx`, `components/CommandPalette.tsx`, `lib/nav.ts`, `workspace.css` |
| Welcome | Comfort is available before onboarding. Pause, still artwork and direct import give visitors control over the tour. | `pages/Welcome.tsx`, `pages/welcome.css`, `components/BriefingSculpture.tsx` |
| Home | Separate regions group value, daily change and benchmark comparison. The same signed values remain in compact mode. | `pages/Home.tsx`, `components/home/PortfolioCard.tsx` |
| Briefing | Chapter navigation, progress, the server's time estimate and transcript highlighting show playback status. | `components/briefing/BriefingPanel.tsx`, `components/briefing/Transcript.tsx` |
| Market | Section links and a signed, zero-based comparison support exploration. Arrow keys, stock links and a table offer equivalent access. | `pages/Market.tsx`, new `components/market/MoveComparison.tsx` |
| Portfolio | Motion settings govern the balance artwork and the holdings link. The title now follows the screen reader announcement convention. | `pages/Portfolio.tsx`, `components/FolioBridge.tsx`, `components/FolioObject.tsx` |
| Stock | Larger quote type and section links keep price, history, key figures and announcements easy to find. | `pages/StockDetail.tsx`, `components/charts/StockChart.tsx` |
| Holdings | Instructions distinguish user-entered purchase details from saved market values. The existing CSV review, edit and undo flows remain available. | `pages/Holdings.tsx`, `workspace.css` |
| Ask and gestures | Optional speech review helps prevent submission errors. Hand and cooldown feedback explain camera state. Touch and keyboard alternatives remain. | `components/ask/AskSheet.tsx`, `components/gestures/GestureIndicator.tsx`, `components/gestures/GestureProvider.tsx` |
| Settings | Quick and full controls share one store, with reversible visual presets, density, device motion and individual switches. The separate full settings reset has a broader scope. | new `components/Comfort.tsx`, `pages/Settings.tsx`, `lib/appSettings.ts`, `hooks/useReducedMotion.ts`, `index.html` |
| Study and recovery | Recorded task count shows study progress. Error styling and a return action on missing pages support recovery with decorative effects disabled. | `pages/Study.tsx`, `pages/NotFound.tsx`, `workspace.css` |

ECharts is the only new direct runtime dependency. Market loads its SVG bar chart on demand. Existing D3, Three.js, Motion and GSAP implementations remain in place. Off preserves the interactive data terrain and removes decorative canvases. The first load follows the operating system.

## Verification

From `frontend`, run `npm run lint`, `npm run build` and `npm test`. Use `npm run e2e -- showcase.spec.ts --project=main` to reproduce the screenshot matrix in `e2e/screenshots/showcase`. Compare matching filenames with and without the `off-` prefix. The tests use saved data fixtures and simulated speech. The local staging database and screenshots are excluded from Git.

Playwright checks use Chromium. Screen size emulation cannot verify physical camera tracking, installed Urdu voices or mobile browser permissions. Public quote-dependent workflows require a populated, authorized market feed.
