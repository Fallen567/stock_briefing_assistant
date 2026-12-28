/**
 * Voice and typed navigation ("open portfolio", "go home"), decided in the browser, so moving around
 * works even when the data service is slow. The backend knows the same phrases (see services/intents.py)
 * so typed and spoken text always agree. Only whole commands count: "how is my portfolio doing" is a
 * question, not a command.
 */
export interface NavTarget {
  to: string
  label: string
}

const PAGES: Record<string, NavTarget> = {
  home: { to: '/', label: 'Home' },
  market: { to: '/market', label: 'Market' },
  portfolio: { to: '/portfolio', label: 'Portfolio' },
  holdings: { to: '/holdings', label: 'Holdings' },
  settings: { to: '/settings', label: 'Settings' },
}
const ALIASES: Record<string, string> = {
  home: 'home',
  today: 'home',
  start: 'home',
  market: 'market',
  portfolio: 'portfolio',
  holdings: 'holdings',
  holding: 'holdings',
  settings: 'settings',
  setting: 'settings',
  preferences: 'settings',
}
const COMMAND = /^(?:please )?(?:open|go to|goto|show|take me to|navigate to|switch to)(?: me)?(?: the| my)? ?(.*?)(?: page| screen| tab)?$/
const GO_HOME = /^(?:please )?(?:go|take me|back)(?: back)? (?:to )?(?:home|the start)$/

export function normaliseSpeech(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9' -]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function parseNavigation(text: string): NavTarget | null {
  const q = normaliseSpeech(text)
  if (GO_HOME.test(q)) return PAGES.home
  const m = COMMAND.exec(q)
  if (!m) return null
  const target = m[1].trim().replace(/^(?:the|my)\s+/, '')
  const key = ALIASES[target]
  return key ? PAGES[key] : null
}
