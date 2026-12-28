# Build status

See [phase 13 changes and release dependencies](product-review.md) for the current HCI and Computer Graphics scope.

## Latest changes

Phase 14 adds historical price comparisons to the Home contribution panel. The previous-visit comparison also checks the composition of the portfolio. Read [the implementation record](product-review.md) for details.

## Phases

| Phase | Status |
|---|---|
| 1, 2, 3, 4a, 5 | Done, reviewed, pushed |
| 6 Audio briefing | Done, reviewed, pushed |
| 7 Ask + stock page | Done, reviewed, pushed |
| 8 Deeper analysis + options | Done, reviewed, pushed |
| 9 Accessibility + evaluation | Done, reviewed, pushed |
| History source | Done 5 Dec: PSX daily market summary files (`HISTORY_SOURCE=psx_file`, PLAN §9) |
| 4b History-based rules | Done on branch `proposal-features` (not merged yet) |
| 11 Camera gestures | Done on branch `proposal-features` (not merged yet) |
| 12 Look and feel: ASCII art | Done on branch `proposal-features` (not merged yet) |
| 12b Art styles (ascii-magic-art) + start-up modes | Done 6 Dec on branch `proposal-features` (not merged yet) |
| 13a Landing page, "Make it yours", backgrounds | Done 9 Dec on branch `proposal-features` (not merged yet) |
| 13 Interface that evolves with the user | Planned (proposal §8) |
| 10 3D market terrain | Connected to Home and /market |
| Whole-project review (5 Dec) | Done, pushed: 13 fixes, see `docs/review-2026-12-05.md` |

## Packages installed since 2026-12-03

`npm install` in `frontend` installs them all.

| Package | Where | Why | Phase |
|---|---|---|---|
| `@axe-core/playwright` 4.14.1 | frontend (dev) | Finds accessibility problems (tests only) | 9 |
| `lighthouse` 13.7.0 | frontend (dev) | Measures speed and accessibility (tests only) | 9 |
| `@mediapipe/tasks-vision` 1.3.0 (Apache-2.0) | frontend | Hand tracking for camera gestures, in the browser. `npm run dev` / `npm run build` copy its program file to `public/mediapipe/` and download Google's gesture model there once (8.4 MB, Apache-2.0); both are git-ignored | 11 |
| `figlet` 1.13.0 (MIT) | frontend (dev) | ASCII lettering, made at build time by `scripts/make-ascii.mjs` (the browser never loads it) | 12 |
| `ascii-magic-art` 1.1.0 (MIT) | frontend | Animated ASCII scenes for the Expressive art style. Only 5 of its 734 pieces are used, fetched only when that style is on (own 33 KB file). Two pieces are copied and changed to spell PSX, in `src/lib/ascii/magic/` with the licence | 12b |

## Left for the student

- Optional: an EODHD free key for KSE-100 days the app was off (the daily file has no index level).
- Decide whether to set up the Windows scheduled task that saves daily closes.
- Run the NVDA screen reader checklist in `docs/accessibility.md`.
- Run the study with 5 to 8 real people (plan in `docs/design-rationale.md`).
- Rehearse `docs/demo.md`.

## Human testing

Open two terminals in the project folder:

```
cd backend
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --port 8000
```
```
cd frontend
npm install
npm run dev
```
Open http://localhost:5173. If there are no holdings, press **Try a sample portfolio**. Then test in **Chrome and Edge**, with sound on.

### Review fixes (5 Dec): quick checks
1. Home, with the app not fetching for a few days: the tile says "Latest day, Fri 27 Nov" (not "today"), and
   Needs attention says "Nothing unusual on 27 Nov."
2. Holdings: the same dated "Latest day" tile.
3. Ask (press A): try "what is beta", "what does P/E mean", "what is my best stock", "compare OGDC and PPL",
   "which stock is riskiest", "dividends coming up". Each gets a sensible, fact-only answer.
4. Portfolio → Notices calendar on an empty month: press "Show November 2026, the latest month with notices".
5. A stock page with a notice that has no PDF: the row shows "No PSX link" and its date lines up with the rest.

### Price history from PSX's daily files (5 Dec): quick checks
1. Start the backend normally (scheduler on). In the terminal you will see one request every ~2.5 s to
   `dps.psx.com.pk/download/mkt_summary/<date>.Z`, newest day first. All should be `200 OK`, except
   `404` on PSX holidays (e.g. 9 Nov, 14 Aug).
2. Settings → Where the data comes from → **Price history**: "N days saved (… closing prices); … days still to read".
   The first start reads 120 days, then the job reads 120 more every 30 minutes until about a year is saved
   (roughly an hour of running in total). After that it reads only days the app missed.
3. A stock page (e.g. OGDC): 1M/3M/6M work, **Candlestick** works, and "The trend in words" covers months.
   If the app was off for some days, the dashed KSE-100 line has a gap there and a note says how many days
   (the daily file has no index level). The solid stock line has no gap.
4. Portfolio → Relationships: the heatmap and the swing vs change chart have numbers instead of "Collecting".
5. Stop the backend for a weekday or two, start it again: only the missed days are downloaded.

### Phase 4b: unusual moves and other history checks (quick checks)
1. Home → Needs attention: with the sample portfolio and real data, a line such as "MEBL rose 2.81% on 4 Dec, about
   2.4 times its typical daily move of 1.15%. That is unusual for this stock." Open its (i): it says how it was worked out.
2. Settings → What needs attention → High: more stocks may appear; Low: fewer.
3. A stock page → What stands out: "within its usual range" or "unusual", plus "tended to swing more/less than the
   KSE-100: its beta is …". Why it moved → How we know mentions the measured beta.
4. Play the briefing (Standard): it mentions the market's trend and the distance from its 52-week high, and the
   unusual move. The Short briefing still includes the unusual move.
5. Ask "how is meezan bank doing" and "anything unusual today".

### Phase 11: camera gestures (needs a webcam, Chrome or Edge)
1. Settings → Camera gestures → switch on. Allow the camera. A "Camera on" chip with your mirrored picture and a ring
   appears in the header (on a phone: the ring only). The switch is off again after a reload: it never starts by itself, unless you choose a camera start-up mode (see "Art styles and start-up modes").
2. Hold an open palm still for about half a second: the ring fills, a tone plays, the briefing starts. Again: it pauses.
   Wave a hand past the camera: nothing happens (a pose must be held).
3. Swipe your hand to your right / left: next / previous page; while the briefing is open, next / previous section.
4. Open a stock page, turn gestures on with Ctrl K → "camera", point a finger up and hold: Ask opens and answers
   "tell me about this one" for that stock.
5. Tab to a button, give a thumbs up and hold: the button is pressed.
   - **Rules:** turning the camera on opens "Hand gestures" beside the page, with the camera picture. The rule for the pose you make
     lights up. Close it, then reopen it with Rules in the header. Untick "Show each time" and it stays closed next time.
   - **Pointer:** point a finger up and move it. Rest on any button, link or stock until the ring fills (selected), then give a thumbs up.
     Open Add holding this way and close it again with Close.
   - **Scroll:** make a fist, then open your hand quickly: the page scrolls down. Open hand, then close it into a fist quickly:
     it scrolls up. Open slowly: nothing. To scroll down again, close slowly and open fast. Holding the hand open afterwards does
     not play the briefing (the play hold is now a full second).
6. Press Stop in the chip: the camera light goes off. Deny the camera permission once: the card explains how to fix it.

### Phase 12: ASCII art (quick checks)
1. Sidebar (desktop): the "PSX Briefing" brand is ASCII lettering. A screen reader still says "PSX Briefing".
2. Clear site data (or a private window) and open the app: the welcome dialog opens with a violet ASCII candlestick
   picture that appears character by character.
3. Empty states show small ASCII scenes: Home with no holdings (an empty box), a stock with no headlines (a newspaper),
   "Nothing unusual" (a calm sea).
4. Go to /nowhere: a big ASCII "404" and a wandering chart line.
5. Let the briefing play to the end: "that's all" appears in ASCII under the player.
6. Settings → Motion → Reduce motion: the art appears at once, with no animation. Text size 130%: the art still fits.

### Landing page and "Make it yours" (9 Dec): quick checks
1. Open a private window (or clear site data) and go to the app: you land on the front page, not the dashboard. Scroll:
   the sections slide in once. The KSE-100 line shows today's real saved figures.
2. Get started: the setup dialog opens over the dashboard. Type a name on step 1, pick a background and art on step 3,
   Done. Home says "Good evening, <name>." and shows the background around (never behind) the cards.
3. Reload: you go straight to the dashboard. Sidebar → About this app (or Ctrl K → "About") shows the front page again
   with "Open my dashboard".
4. Settings → Appearance → Background: try Dawn/Ocean/Forest/Dusk, an animated scene (the sidebar shows "Pause
   background"), and Your photo (pick any picture; it stays in this browser; "Remove my photo" deletes it).
5. Reduce motion (Settings or the device): the landing page shows everything at once and backgrounds hold still.
   On a phone the backgrounds never move.

### Art styles and start-up modes (6 Dec): quick checks
1. Settings → Appearance → Art: three choices. **Off**: no art anywhere (the sidebar brand is plain text, empty states
   show icons). **Calm** (default): yesterday's still ASCII pictures. **Expressive**: animated scenes from ascii-magic-art.
2. Expressive, then Home: a dark banner above the portfolio card that follows the trading day (Karachi time): a sunrise
   before 09:30, the stars joining up to spell **PSX** while the market is open, northern lights after 15:30 and at weekends.
   The round button pauses it. Settings → Characters: Dots, Classic ASCII or Binary redraw it.
3. Expressive: /nowhere shows a floating astronaut; "Nothing unusual" shows a moonlit sea; the briefing shows a pulsing
   line while it plays (desktop); a private window shows **PSX** in embers in the welcome dialog.
4. Reduce motion (Settings or the device): every scene is one still frame and has no Pause button.
5. Settings → **How you use the app** (second card) → Start-up mode:
   - **Camera gestures**: the camera starts at once, and again every time the app opens. Stop in the header chip ends it
     for this visit. Switching to another tab lets go of the camera; coming back takes it back.
   - **Voice**: press A (or Ask): Ask opens already listening, with a line saying why. Start typing: listening stops.
   - **Hands-free**: both. Point a finger up (gesture) → Ask opens listening → speak → the answer is read out.
6. The header has a **Gestures** button (camera icon on a phone) that turns the camera on from any page.

### Phase 6: audio briefing
1. Clear the site's data and reload. Does the 3-step intro appear? Skip it, then reopen it in Settings.
2. Press **B**. Do you hear a clear voice, and does the highlight follow it?
3. Try Pause, Resume, Previous, Next, Replay, Stop and each speed. You should never hear two voices.
4. Change page while it plays. It should keep going.
5. Open the transcript and click a sentence. It should start there.
6. In Settings, change voice and length, press Test voice, reload. Are your choices remembered?
7. Mute or close the tab while it plays. The voice must stop when the tab closes.
8. Listen to stock names, rupees and percentages. Note anything that sounds wrong.

### Phase 7: Ask and the stock page
1. Press **A**. The microphone must stay off until you tap it.
2. Tap the mic, allow it, and ask "How is Lucky Cement doing?". Is "Heard:" right? Is the answer spoken and shown?
3. Press Edit, change the question, and ask again.
4. Block the microphone in site settings and try again. Is the message clear? Does typing still work?
5. Type "engro". It should ask which company you mean.
6. Type "should I buy OGDC". It must refuse to advise. Type "do I hold OGDC". It should give facts.
7. Play the briefing, then ask something. The briefing must pause, and the voices must never overlap.
8. Play an answer, close Ask, and play the briefing. The old answer must not come back.
9. Say "open portfolio". The page should change.
10. Press **Ctrl+K**, search for a stock, and open it.
11. On the stock page, use the left and right arrow keys on the chart, and "Show as table".
12. Open a news headline. Does it open the right article, and is it really about that company?

### Phase 8: charts and options
1. Open Portfolio, then Relationships. With few saved days it should say "Collecting (n of 60)" and show no numbers.
2. Open Notices calendar. Change month, use the arrow keys, switch to List, and open a notice. Dates are publication days.
3. On a stock page press **Hear trend** (use headphones). Does a rising price sound higher, and move from left to right?
4. Press Hear trend while the briefing plays. The briefing must pause. Start the briefing again: the tone must stop.
5. In Settings try text size 130%, high contrast and Reduce motion, on a computer and a phone. Reload: are they kept?
6. Choose Candlestick. It should say it is unavailable, because the app only saves closing prices.
7. Find a KMI-30 company such as OGDC. Open "What this means" and check the wording.
8. Press Reset settings. It must ask first, and your holdings must stay.
9. Offline app: in `frontend` run `npm run build` then `npm run preview -- --port 5173` (stop the dev server first). Open it, reload, then switch to Offline in the browser's developer tools. It should open, say you are offline, and show no prices.
10. With that build, install the app from the browser menu and open it from its own icon.

### Phase 9: accessibility and user study
1. Unplug the mouse. Using only the keyboard, add a holding, play the briefing, ask a question and change a setting.
2. Is "Information only, not investment advice" always visible under the Play and Ask buttons?
3. Install NVDA (free) and follow the checklist in `docs/accessibility.md`. Write your results in it.
4. Settings, Open study mode: agree, enter P01, start a task, press "I'm done" and rate it. Try "Give up" on another.
5. Reload during a task. The "Study running" bar must still be there.
6. Answer the questionnaire but skip one statement. It must tell you which one is missing.
7. Export the CSV, open it in Excel, and check it has no stock names or amounts. Then delete all study data.
8. Time yourself through `docs/demo.md` with a real microphone and speakers.
