import type { Page } from '@playwright/test'

export interface FakeVoice {
  name: string
  lang: string
  voiceURI: string
  localService: boolean
  default: boolean
}

export interface FakeSpeechOptions {
  voices?: FakeVoice[]
  /** How long each word takes to "speak". Slow values hold a sentence on screen for screenshots. */
  msPerWord?: number
  /** Accept speak() but never report `start` (a muted or broken audio device). */
  silent?: boolean
  /** Voices arrive this many ms after the page loads (tests "late voices"). */
  voicesAfterMs?: number
}

export const VOICES: FakeVoice[] = [
  { name: 'Microsoft Asad Online (Natural)', lang: 'en-PK', voiceURI: 'asad', localService: false, default: false },
  { name: 'Microsoft Zira', lang: 'en-GB', voiceURI: 'zira', localService: true, default: true },
  { name: 'Alex', lang: 'en-US', voiceURI: 'alex', localService: true, default: false },
]

/**
 * Replace the browser's speech engine with a scripted one (headless Chrome has no reliable voices, and tests
 * must not make real sound). It behaves like the real thing in the ways that matter: start / word boundary /
 * end events arrive later, and cancel() produces a late "interrupted" error for the old utterance.
 * `window.__speech` records what was spoken, so tests can check order and that voices never overlap.
 */
export async function installFakeSpeech(page: Page, options: FakeSpeechOptions = {}) {
  await page.addInitScript((opts) => {
    const all = opts.voices ?? []
    const delay = opts.voicesAfterMs ?? 0
    let voices = delay > 0 ? [] : all
    const listeners = new Set<() => void>()
    const state = { spoken: [] as { text: string; rate: number; voice: string | null }[], overlaps: 0, cancels: 0 }
    ;(window as unknown as { __speech: unknown }).__speech = state
    let current: { u: any; timers: number[] } | null = null // eslint-disable-line @typescript-eslint/no-explicit-any

    class Utterance {
      text: string
      voice: unknown = null
      rate = 1
      lang = ''
      constructor(text: string) {
        this.text = text
      }
    }
    ;(window as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance = Utterance

    const synth = {
      getVoices: () => voices,
      addEventListener: (_t: string, fn: () => void) => listeners.add(fn),
      removeEventListener: (_t: string, fn: () => void) => listeners.delete(fn),
      get speaking() {
        return current !== null
      },
      cancel() {
        state.cancels += 1
        if (!current) return
        const { u, timers } = current
        timers.forEach((t) => clearTimeout(t))
        current = null
        setTimeout(() => u.onerror?.({ error: 'interrupted' }), 5) // real browsers report the old utterance late
      },
      speak(u: any) { // eslint-disable-line @typescript-eslint/no-explicit-any
        if (current) state.overlaps += 1
        state.spoken.push({ text: u.text, rate: u.rate, voice: u.voice ? (u.voice as { name: string }).name : null })
        if (opts.silent) return
        const words = u.text.split(' ')
        const per = (opts.msPerWord ?? 40) / (u.rate || 1)
        const item = { u, timers: [] as number[] }
        current = item
        item.timers.push(
          window.setTimeout(() => {
            u.onstart?.({})
            let offset = 0
            words.forEach((w: string, i: number) => {
              const at = offset
              item.timers.push(window.setTimeout(() => u.onboundary?.({ name: 'word', charIndex: at }), per * i))
              offset += w.length + 1
            })
            item.timers.push(
              window.setTimeout(() => {
                current = null
                u.onend?.({})
              }, per * words.length),
            )
          }, 30),
        )
      },
    }
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true })
    if (delay > 0) {
      setTimeout(() => {
        voices = all
        listeners.forEach((fn) => fn())
      }, delay)
    }
  }, options)
}

export interface SpeechLog {
  spoken: { text: string; rate: number; voice: string | null }[]
  overlaps: number
  cancels: number
}

export const speechLog = (page: Page) => page.evaluate(() => (window as unknown as { __speech: SpeechLog }).__speech)
