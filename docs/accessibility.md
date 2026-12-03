# Accessibility: what was checked, what was not

Target: WCAG 2.2 level AA. This page separates what was checked **by machine** (with the real results), what was checked by
**tests that drive the keyboard**, and what **has not been checked** (a real screen reader, real users). Automated tools find only
part of the problems: a clean axe run is not proof that the app is accessible.

Commands (from `frontend/`):

| Command | What it does |
|---|---|
| `npm run e2e:a11y` | axe-core on every screen and state, plus the keyboard-only tests. Starts its own servers on a throw-away database. |
| `npx playwright test e2e/reflow.spec.ts` | Reflow at 320 px and 200% zoom, clipped text at 130% on a phone, 44 px targets. |
| `npm run lighthouse` | Lighthouse on a production build (own ports 8020 and 5190, own database), 5 runs per page, medians. `-- --runs 3`, `-- --pages home`, `-- --form mobile`, `-- --first-run` change it. |
| `node e2e/a11y-report/summarize.mjs` | Prints the axe results saved by the last run (`e2e/a11y-report/axe-*.json`). |

## 1. Automated: axe-core (`e2e/a11y.spec.ts`, `e2e/a11y.long.spec.ts`)

Rules: all WCAG 2.0, 2.1 and 2.2 level A and AA rules plus axe's "best practice" rules (`wcag2a, wcag2aa, wcag21a, wcag21aa,
wcag22aa, best-practice`). **No rule is disabled and nothing is excluded.** Animations are waited for first (`settle()` in
`e2e/a11y.ts`), so contrast is measured on the settled colours.

Conditions, for every state: desktop 1440 px light, desktop dark, desktop high contrast (light), desktop high contrast dark,
phone 390 px light, phone dark.

States (short seed, with and without the sample portfolio): Home (empty, with holdings, popover, attention card expanded),
Holdings (empty, list, add dialog with errors and with the search list open, edit dialog, import preview, delete toast with Undo),
Settings and the reset dialog, shortcuts dialog, command palette with results, Ask sheet (idle, answer, candidates, refusal,
error), service-down and device-offline states, 404, unknown stock, stock without a price, Portfolio (treemap, tables,
"why it moved", Relationships collecting, Notices calendar, calendar list and day), stock page (line, table and popover,
candlestick unavailable), briefing playing with the transcript, and the study screens (consent, setup problem, tasks and SUS
with the missing-answers message, a task running, the rating dialog, the delete dialog).

States on the long seed (100 synthetic days, test data only): full treemap and table, heatmap (keyboard focus and table),
scatter (focus and table), drawn stock chart (focus and table), candlesticks (focus and table), Hear trend playing.

**Results (2026-12-03, axe-core 4.14.1):** 306 state checks (6 conditions x 40 states on the short seed + 6 conditions x 11 states on
the long seed). **0 critical, 0 serious, 0 moderate, 0 minor findings** in the final run. The tests fail on any serious or critical
finding and on any moderate or minor one that is not listed with a reason in `ACCEPTED` (`e2e/a11y.ts`); that list is empty.

What the audits found and was fixed on the way (these were real failures of the first runs):

| Found | Rule | Fix |
|---|---|---|
| Popover content (a dialog) had no name | `aria-dialog-name` (serious) | `InfoPopover` names its content |
| Popover buttons, treemap tiles and calendar days: spoken name did not contain the visible words | `label-content-name-mismatch` (serious, WCAG 2.5.3) | Names now start with the visible text (`InfoPopover`, `Treemap`, `NoticeCalendar`) |
| Empty states used an `h3` straight after the `h1` | `heading-order` (moderate) | `EmptyState` uses `h2` |
| Scrollable tables on a phone could not be reached by keyboard | `scrollable-region-focusable` (serious) | Each scrolling table wrapper is a focusable, named region |
| Chart text faded to low contrast while new data loaded | `color-contrast` (serious) | Only the drawing fades now (`StockChart`, `PortfolioCard`, Portfolio page) |
| The skip link and focus order were disturbed in development by the route announcer running at start-up | found by the keyboard tests | Announcer ignores the first load |

Honest limits of this number: the states are the ones listed above; a state nobody thought of is not covered. The long-seed data is
synthetic (test only). axe was run in Chromium only.

## 2. Keyboard-only tests (`e2e/keyboard.spec.ts`)

No mouse is used in these tests.

- **Skip link**: first Tab stop, appears on focus, moves focus to the main content; the next Tab is inside the page.
- **Tab walk on 9 routes** (Home, Portfolio and its two other views, Holdings, Settings, a stock, Usability study, 404): every stop
  has an accessible name, a visible focus indicator (outline, shadow, or the ring drawn inside a chart tile), is not hidden under
  the sticky header or the bottom dock (the test checks that the centre of the focused element is the element itself, which is
  stricter than WCAG 2.4.11), no positive `tabindex`, no trap (Tab leaves the page), and inside the main content the order goes
  top to bottom.
- **Route changes**: the document title changes on every navigation, a polite live region announces "Portfolio page" and focus
  moves to the page heading (`components/RouteAnnouncer.tsx`), also for the lazy stock page and for browser Back.
- **Headings and landmarks**: one `h1`, no skipped levels, one `main`, one visible navigation named "Main", a banner.
- **Dialogs** (add, edit, import, reset settings, shortcuts, command palette, Ask, study delete): focus starts inside, 25 Tab and
  25 Shift+Tab presses stay inside, Esc closes and focus returns to the control that opened it.
- **Charts and grids**: treemap (one tab stop, arrows, announcements, Enter opens the stock), stock chart (arrow keys step through
  points and announce them, "Show as table" by keyboard), notices calendar (one tab stop, arrows by day and week), popovers
  (Enter opens, Esc closes and returns focus). The heatmap, scatter and candlestick keyboard behaviour is tested in
  `e2e/phase8.long.spec.ts`.
- **The whole core task with only the keyboard**: add a holding, play the briefing and open the transcript, ask a question, open a
  stock with Ctrl+K, change a setting.

**Results:** `e2e/keyboard.spec.ts`: 25 tests, all passing in the final run (the skip link; the Tab walk on 9 routes; route
announcements; headings and landmarks; 8 dialogs; treemap, stock chart, calendar; popover; the core task flow).

Found and fixed by these tests: the command palette did not give focus back when closed with a shortcut (now returns to the opener, or to
the page content); a late route-change focus move could take focus from someone who had already started to use the page (now it
does not); pressing a radio button while study mode logged the click lost the click (the log is now written after the click).

## 3. Reflow, zoom, clipping and target size (`e2e/reflow.spec.ts`)

- No sideways scrolling at 320 px wide (400% zoom of a 1280 px screen) and at 720 px wide (200% zoom of 1440 px) on 8 routes.
  Wide tables and the treemap scroll inside their own box, which WCAG 1.4.10 allows for two-dimensional content.
- At **130% text size** on a 390 px and a 320 px phone: no sideways scroll and no element that hides overflow while its content
  is bigger than its box (text cut off).
- **Target size**: every button, link (except links inside a sentence), switch, radio label, chart tile and grid cell is at least
  44 by 44 CSS px on desktop and on a phone (the project rule; WCAG 2.5.8 requires only 24).

**Results:** `e2e/reflow.spec.ts`: 5 tests, all passing in the final run.

Found and fixed: at 320 px with 130% text the sort row, the Play / Ask pair, the page-header actions, the calendar month bar and the
phone stock list were wider than the screen (they now wrap); company names were cut off with "..." on a phone at 130% (they now wrap on
a phone and are only shortened from the `sm` breakpoint up); one link was 28 px wide (now 44).

Not met on purpose, stated here: a **treemap tile** is sized by the money it stands for, so a small holding can be a tile under 44 px
(for example 142 x 42 px). It still meets WCAG 2.5.8 (24 px) and the same holding is a normal-size row in the table twin. The test checks 24 px for
chart marks and 44 px for everything else.

## 4. Lighthouse (`npm run lighthouse`)

Lighthouse 13, production build (with the service worker), Chromium from Playwright, headless, throw-away database built from
saved PSX pages with the sample portfolio, returning visitor (intro already seen). Medians of 5 runs. Bar: accessibility at
least 95, performance at least 85 on Home, Portfolio and a stock page, with desktop settings and with the default mobile
settings (simulated slow 4G and 4x CPU slowdown).

**Results (2026-12-03, Lighthouse 13.7.0, 5 runs each, median with the lowest and highest run):**

| Page | Settings | Accessibility | Performance | LCP (ms, median) | CLS (median) | TBT (ms, median) |
|---|---|---|---|---|---|---|
| Home | desktop | 100 (100 to 100) | 100 (100 to 100) | 316 | 0.014 | 0 |
| Home | mobile | 100 (100 to 100) | 100 (99 to 100) | 1065 | 0.008 | 68 |
| Portfolio | desktop | 100 (100 to 100) | 100 (100 to 100) | 343 | 0.001 | 0 |
| Portfolio | mobile | 100 (100 to 100) | 98 (97 to 98) | 1229 | 0.007 | 162 |
| Stock (OGDC) | desktop | 100 (100 to 100) | 100 (100 to 100) | 307 | 0.001 | 0 |
| Stock (OGDC) | mobile | 100 (100 to 100) | 99 (98 to 100) | 1064 | 0.007 | 102 |
| Home, first visit (intro dialog showing) | desktop | 100 (100 to 100) | 100 (99 to 100) | 665 | 0.013 | 0 |
| Home, first visit (intro dialog showing) | mobile | 100 (100 to 100) | 94 (94 to 95) | 2896 | 0.007 | 112 |

All medians meet the bar (accessibility >= 95, performance >= 85). The two first-visit rows are from an earlier run, before the disclaimer line was added to the dock; they were not measured again.

**A real miss that was fixed, not hidden:** the first full run scored **73 (Portfolio) and 76 (Stock) on mobile**, with a layout shift (CLS) of
0.90 and 0.77. Cause: the page and the disclaimer footer below it moved down when a lazily loaded page replaced its short placeholder.
Fix: the page area is now always at least one screen tall (`min-h-dvh` in `components/AppShell.tsx`), so the footer starts below the
fold and nothing visible is pushed. After the fix, CLS is 0.007 and the scores above were measured. The mobile figures use
Lighthouse's simulated slow 4G and 4x CPU slowdown; the page itself is small (about 225 kB gzipped JavaScript on Home, split into react,
motion, vendor and per-page chunks; the Portfolio and Stock code and the study tool load only when opened).

Caveats: these are lab numbers on one laptop, with the API on the same machine and a small seeded database; real devices and networks
will differ. The returning-visitor case is the main one; the first visit is shown as a separate row because its largest paint is the
intro dialog.

## 5. What was NOT checked

- **No real screen reader.** NVDA, JAWS, VoiceOver and TalkBack have not been run by me. Everything in section 6 is for the student.
- **No real users**, with or without disabilities. The study tool exists; the study has not been run.
- **Real microphone, speech recogniser and voices.** Tested with scripted fakes; real behaviour in Chrome and Edge must be checked by hand.
- **Real audio output** of Hear trend (tested with a recording fake).
- Browsers other than Chromium; real phones (only emulated phone sizes); Windows forced-colours mode (`forced-colors: active`).
- Captions and audio description: the app has no video.
- axe cannot judge the quality of alternative text, whether a heading makes sense, or whether the reading order is meaningful.
  The tests check structure only.

## 6. NVDA checklist (for the student)

Setup: Windows, NVDA (free, nvaccess.org), Chrome or Edge, speech on. Start the backend and `npm run dev` (see README), load the
sample portfolio, open http://localhost:5173. Use the NVDA key (Insert or Caps Lock) as set up on your machine. Write the result in
the blank columns: **Pass / Fail / Partly**, and the exact words NVDA said if it was wrong. Do the runs with the monitor off or
eyes closed for at least one pass of the core task.

| # | What to do | What should happen | Result | What NVDA said / notes |
|---|---|---|---|---|
| 1 | Load the page. Press Tab once | NVDA says "Skip to main content, link". Press Enter: focus is on the main content | | |
| 2 | Press `H` repeatedly (next heading) on Home | Order: "Today" (level 1), then card headings (level 2). No heading level is skipped | | |
| 3 | Press `D` (next landmark) and NVDA+F7 (elements list, Landmarks) | banner, navigation "Main", main, and the dock. One main | | |
| 4 | Press `B` (play briefing) with focus in the page | The briefing starts; the player says "Playing"; NVDA reads the status | | |
| 5 | Tab to "Transcript" and press Enter | The transcript opens; sentences are readable; the highlighted sentence is not the only way to follow along | | |
| 6 | Press `Esc` twice | The transcript hides, then the briefing stops | | |
| 7 | Press `G` then `P` | NVDA says "Portfolio page"; the title is "Portfolio · PSX Briefing"; focus is on the heading "Portfolio" | | |
| 8 | Tab into the treemap (the group named "... stocks in ... sectors") | NVDA says what it is: a count of stocks, sectors, the largest holding. Each tile is announced as "SYMBOL arrow percent, company, link" | | |
| 9 | Use the arrow keys inside the treemap | Each step announces the symbol, its share, its value in Rs and its move in words ("up 1.20 percent") | | |
| 10 | Tab to "Show as table" and press Enter | A table appears with headers; NVDA reads cell by cell with Ctrl+Alt+arrows; the button now says "Show as chart" | | |
| 11 | Open "Relationships" (link) | With few saved days it says "Collecting data: n of 60" and shows no numbers; with data, the grid is announced with each cell value | | |
| 12 | In the heatmap grid use the arrow keys, Home and End | One tab stop; each cell's pair and value are read; focus does not get lost | | |
| 13 | Open "Notices calendar", move with the arrow keys, press Enter on a day with notices | NVDA reads "day, count, symbols, full date"; Enter shows the day's notices | | |
| 14 | Open a stock (Ctrl+K, type, Enter) | NVDA says "OGDC page"; the price is read with "up/down ... percent" words, not just colour | | |
| 15 | Focus the chart and use Left/Right/Home/End | Each point is announced with date and value; "Show as table" gives the same facts | | |
| 16 | Press the "Hear trend" button | The tone plays; the status says "Playing ..."; the "trend in words" paragraph is read by NVDA | | |
| 17 | Open an "(i)" button ("What this means", "How we know: ...") | A dialog-like popover is announced with its name; Esc closes it and focus returns to the button | | |
| 18 | Press `A` and ask "how is my portfolio doing" by typing | The Ask dialog is announced with its name; the answer appears in a region NVDA reads; Esc closes and focus returns | | |
| 19 | Ask "should I buy OGDC" | The answer says the app cannot tell you what to do with a stock and offers facts | | |
| 20 | Go to Holdings, press "Add holding" | The dialog is announced "Add a holding"; the company field is a combobox; typing "lucky" announces the options | | |
| 21 | Submit the empty form | The errors are read, each tied to its field ("invalid"), and focus goes to the first | | |
| 22 | Delete a holding | A status message says it was deleted, and focus lands on "Undo" | | |
| 23 | Go to Settings. Change text size with Space on "115%" | The button is announced as pressed (toggle button) and the page gets larger | | |
| 24 | Switch "High contrast" | NVDA says "switch, on". The page changes | | |
| 25 | Go to "Usability study" (Settings, Open study mode) | The consent text is readable; the checkbox-free flow is understandable | | |
| 26 | Start a session with code P99, then go to the SUS form | Each statement is read as a group ("I think that I would like to use this system frequently, group"), each radio as "1 Strongly disagree, radio button, not checked, 1 of 5" | | |
| 27 | Save the questionnaire with some unanswered | NVDA reads "Statements 3 and 7 have no answer yet" and focus goes to the first missing statement | | |
| 28 | Turn the device offline (browser dev tools, Network, Offline) | NVDA reads "You are offline" (alert). The message says the device is offline, not that the service stopped | | |
| 29 | Core task, eyes closed or monitor off: add a holding, play the briefing, ask a question, open a stock | Possible without sight, in under 5 minutes | | |
| 30 | Browse mode vs focus mode | In dialogs and the combobox NVDA switches to focus mode by itself | | |

Notes for the report: record the NVDA version, the browser version, the date, who ran it, and whether the person normally uses a
screen reader (a sighted tester using NVDA for the first time will miss things).
