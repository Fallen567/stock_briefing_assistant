import type { Page } from '@playwright/test'

export type MicMode = 'ok' | 'denied' | 'missing'

export interface FakeVoiceOptions {
  /** `unsupported` removes SpeechRecognition entirely (Firefox, Safari). */
  recognition?: 'present' | 'unsupported'
  mic?: MicMode
  /** Loudness of the fake microphone, 0 to 1 (the ring follows it). */
  loudness?: number
}

export interface VoiceLog {
  recognitions: { started: boolean; aborted: boolean; lang: string }[]
  opened: number
  tracksStopped: number
  tracksOpened: number
}

/**
 * Replace the browser's speech recogniser and microphone with scripted ones (headless Chrome has neither a real
 * mic nor a speech service). `window.__say(text, final)` plays the part of the speech service; `window.__voice` records
 * what was opened and whether it was let go again, so a test can check the microphone is released.
 */
export async function installFakeVoice(page: Page, options: FakeVoiceOptions = {}) {
  await page.addInitScript((opts) => {
    const log = { recognitions: [] as { started: boolean; aborted: boolean; lang: string }[], opened: 0, tracksStopped: 0, tracksOpened: 0 }
    ;(window as unknown as { __voice: unknown }).__voice = log
    const w = window as unknown as Record<string, unknown>
    if (opts.recognition === 'unsupported') {
      Object.defineProperty(window, 'SpeechRecognition', { value: undefined, configurable: true })
      Object.defineProperty(window, 'webkitSpeechRecognition', { value: undefined, configurable: true })
    } else {
      const started: FakeRec[] = [] // the latest one started is the one "listening"
      class FakeRec {
        lang = ''
        continuous = true
        interimResults = false
        maxAlternatives = 0
        onstart: (() => void) | null = null
        onresult: ((e: unknown) => void) | null = null
        onerror: ((e: { error: string }) => void) | null = null
        onend: (() => void) | null = null
        entry = { started: false, aborted: false, lang: '' }
        constructor() {
          log.recognitions.push(this.entry)
        }
        start() {
          this.entry.started = true
          this.entry.lang = this.lang
          started.push(this)
          setTimeout(() => this.onstart?.(), 30)
        }
        stop() {
          setTimeout(() => this.onend?.(), 30)
        }
        abort() {
          this.entry.aborted = true
        }
      }
      w.SpeechRecognition = FakeRec
      w.webkitSpeechRecognition = FakeRec
      w.__say = (text: string, final = true) => started[started.length - 1]?.onresult?.({ resultIndex: 0, results: [{ isFinal: final, 0: { transcript: text }, length: 1 }] })
      w.__speechError = (code: string) => started[started.length - 1]?.onerror?.({ error: code })
    }
    const md = navigator.mediaDevices ?? ({} as MediaDevices)
    Object.defineProperty(navigator, 'mediaDevices', { value: md, configurable: true })
    md.getUserMedia = async () => {
      log.opened += 1
      if (opts.mic === 'denied') throw new DOMException('Permission denied', 'NotAllowedError')
      if (opts.mic === 'missing') throw new DOMException('Requested device not found', 'NotFoundError')
      const ctx = new AudioContext()
      const dest = ctx.createMediaStreamDestination()
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      gain.gain.value = opts.loudness ?? 0.35
      osc.frequency.value = 220
      osc.connect(gain).connect(dest)
      osc.start()
      const stream = dest.stream
      for (const t of stream.getTracks()) {
        log.tracksOpened += 1
        const stop = t.stop.bind(t)
        t.stop = () => {
          log.tracksStopped += 1
          stop()
        }
      }
      return stream
    }
  }, options)
}

export const voiceLog = (page: Page) => page.evaluate(() => (window as unknown as { __voice: VoiceLog }).__voice)
export const say = (page: Page, text: string, final = true) =>
  page.evaluate(([t, f]) => (window as unknown as { __say: (t: string, f: boolean) => void }).__say(t as string, f as boolean), [text, final] as const)
export const speechError = (page: Page, code: string) =>
  page.evaluate((c) => (window as unknown as { __speechError: (c: string) => void }).__speechError(c), code)
