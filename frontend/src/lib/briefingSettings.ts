/** Briefing preferences (voice, speed, length) and "intro seen", remembered in the browser. Storage can fail
 * (private windows, blocked cookies): every access is wrapped, and the app then just forgets between visits. */

export type BriefingLength = 'short' | 'standard' | 'detailed'
export const LENGTHS: { value: BriefingLength; label: string; hint: string }[] = [
  { value: 'short', label: 'Short', hint: 'about 30 seconds' },
  { value: 'standard', label: 'Standard', hint: 'about 1 to 1.5 minutes' },
  { value: 'detailed', label: 'Detailed', hint: 'about 2 minutes' },
]
export const RATES = [0.75, 1, 1.25, 1.5] as const

export interface BriefingSettings {
  voiceURI: string | null
  rate: number
  length: BriefingLength
}

export const DEFAULT_SETTINGS: BriefingSettings = { voiceURI: null, rate: 1, length: 'standard' }
const SETTINGS_KEY = 'briefing.settings'
export const INTRO_KEY = 'intro.done'

const memory = new Map<string, string>() // used when localStorage is unavailable

export function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return memory.get(key) ?? null
  }
}

export function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    memory.set(key, value)
  }
}

export function loadSettings(): BriefingSettings {
  try {
    const raw = JSON.parse(readStored(SETTINGS_KEY) ?? 'null') as Partial<BriefingSettings> | null
    if (!raw || typeof raw !== 'object') return DEFAULT_SETTINGS
    return {
      voiceURI: typeof raw.voiceURI === 'string' ? raw.voiceURI : null,
      rate: RATES.includes(raw.rate as (typeof RATES)[number]) ? (raw.rate as number) : 1,
      length: LENGTHS.some((l) => l.value === raw.length) ? (raw.length as BriefingLength) : 'standard',
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

export function saveSettings(s: BriefingSettings): void {
  writeStored(SETTINGS_KEY, JSON.stringify(s))
}

export const introSeen = () => readStored(INTRO_KEY) === '1'
export const markIntroSeen = () => writeStored(INTRO_KEY, '1')
