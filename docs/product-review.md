# PSX Portfolio Briefing | HCI and Computer Graphics

## Product decision

Help a returning PSX investor answer “Which positions changed my money most, and how can I check that?” A percentage leaderboard can give a different answer. The project measures comprehension and interaction cost. Competitors already provide analytics and explanations, including [Finqalab](https://www.finqalab.com/features/free-portfolio-analytics) and [SuperX](https://superx.pk/help/ai-portfolio-coach/). Any improvement in speed or accuracy is a hypothesis for the study.

## Phase 13 implementation record

- Home → What moved your portfolio? The Python daily_impact function consumes the same cached portfolio state as the headline. Each lot's share count times the price change since the previous close gives the daily rupee contribution. Contributions are combined per symbol, then netted per sector and sorted by absolute size with alphabetical ties. A flat change is valid. Missing daily changes are skipped with a partial-results message. This describes current positions, without reconstructing historical trades or inferring a cause.
- Beginner starts with the leading result and a plain explanation. Standard shows the configured preview. Advanced adds stock weight, quantity, price movement and the calculation. All three allow expansion and sector grouping. The local app.settings depth preference applies to this panel only. Existing speech length and sensitivity remain independent. This keeps the Home block count fixed and lets users inspect more information without changing the underlying facts.
- Settings → Appearance → Background. Wind trails and Tidal flow are original Canvas 2D character fields. Sine and cosine waves displace the pattern. Local slope selects slashes or dashes in wind, while wave intensity selects water glyphs. The canvas uses a bounded resolution, roughly 12 updates per second and a dim layer. Reduced motion and narrow windows get a static frame. The sidebar pause preserves the current phase. Hidden tabs skip drawing. Plain and Art Off give the quietest combination. Expressive adds an ASCII mark to the contribution panel. Existing scene and photo choices are preserved.
- Market. Restored missing Three.js packages, market API bindings, route and camera swipe registration. Home links to the existing WebGL scene. The briefing keeps priority over camera swipes. The terrain shows market capitalization, not individual portfolio exposure. Test the keyboard and table alternative before demonstrating.
- Verification. Run python -m pytest -q in backend. In frontend run npm run build, npm run lint, npm test and npm run e2e -- impact.spec.ts --project=main. Captures are in frontend/e2e/screenshots/impact. Test a small percentage movement on a large position, a missing quote, a flat day, a mixed sector, and narrow screens. The Playwright suite uses an isolated fixture database.

## Reviewed next phases

14. Historical patterns and catch-up. Add §4b rules, thresholds, coverage checks and banned-language tests before generating summaries. Compare recent and prior volatility, count repeated unusual sessions, measure distance from recent peaks, and show sector divergence. Separate changes in position quantities from performance. Explain unsupported comparisons and data gaps. Apply depth preferences to evidence, text and spoken briefings.
15. Visual design and ASCII customization. Add coordinated Plain and ASCII presets, scene speed, density, glyph scale and palette, selectable labeled glyph icons, live preview and reset. Keep data cards opaque and controls usable with no decoration. Evaluate readability at 130% text size.
16. Personal 3D replay. Keep companies in stable sector locations. Show historical prices for today's quantities with explicit labeling. Use dated positions only when supported by transaction records. Provide scrubbing, pause, keyboard selection, table, accessible narration and an equivalent static view. Connect selected objects to contextual questions. Measure frame time and selection latency. Explore a relationship network only if users struggle with the existing heatmap.
17. Evaluation and release. Counterbalance basic and guided tasks in Study mode. Measure accuracy, time and workload for identifying the largest rupee contribution, interpreting a pattern and finding supporting evidence. Compare 2D and 3D independently. Record screen reader and actual camera checks. Do not claim superiority without results.

## Before public hosting

The current service uses a shared SQLite portfolio. Keep this version local. A public multi-user release needs authenticated account isolation for holdings, imports, briefings and stored data, or an explicitly read-only demo that cannot modify personal records. Verify persistence, backup and recovery, a single scheduled fetch process, HTTPS, production origins, privacy controls, data publication permissions and smoke tests from a clean checkout. Include pre-existing untracked source files required by the build. Never publish local databases, model caches or secrets.


### Phase 13 verification record

345 backend tests and 338 frontend tests passed. Build succeeded with a bundle size warning. Lint was clean. Four Playwright runs passed at 1440 and 390 pixels in light and dark modes with reduced motion. Reviewed the impact panel, advanced rows, background picker and loaded market terrain. The screenshots triggered Chromium's WebGL readback performance warning, which the focused test allows. Animation smoothness and physical camera control still need hardware evaluation.

### Gesture comparison | 21 December 2026

Compared proposal-features with the fetched origin/aimen commit acad052. Retained the existing MediaPipe GestureRecognizer integration for briefing controls, page navigation, contextual Ask, gesture feedback and 3D rotation. Aimen's HandLandmarker implementation also has a portfolio pointer and stock confirmation flow. These remain on that branch. Replacing the provider wholesale would lose the current navigation and Ask bindings.

Adopted Aimen's deliberate release and frame continuity rules. At 20 synthetic frames per second, a five-second open palm triggered three actions here and one on aimen. With a gap from 100 to 1200 ms, the original engine fired once and aimen stayed idle. The revised engine matched aimen on both checks. A brief 150 ms pose fired neither controller. These measure decision logic, not physical tracking accuracy.

Use an open palm for horizontal swipes. After an action, lower your hand or relax to a neutral pose for at least 250 ms before the next gesture. The existing 1200 ms cooldown still applies. A gap above 200 ms clears unfinished motions. The camera adapter skips repeated video frames and releases the stream on playback failure. Check on a real camera under different lighting and at low frame rates before the demo.
