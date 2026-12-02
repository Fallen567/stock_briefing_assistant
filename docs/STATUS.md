# Build status

## Phases

| Phase | Status |
|---|---|
| 1, 2, 3, 4a, 5 | Done, reviewed, pushed |
| 6 Audio briefing | Done, reviewed, pushed |
| 7 Ask + stock page | Done, reviewed, pushed |
| 8 Deeper analysis + options | In progress |
| 9 Accessibility + evaluation | Not started |
| 4b History-based rules | Waiting: choose a price-history source (PLAN §9) |
| 10 3D graphics | Waiting: is OpenGL required? |

## Packages installed since 2026-12-03

None yet.

| Package | Where | Why | Phase |
|---|---|---|---|

## Left for the student

- Choose the price-history source (try the free EODHD key; keep it in `backend/.env`).
- Decide whether to set up the Windows scheduled task that saves daily closes.
- Ask the instructor whether OpenGL is required.

## Human testing

Start the backend and frontend (see README), then test in **Chrome and Edge**, with sound on.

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
