/**
 * Reads an Ask answer aloud through the SAME speech engine as the briefing, so the two can never talk over
 * each other (one engine, one voice at a time).
 *
 * - Starting an answer first pauses the briefing if it is playing (or stops it if it is still loading). It
 *   is never resumed behind the user's back: pressing Play does that.
 * - One utterance per sentence, in order. SESSION TOKEN: callbacks of an older answer are ignored, because
 *   browsers report a cancelled utterance late.
 * - Honest status: "speaking" only after the browser's `start` event. If nothing starts, a watchdog says so
 *   and the answer is still on screen as text.
 * - It never speaks on its own: `speak()` is called only after the user asked something.
 */
import type { PlayerState } from '@/lib/briefingPlayer'
import type { SpeechEngine } from '@/lib/speech'

export type SpeakerStatus = 'idle' | 'starting' | 'speaking' | 'error'

export interface SpeakerState {
  status: SpeakerStatus
  /** Index of the sentence being read (for the highlight). */
  index: number
  note: string | null
  /** True when starting this answer paused the briefing. */
  pausedBriefing: boolean
}

/** What the speaker needs from the briefing player (a narrow slice, so tests can fake it). */
export interface BriefingControls {
  getState: () => Pick<PlayerState, 'status' | 'voice' | 'settings'>
  pause: () => void
  stop: () => void
}

const IDLE: SpeakerState = { status: 'idle', index: 0, note: null, pausedBriefing: false }

export class AnswerSpeaker {
  private state: SpeakerState = IDLE
  private listeners = new Set<() => void>()
  private token = 0
  private watchdog: ReturnType<typeof setTimeout> | undefined

  private readonly engine: SpeechEngine
  private readonly briefing: BriefingControls
  private readonly watchdogMs: number

  constructor(engine: SpeechEngine, briefing: BriefingControls, watchdogMs = 4000) {
    this.engine = engine
    this.briefing = briefing
    this.watchdogMs = watchdogMs
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }
  getState = () => this.state
  private set(patch: Partial<SpeakerState>) {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((l) => l())
  }

  get supported() {
    return this.engine.supported
  }

  speak(sentences: string[]) {
    const token = this.newSession(this.state.status !== 'idle')
    if (sentences.length === 0) return
    const { status } = this.briefing.getState()
    let paused = false
    if (status === 'playing' || status === 'starting') {
      this.briefing.pause()
      paused = true
    } else if (status === 'loading') {
      this.briefing.stop()
    }
    if (!this.engine.supported || this.engine.getVoices().length === 0) {
      this.set({ ...IDLE, status: 'error', pausedBriefing: paused, note: 'This browser has no speech voices, so the answer is shown as text only.' })
      return
    }
    this.set({ ...IDLE, status: 'starting', pausedBriefing: paused })
    this.speakAt(sentences, 0, token)
  }

  stop() {
    // Only silence the engine if THIS speaker is using it: the engine is shared with the briefing, and
    // cancelling it would interrupt a briefing that is playing.
    this.newSession(this.state.status !== 'idle')
    if (this.state.status !== 'idle') this.set({ status: 'idle', index: 0, note: null }) // keeps pausedBriefing: it is still paused
  }

  /** The briefing has taken the shared voice: forget this answer WITHOUT cancelling the engine (that would
   *  silence the briefing). Needed because some browsers report a cancelled sentence as a normal `end`. */
  yieldVoice() {
    this.newSession(false)
    if (this.state.status !== 'idle') this.set({ ...IDLE })
  }

  private newSession(silenceEngine: boolean): number {
    this.token += 1
    clearTimeout(this.watchdog)
    if (silenceEngine) this.engine.cancel()
    return this.token
  }

  private speakAt(sentences: string[], index: number, token: number) {
    const { voice, settings } = this.briefing.getState()
    this.set({ index })
    let started = false
    const live =
      <A extends unknown[]>(fn: (...a: A) => void) =>
      (...a: A) => {
        if (token === this.token) fn(...a)
      }
    this.engine.speak(sentences[index], {
      voiceURI: voice?.voiceURI ?? null,
      rate: settings.rate,
      handlers: {
        onStart: live(() => {
          started = true
          clearTimeout(this.watchdog)
          this.set({ status: 'speaking', note: null })
        }),
        onBoundary: live(() => undefined),
        onEnd: live(() => {
          clearTimeout(this.watchdog)
          if (index + 1 < sentences.length) this.speakAt(sentences, index + 1, token)
          else this.set({ status: 'idle', index: 0 })
        }),
        onError: live((code: string) => {
          clearTimeout(this.watchdog)
          // Another voice (the briefing, another tab) took the engine: not an error, the answer is on screen.
          if (code === 'canceled' || code === 'interrupted') return this.set({ status: 'idle', index: 0 })
          this.set({ status: 'error', note: `The answer could not be read aloud (${code}). It is shown as text.` })
        }),
      },
    })
    clearTimeout(this.watchdog)
    this.watchdog = setTimeout(() => {
      if (token === this.token && !started) {
        this.newSession(true)
        this.set({ status: 'error', note: 'The browser did not start speaking. Check that your device sound is on. The answer is shown as text.' })
      }
    }, this.watchdogMs)
  }
}
