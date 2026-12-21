/** What each camera gesture does and the key or button that does the same (Settings and the help list). */
export const GESTURE_GUIDE: { gesture: string; does: string; instead: string }[] = [
  { gesture: 'Open palm, hold still', does: 'Play or pause the briefing', instead: 'B key or the Play button' },
  { gesture: 'Swipe right / left', does: 'Next / previous briefing section, or next / previous page', instead: 'The player’s arrows, or the tabs' },
  { gesture: 'Thumbs up, hold', does: 'Press the button that has keyboard focus', instead: 'Enter' },
  { gesture: 'Point up, hold', does: 'Ask. On a stock page: “tell me about this one”', instead: 'A key or the Ask button' },
]
