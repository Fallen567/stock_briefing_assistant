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
export type MotionPref = 'device' | 'reduced'
export type Sensitivity = 'low' | 'normal' | 'high'
export type ChartStyle = 'line' | 'candles'

export interface AppSettings {
  textSize: TextSize
  contrast: boolean
  motion: MotionPref
  sensitivity: Sensitivity
  chartStyle: ChartStyle
  sonify: boolean
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  textSize: 100,
  contrast: false,
  motion: 'device',
  sensitivity: 'normal',
  chartStyle: 'line',
  sonify: true,
}

export const SETTINGS_KEY = 'app.settings'

export const SENSITIVITIES: { value: Sensitivity; label: string; hint: string }[] = [
  { value: 'low', label: 'Low', hint: 'Only large unusual moves (2.5 times the typical daily move)' },
  { value: 'normal', label: 'Normal', hint: 'Unusual moves (2 times the typical daily move)' },
  { value: 'high', label: 'High', hint: 'Smaller unusual moves too (1.5 times the typical daily move)' },
]

/** Reads whatever is stored and keeps only valid values, so a hand-edited or old value can never break the app. */
export function parseSettings(raw: string | null): AppSettings {
  try {
    const o = JSON.parse(raw ?? 'null') as Partial<Record<keyof AppSettings, unknown>> | null
    if (!o || typeof o !== 'object') return DEFAULT_APP_SETTINGS
    const d = DEFAULT_APP_SETTINGS
    return {
      textSize: TEXT_SIZES.includes(o.textSize as TextSize) ? (o.textSize as TextSize) : d.textSize,
      contrast: typeof o.contrast === 'boolean' ? o.contrast : d.contrast,
      motion: o.motion === 'reduced' || o.motion === 'device' ? o.motion : d.motion,
      sensitivity: o.sensitivity === 'low' || o.sensitivity === 'normal' || o.sensitivity === 'high' ? o.sensitivity : d.sensitivity,
      chartStyle: o.chartStyle === 'candles' || o.chartStyle === 'line' ? o.chartStyle : d.chartStyle,
      sonify: typeof o.sonify === 'boolean' ? o.sonify : d.sonify,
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
