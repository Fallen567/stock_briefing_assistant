# Build status

## Phases

| Phase | Status |
|---|---|
| 1, 2, 3, 4a, 5 | Done, reviewed, pushed |
| 6 Audio briefing | Done, reviewed, pushed |
| 7 Ask + stock page | In progress |
| 8 Deeper analysis + options | Not started |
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
