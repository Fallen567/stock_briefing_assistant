/**
 * The app's look-and-behaviour settings (PLAN 5d): text size, high contrast, motion, how sensitive "needs attention"
 * is, chart style, and the "Hear trend" switch. One small store that every screen can read and that is remembered
 * between visits.
 *
 * - Storage can be blocked (private windows, strict cookie settings): every read and write goes through
 *   readStored / writeStored, which fall back to memory, so nothing throws and the app simply forgets later.
 * - Text size and high contrast are written onto <html> as data attributes (CSS does the rest), so the choice
 *   applies to every screen at once. index.html applies the saved choice before the first paint.
 */
import { readStored, writeStored } from '@/lib/briefingSettings'

export const TEXT_SIZES = [100, 115, 130] as const
export type TextSize = (typeof TEXT_SIZES)[number]
export type MotionPref = 'device' | 'full' | 'reduced' | 'off'
export type Sensitivity = 'low' | 'normal' | 'high'
export type ChartStyle = 'line' | 'candles'
/** How much decoration: none, the quiet ASCII touches, or animated ASCII scenes (ascii-magic-art). Never in data views. */
export type ArtStyle = 'off' | 'calm' | 'expressive'
/** Characters the animated scenes are redrawn in ('original' keeps each scene's own). */
export type ArtLook = 'original' | 'dots' | 'ascii' | 'binary'
/**
 * The main way this person controls the app, so they don't have to switch it on every visit (Nielsen #7 flexibility and
 * efficiency; WCAG 2.1 "adaptable"). 'voice': Ask starts listening as soon as it opens. 'gestures': the camera starts when
 * the app opens. 'handsfree': both. 'standard': nothing starts by itself.
 */
export type InputMode = 'standard' | 'voice' | 'gestures' | 'handsfree'
/**
 * The page background behind the cards (PLAN phase A). Cards stay solid, so the numbers keep their contrast; a dimming
 * layer sits between the picture and the page. 'scene-*' are animated ascii-magic-art wallpapers; 'photo' is the user's own.
 */
export const BACKGROUNDS = ['none', 'dawn', 'ocean', 'forest', 'dusk', 'scene-lights', 'scene-sea', 'scene-stars', 'wind', 'water', 'photo'] as const
export type Background = (typeof BACKGROUNDS)[number]

export interface AppSettings {
  textSize: TextSize
  contrast: boolean
  motion: MotionPref
  chrome: 'rich' | 'compact'
  field: boolean
  sculpture: boolean
  pixels: boolean
  choreography: boolean
  ambient: boolean
  tickers: boolean
  transitions: boolean
  accents: boolean
  briefingExtras: boolean
  showBackground: boolean
  reviewVoice: boolean
  sensitivity: Sensitivity
  chartStyle: ChartStyle
  sonify: boolean
  depth: 'Beginner' | 'Standard' | 'Advanced'
  art: ArtStyle
  artLook: ArtLook
  inputMode: InputMode
  background: Background
  /** Animated wallpapers move (true) or hold one still frame (false). Reduced motion always holds them still. */
  backgroundMotion: boolean
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  textSize: 100,
  contrast: false,
  motion: 'device',
  chrome: 'rich',
  field: true, sculpture: true, pixels: true, choreography: true, ambient: true, tickers: true, transitions: true,
  accents: true, briefingExtras: true, showBackground: true, reviewVoice: false,
  sensitivity: 'normal',
  chartStyle: 'line',
  sonify: true,
  depth: 'Standard',
  art: 'calm',
  artLook: 'original',
  inputMode: 'standard',
  background: 'none',
  backgroundMotion: true,
}

export const SETTINGS_KEY = 'app.settings'

export const SENSITIVITIES: { value: Sensitivity; label: string; hint: string }[] = [
  { value: 'low', label: 'Low', hint: 'Only large unusual moves (2.5 times the typical daily move)' },
  { value: 'normal', label: 'Normal', hint: 'Unusual moves (2 times the typical daily move)' },
  { value: 'high', label: 'High', hint: 'Smaller unusual moves too (1.5 times the typical daily move)' },
]

const ARTLOOKS: ArtLook[] = ['original', 'dots', 'ascii', 'binary']
const INPUT_MODES: InputMode[] = ['standard', 'voice', 'gestures', 'handsfree']

/** Does this mode start listening as soon as Ask opens? */
export const voiceFirst = (m: InputMode) => m === 'voice' || m === 'handsfree'
/** Does this mode switch the camera on when the app opens? */
export const gesturesOnStart = (m: InputMode) => m === 'gestures' || m === 'handsfree'

/** Reads whatever is stored and keeps only valid values, so a hand-edited or old value can never break the app. */
export function parseSettings(raw: string | null): AppSettings {
  try {
    const o = JSON.parse(raw ?? 'null') as Partial<Record<keyof AppSettings, unknown>> | null
    if (!o || typeof o !== 'object') return DEFAULT_APP_SETTINGS
    const d = DEFAULT_APP_SETTINGS
    return {
      textSize: TEXT_SIZES.includes(o.textSize as TextSize) ? (o.textSize as TextSize) : d.textSize,
      contrast: typeof o.contrast === 'boolean' ? o.contrast : d.contrast,
      chrome: o.chrome === 'compact' ? 'compact' : 'rich',
      field: o.field !== false, sculpture: o.sculpture !== false,
      pixels: o.pixels !== false, choreography: o.choreography !== false,
      ambient: o.ambient !== false, tickers: o.tickers !== false, transitions: o.transitions !== false,
      accents: o.accents !== false, briefingExtras: o.briefingExtras !== false,
      showBackground: o.showBackground !== false, reviewVoice: o.reviewVoice === true,
      motion: o.motion === 'full' || o.motion === 'off' || o.motion === 'reduced' || o.motion === 'device' ? o.motion : d.motion,
      sensitivity: o.sensitivity === 'low' || o.sensitivity === 'normal' || o.sensitivity === 'high' ? o.sensitivity : d.sensitivity,
      chartStyle: o.chartStyle === 'candles' || o.chartStyle === 'line' ? o.chartStyle : d.chartStyle,
      sonify: typeof o.sonify === 'boolean' ? o.sonify : d.sonify,
      depth: o.depth === 'Beginner' || o.depth === 'Advanced' ? o.depth : d.depth,
      art: o.art === 'off' || o.art === 'calm' || o.art === 'expressive' ? o.art : d.art,
      artLook: ARTLOOKS.includes(o.artLook as ArtLook) ? (o.artLook as ArtLook) : d.artLook,
      inputMode: INPUT_MODES.includes(o.inputMode as InputMode) ? (o.inputMode as InputMode) : d.inputMode,
      background: BACKGROUNDS.includes(o.background as Background) ? (o.background as Background) : d.background,
      backgroundMotion: typeof o.backgroundMotion === 'boolean' ? o.backgroundMotion : d.backgroundMotion,
    }
  } catch {
    return DEFAULT_APP_SETTINGS
  }
}

/** Puts the settings onto <html>: CSS reads data-text, data-contrast and data-motion. */
export function applyToDocument(s: AppSettings, root: HTMLElement = document.documentElement): void {
  root.dataset.text = String(s.textSize)
  root.dataset.contrast = s.contrast ? 'more' : 'normal'
  root.dataset.motion = s.motion
  root.dataset.chrome = s.chrome
  root.dataset.wash = String(s.showBackground && s.ambient)
  root.dataset.pixels = String(s.pixels && s.accents)
  root.dataset.transitions = String(s.transitions)
}

let current: AppSettings = parseSettings(readStored(SETTINGS_KEY))
const listeners = new Set<() => void>()
applyToDocument(current)

export const getAppSettings = (): AppSettings => current
export const subscribeAppSettings = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

export function updateAppSettings(patch: Partial<AppSettings>): void {
  current = { ...current, ...patch }
  writeStored(SETTINGS_KEY, JSON.stringify(current))
  applyToDocument(current)
  listeners.forEach((l) => l())
}

export function resetAppSettings(): void {
  current = DEFAULT_APP_SETTINGS
  writeStored(SETTINGS_KEY, JSON.stringify(current))
  applyToDocument(current)
  listeners.forEach((l) => l())
}

/** For tests: forget what was loaded and re-read storage. */
export function reloadAppSettings(): void {
  current = parseSettings(readStored(SETTINGS_KEY))
  applyToDocument(current)
  listeners.forEach((l) => l())
}
