/**
 * Small hand-drawn ASCII scenes for the app's quiet moments (PLAN phase 12): empty states, "nothing unusual",
 * page not found, offline. Original drawings for this app. Each has a plain description, used as the text
 * alternative where the scene carries meaning (most are decorative and sit next to a heading that says it all).
 *
 * Rules: at most 30 columns (fits a 320 px phone at 9 px), no words inside the art (the heading says it), and never
 * used inside a chart or next to a number it could be confused with.
 */
export interface Scene {
  lines: string[]
  description: string
}

export const SCENES = {
  /** "Nothing unusual": a sun rising over a calm sea. */
  calm: {
    description: 'A sun rising over a calm sea.',
    lines: [
      '         \\   |   /',
      "       '.  .---.  .'",
      '    ---- (       ) ----',
      '  ~~~~~~~~~~~~~~~~~~~~~~~~~',
      '    ~~~~~~~~~~~~~~~~~~~~~',
    ],
  },
  /** No notices: an empty week on a calendar. */
  calendar: {
    description: 'An empty calendar page.',
    lines: [
      '  .-----------------------.',
      '  |  M   T   W   T   F    |',
      '  |-----------------------|',
      '  |  .   .   .   .   .    |',
      '  |  .   .   .   .   .    |',
      "  '-----------------------'",
    ],
  },
  /** No headlines: a folded newspaper. */
  newspaper: {
    description: 'A folded newspaper.',
    lines: [
      '   ____________________',
      '  | ~~~~~~~~~~~~~~~~~~ |\\',
      '  | ================== ||',
      '  | ~~~~~~~   ~~~~~~~~ ||',
      '  | ~~~~~~~   ~~~~~~~~ ||',
      '  |____________________|/',
    ],
  },
  /** No holdings yet: an open, empty box. */
  emptyBox: {
    description: 'An open, empty box.',
    lines: [
      '    \\               /',
      '     \\_____________/',
      '     |             |',
      '     |             |',
      '     |_____________|',
    ],
  },
  /** Page not found: a chart line that wandered off. */
  lost: {
    description: 'A chart line wandering off the page.',
    lines: [
      '                      ?',
      '            /\\      _/',
      '      /\\  _/  \\    /',
      '  ___/  \\/     \\__/',
    ],
  },
  /** Offline: a cable pulled out of its socket. */
  unplugged: {
    description: 'A cable unplugged from its socket.',
    lines: [
      '   .----.            .----.',
      "   |    |===-    -===|    |",
      "   '----'            '----'",
    ],
  },
} as const satisfies Record<string, Scene>

export type SceneName = keyof typeof SCENES
