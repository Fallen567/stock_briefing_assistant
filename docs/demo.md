# Demo script (6 to 7 minutes)

Aim: convince a sceptical instructor that the app is real, honest and usable by many kinds of people. Every step has a
"if it breaks" line. Labels below are the words on screen in the current build (checked against the code and the Playwright
tests). Times are targets: say less rather than rush.

> The app shows facts only. If anyone asks "should I buy?", the answer is the app's own refusal (step 4), which is part of the demo.

## Before the demo (checklist, 10 minutes)

Use Chrome or Edge on a laptop with sound, headphones (for "Hear trend") and the microphone allowed for `localhost`.

1. **Start the backend** (terminal 1):
   ```
   cd backend
   python -m uvicorn app.main:app --port 8000
   ```
   Wait about a minute for the first load of listings. Check http://localhost:8000/health: `"status"` should be `ok`
   (`empty` means the first load is still running; `stale` means PSX did not answer, and the app shows the last saved prices
   with a "Delayed" label).
2. **Start the frontend** (terminal 2):
   ```
   cd frontend
   npm run dev
   ```
   Open http://localhost:5173 (the port is fixed). For a steadier demo you can use the production build instead (stop the
   dev server first): `npm run build` then `npm run preview -- --port 5173`.
3. **Set the stage**: open Settings and check Appearance (light is easiest to project), text size 100%, Reduce motion off. Press
   "Test voice" in the briefing card and confirm you hear it (volume up). Choose a natural en-PK, en-IN or en-GB voice if one is listed.
4. **Holdings**: on Home press **Try a sample portfolio** (eight real PSX stocks; the holdings are hypothetical, and the buy
   prices are worked back from PSX's published one-year change, which the screen says). Do not use your real holdings.
5. **Microphone**: press **A**, tap **Speak a question**, allow the microphone once, say "how is Lucky Cement doing", then close
   the sheet. This makes the permission prompt appear now, not during the demo.
6. **Browser zoom 100%, close other tabs, notifications off.** Have this page and the NVDA checklist open on a second screen.
7. **Open the app on `/`** and clear the study data if you tried study mode before (Settings, Usability study, Delete all study data).
8. **The first-run intro** shows only on a first visit. If you want to show it, clear the site's data (the intro has three
   steps and a "Skip intro" button); otherwise skip it.

What the data looks like at different hours: when the market is closed, the status shows "Market closed" and "data as of" the
last close. That is expected, not an error. The line charts, relationships and calendar use days the app has saved itself, so
on a new installation they say "Collecting" (see "Honest limits" below).

## Timed script

| Time | Do (click or press) | Say | If it breaks |
|---|---|---|---|
| 0:00 to 0:40 | Home ("Today"). Point at the status line ("Market closed, data as of ..."), the portfolio card and the line "Information only, not investment advice." | "This is a calm daily briefing for a PSX portfolio. It answers one question first: how did my money do today. Numbers are computed in Python; the text only rephrases computed facts, and it never says buy, sell or hold." | **Service down:** the page shows "Can't reach the data service" with the exact command; run step 1 and press **Try again**. **Offline:** the page says "You are offline" and shows no prices (it never shows saved prices as current). **Empty:** press **Try a sample portfolio**. |
| 0:40 to 1:20 | Point at the three blocks: the portfolio card (value, today with sign and arrow, gap to the KSE-100), "Needs attention", "Recent notices". Then the dock at the bottom: **Play briefing** and **Ask** | "Four things only: this card, what needs attention and why, recent notices, and the two big buttons that are always in the same place. That is Hick's law and Fitts's law. Gain and loss use a colour-blind-safe blue and orange, and always a plus or minus and an arrow." | **"Nothing unusual today" or no card:** fine, say it is the honest result of the rules. To show an expanded card use a day with a stock at its price limit. |
| 1:20 to 2:20 | Press **B** (or click **Play briefing**). Open **Transcript**. Press **Pause**, then **Resume**. Press **Next** once | "The briefing is generated from the same facts as the screen, in three parts: market, portfolio, attention. Each sentence is highlighted as it is spoken, so audio and text are redundant. I can pause, skip a section, change the speed." | **No voice installed:** the player says "Can't play" and explains; the transcript still shows everything; say "this is the redundancy working". **No sound:** read the transcript aloud. **Voice talks over itself:** press **Stop** (Esc inside the player). |
| 2:20 to 3:30 | Press **A**. Tap **Speak a question** and say "How is Lucky Cement doing?" Point at "Heard:" and **Edit**. Then type "should I buy OGDC" and press Enter | "Voice is for intent, touch and keyboard for precision. It always shows what it heard, so I can fix it. The answer is spoken and shown. And this is the safety rule: it will not give advice, it offers facts instead." | **No mic or denied:** the sheet explains why and typing works the same: type "how is lucky cement doing". **Chrome without internet:** speech needs the browser's speech service; type instead. **Mis-heard:** press **Edit**. **Ambiguous name:** typing "engro" lists the companies and never guesses; pick one. |
| 3:30 to 4:30 | Go to **Portfolio** (press G then P). Treemap: point at size = value, colour = move. Press Tab into the treemap and use arrow keys. Press **Show as table**. Open **Relationships** | "Size is money, colour is today's move, and each tile prints the percentage so colour is never the only signal. Every chart has a table version. The relationships view says 'Collecting' with how many days it has, because it will not invent a correlation from too little data." | **Treemap not drawn:** "Nothing to draw yet" means no prices; check `/health`. **Charts collecting:** that is the honest state, and the plan has the 60-day rule. |
| 4:30 to 5:15 | Open a stock (Ctrl+K, type a company, Enter). Show the line chart against the KSE-100, then press **Hear trend** with headphones. Open an (i) such as "What this means" | "A stock page: the stock and the index rebased to 100, a plain-language explanation of the metrics, and the trend as sound: pitch is price, left to right in time. A line with too few saved days is disabled and says why." | **No sound:** the trend is also written under the button ("The trend in words"). **Chart says collecting:** say the app only has the days it has saved itself; there is no price-history source enabled yet (see limits). **Candlestick:** says it is unavailable; real open/high/low are not saved yet. |
| 5:15 to 6:00 | Accessibility moment. Press Tab once: the skip link appears. Press Enter. Press **?** for the shortcut list. In Settings choose text size **130%** and **High contrast** | "Keyboard only works for everything, with visible focus and no traps. Page changes update the title and tell a screen reader. Here is 130% text and high contrast. I ran axe-core on every screen in six conditions and Lighthouse on a production build; the numbers are in docs/accessibility.md. I have not yet run it with a real NVDA; here is the checklist." | **Something looks cut off at 130%:** the tests check this on phone widths; reset with **Reset settings**. Do not claim an NVDA result you have not obtained. |
| 6:00 to 6:40 | Settings, "Usability study", **Open study mode**: show only the consent screen and the list of what is and is not recorded; press "No thanks, go back". Mention SUS | "For the evaluation there is a local study mode: a participant code, seven tasks with timing and the one-question ease rating, and the SUS questionnaire with the correct scoring. It records only coarse events, nothing leaves the browser, and it exports a CSV. I have not run it with real participants yet." | If someone asks to see data, run a short practice session yourself first and show the CSV; never show a real participant's data. |
| 6:40 to 7:00 | Back to Home | "What I would like feedback on: the history source, the study design, and whether OpenGL is required." | |

## Honest limits (say them before you are asked)

- **Price history source (PLAN section 9) is undecided.** With `HISTORY_SOURCE=off` the app saves its own closing prices each day.
  So the unusual-move check, beta and long ranges wait for about 60 days of saved closes. The plan's "phase 4b" is blocked on this.
  The screens and the briefing say which checks are switched off and why.
- **Correlations are "collecting".** The heatmap and risk/return chart need 60 paired daily changes. Until then they show how many
  days exist and no number.
- **Candlesticks** need real open, high and low. The app does not save them (it saves closes), so they are unavailable and say so.
  The drawn version is only tested on synthetic data in the test database.
- **Notice dates** from PSX are publication dates, not meeting dates, so the calendar never claims a meeting date.
- **Data comes from scraping** the public PSX Data Portal, politely (at least 2 seconds between requests, cached, never from a user
  request). It can be delayed or change layout. No PSX token is bypassed; the JSON price-history endpoints answer 403 and are not used.
- **Speech** uses the browser's own recogniser and voices; Chrome and Edge may send audio to their speech service (the Ask sheet says so).
- **Not yet done:** a real NVDA run, tests with real participants, and the 3D graphics (phase 10).

## Questions the instructor may ask

| Question | Honest answer |
|---|---|
| "Are these numbers real?" | The prices and company facts are fetched from the public PSX Data Portal. The holdings in the sample portfolio are hypothetical (the screen says so); the buy prices are worked back from PSX's published one-year change, not adjusted for dividends or splits. Every figure is computed in Python; the text only rephrases it. |
| "Why no history chart for years?" | There is no free, permitted PSX history API I could use without bypassing PSX's anti-bot token, so the app saves its own daily closes. Ranges unlock as days accumulate. I need to decide between a licensed source and the saved days (PLAN section 9). |
| "Why is the correlation heatmap empty?" | It needs 60 paired daily changes. Showing a number from 5 days would look precise and be wrong, so it shows how many days it has. The drawn version is tested on synthetic days. |
| "Why no candlesticks?" | They need the real open, high and low of each day; the app saves only closes. It says so instead of faking them. |
| "Does it tell me what to buy?" | No. A test scans all generated text against a banned-word list (buy, sell, hold, should, recommend and others), and the Ask feature answers an advice question with a refusal and offers facts. |
| "How do you know it is accessible?" | Automated: axe-core on every screen and state in six conditions, zero serious or critical findings (numbers in docs/accessibility.md). Keyboard-only Playwright tests. Lighthouse on a production build. Not done: a real screen reader run; the NVDA checklist is written for that. Automated tools find only part of the problems. |
| "Did you test with users?" | Not yet. The study tool, the tasks, SUS and the CSV export are built and unit tested; the participants, results and conclusions are still to be collected. |
| "What does the voice do with my audio?" | Chrome and Edge may send it to their speech service; the app stores no audio and no transcript. The microphone is off until you tap it, and is released when the sheet closes. |
| "What if PSX changes its pages?" | The parsers are tested against saved pages; a change would show as "Delayed" or an error in Settings, "Where the data comes from", and the last saved prices are kept (labelled). |
| "Why these colours?" | Okabe-Ito blue and orange for gain and loss (colour-blind safe) plus a sign and an arrow; violet for actions so action is never confused with gain; teal/grey/magenta for correlation so it is never confused with gain/loss. |

## If the whole thing breaks

1. Run the three Playwright screenshot sets yourself beforehand (`npm run e2e`), and keep `frontend/e2e/screenshots/` open as a slide-style fallback.
2. Say what failed and why; show the matching test or screenshot; continue with the next step. Do not improvise numbers.
