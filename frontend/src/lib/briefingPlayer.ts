/**
 * The briefing player's brain: no React, no DOM, so it can be tested with a fake speech engine.
 *
 * Rules (PLAN 5d, and the reasons behind each):
 * - One utterance per sentence (Chrome cuts long utterances), spoken strictly one after another.
 * - SESSION TOKEN: every start / skip / pause / stop makes a new token. Each utterance's callbacks carry the
 *   token they were created with and are IGNORED if it is no longer current. Browsers fire `end` / `error`
 *   for a cancelled utterance late; without the token those would skip sentences or restart playback.
 * - Never overlap: we cancel the engine before speaking the next utterance after any user jump.
 * - Honest status: the state is "playing" only after the browser's `start` event. A watchdog turns silence
 *   (no start event) into an explained error, so the screen never claims it is playing with no sound.
 * - Pause is sentence-level (cancel, then speak that sentence again on resume). It is the only approach that
 *   works the same in Chrome, Edge and Android, where native pause/resume is unreliable.
 * - Never autoplays: speech only begins from a user's action (start, play, seek, test).
 * - LANGUAGE FOLLOWS THE VOICE: an Urdu voice (ur-PK) gets the Urdu briefing, any other voice the English one.
 *   The transcript and the voice always use the same sentences. If the Urdu wording cannot be had, we say so
 *   and stay silent: an Urdu voice is never made to read English text.
 */
import { learn, period } from './learning'
import type { Briefing, BriefingLang } from '@/lib/api'
import { errorMessage } from '@/lib/api'
import { DEFAULT_SETTINGS, type BriefingSettings } from '@/lib/briefingSettings'
import { briefingLanguage, chooseVoice, type SpeakHandlers, type SpeechEngine, type VoiceInfo } from '@/lib/speech'

export type PlayerStatus = 'idle' | 'loading' | 'starting' | 'playing' | 'paused' | 'ended' | 'error'
export type PlayerErrorKind = 'load' | 'no-voices' | 'blocked' | 'speech' | 'no-sound' | 'unsupported' | 'translation'

export interface PlayerError {
  kind: PlayerErrorKind
  /** What happened, why, and what to do (PLAN 5b: clear error messages). */
  message: string
}

export interface PlayerState {
  open: boolean
  status: PlayerStatus
  brief: Briefing | null
  index: number
  /** Character position inside the current sentence's SPOKEN text, when the browser reports word boundaries. */
  charIndex: number | null
  /** True only while the browser is really producing speech for the current sentence. */
  speaking: boolean
  error: PlayerError | null
  note: string | null
  settings: BriefingSettings
  voices: VoiceInfo[]
  voice: VoiceInfo | null
  testing: boolean
}

export interface PlayerDeps {
  engine: SpeechEngine
  fetchBriefing: (length: BriefingSettings['length'], lang: BriefingLang) => Promise<Briefing>
  settings?: BriefingSettings
  saveSettings?: (s: BriefingSettings) => void
  /** How long to wait for the first `start` event before reporting "no sound". */
  watchdogMs?: number
  /** How long to wait for voices to appear before reporting "no voices". */
  voiceWaitMs?: number
}

const TEST_SENTENCE: Record<BriefingLang, string> = {
  en: 'This is how the briefing will sound. Information only, not investment advice.',
  ur: 'بریفنگ اس آواز میں ایسے سنائی دے گی۔ صرف معلومات، سرمایہ کاری کا مشورہ نہیں۔',
}

/** Letters of the Arabic script, which Urdu is written in. */
const URDU_SCRIPT = /[\u0600-\u06FF]/

const langOf = (b: Briefing): BriefingLang => b.lang ?? 'en'

const TRANSLATION_MISSING =
  'The Urdu version of today’s briefing is not available right now, so it was not read out in English with the Urdu voice. ' +
  'Press play to try again, or choose an English voice in Settings to hear it in English.'

/** Did the server really send the language we asked for? An Urdu request must come back in Urdu script. */
function languageProblem(brief: Briefing, lang: BriefingLang): string | null {
  if (langOf(brief) !== lang) return lang === 'ur' ? TRANSLATION_MISSING : 'The briefing came back in the wrong language. Press play to try again.'
  if (lang === 'ur' && brief.sentences.length > 0 && !brief.sentences.some((s) => URDU_SCRIPT.test(s.text))) return TRANSLATION_MISSING
  return null
}

interface StartOptions {
  /** Begin at the start of this section (used when switching language: sentence numbers differ between languages). */
  section?: BriefingSection['id']
  /** Load the briefing but do not speak: wait in this state (switching language while paused or finished). */
  hold?: 'paused' | 'idle'
}
type BriefingSection = Briefing['sections'][number]

export class BriefingPlayer {
  private awaitingStart = false
  private state: PlayerState
  private listeners = new Set<() => void>()
  private token = 0
  private watchdog: number | undefined
  private voiceWaiters: (() => void)[] = []
  private stopVoices: (() => void) | null = null
  private readonly deps: Required<Pick<PlayerDeps, 'engine' | 'fetchBriefing'>> & PlayerDeps
  private readonly watchdogMs: number
  private readonly voiceWaitMs: number

  constructor(deps: PlayerDeps) {
    this.deps = deps
    this.watchdogMs = deps.watchdogMs ?? 5000
    this.voiceWaitMs = deps.voiceWaitMs ?? 1500
    const settings = deps.settings ?? DEFAULT_SETTINGS
    const voices = deps.engine.getVoices()
    this.state = {
      open: false, status: 'idle', brief: null, index: 0, charIndex: null, speaking: false, error: null, note: null,
      settings, voices, voice: chooseVoice(voices, settings.voiceURI), testing: false,
    }
  }

  // ------------------------------------------------------------------ store plumbing (useSyncExternalStore)
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }
  getState = () => this.state
  private set(patch: Partial<PlayerState>) {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((l) => l())
  }

  /** Start listening for voices (they arrive late). Returns the cleanup. */
  attach(): () => void {
    this.refreshVoices()
    this.stopVoices = this.deps.engine.onVoicesChanged(() => this.refreshVoices())
    const onHide = () => this.stop()
    window.addEventListener('pagehide', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      this.stopVoices?.()
      this.stopVoices = null
      this.stop() // leaving the page or app: never leave a voice talking
    }
  }

  private refreshVoices() {
    const voices = this.deps.engine.getVoices()
    const voice = chooseVoice(voices, this.state.settings.voiceURI)
    const same = voices.length === this.state.voices.length && voice?.voiceURI === this.state.voice?.voiceURI
    if (same) return
    const langBefore = this.wantedLang()
    const patch: Partial<PlayerState> = { voices, voice }
    if (voices.length > 0 && this.state.error?.kind === 'no-voices') {
      patch.error = null
      patch.status = 'idle'
      patch.note = 'A voice is now available. Press play to listen.'
    }
    this.set(patch)
    if (voices.length > 0) this.voiceWaiters.splice(0).forEach((resolve) => resolve())
    // The voice in use changed language (for example the saved Urdu voice was removed): fetch the matching text.
    if (this.wantedLang() !== langBefore) this.relanguage()
  }

  // ------------------------------------------------------------------ public actions
  /** The Play button / B key. Does the sensible thing for the current state. */
  play() {
    const { status, brief, index } = this.state
    if (status === 'loading') return
    if (status === 'playing' || status === 'starting') return this.pause()
    if (status === 'paused') return this.resume()
    // A finished briefing is fetched again: prices may have changed since.
    if (brief && (status === 'error' || status === 'idle')) return void this.beginAt(index)
    void this.start()
  }

  /** Fetch a fresh briefing, in the language of the chosen voice, and begin speaking it from sentence `from`. */
  async start(from = 0, opts: StartOptions = {}) {
    const token = this.newSession()
    const lang = this.wantedLang()
    this.set({ open: true, status: 'loading', error: null, note: null, speaking: false, charIndex: null, testing: false })
    let brief: Briefing
    try {
      brief = await this.deps.fetchBriefing(this.state.settings.length, lang)
    } catch (err) {
      if (token !== this.token) return
      this.set({ status: 'error', error: { kind: 'load', message: `The briefing could not be loaded. ${errorMessage(err)}` } })
      return
    }
    if (token !== this.token) return
    const problem = languageProblem(brief, lang)
    if (problem) {
      // Never show or speak the wrong language: drop it and explain.
      this.set({ status: 'error', brief: null, index: 0, error: { kind: lang === 'ur' ? 'translation' : 'load', message: problem } })
      return
    }
    const sectionFirst = opts.section ? brief.sections.find((s) => s.id === opts.section)?.first : undefined
    const at = sectionFirst ?? from
    this.set({ brief, index: Math.min(Math.max(at, 0), Math.max(brief.sentences.length - 1, 0)) })
    if (opts.hold) {
      this.set({ status: opts.hold })
      return
    }
    this.awaitingStart = true
    await this.speakFrom(token)
  }

  pause() {
    if (this.state.status !== 'playing' && this.state.status !== 'starting') return
    this.newSession()
    this.set({ status: 'paused', speaking: false, charIndex: null })
  }

  resume() {
    if (this.state.status !== 'paused') return
    void this.beginAt(this.state.index)
  }

  /** Stop, forget the briefing and hide the player. */
  stop() {
    this.newSession()
    this.set({ open: false, status: 'idle', brief: null, index: 0, charIndex: null, speaking: false, error: null, note: null, testing: false })
  }

  replay() {
    if (this.state.brief && this.state.status !== 'ended') void this.beginAt(0)
    else void this.start()
  }

  /** Clicking a sentence in the transcript: start there. */
  seek(index: number) {
    const { brief } = this.state
    if (!brief || index < 0 || index >= brief.sentences.length) return
    void this.beginAt(index)
  }

  nextSection() {
    const target = this.sectionStart(+1)
    if (target !== null) this.jump(target)
  }

  /** Back to the start of this section, or of the one before if you are already at its start. */
  prevSection() {
    const target = this.sectionStart(-1)
    if (target !== null) this.jump(target)
  }

  setRate(rate: number) {
    this.updateSettings({ rate })
    if (this.isSounding()) void this.beginAt(this.state.index) // Chrome ignores rate changes mid-sentence
  }

  setVoice(voiceURI: string | null) {
    const langBefore = this.wantedLang()
    this.updateSettings({ voiceURI })
    this.set({ voice: chooseVoice(this.state.voices, voiceURI) })
    if (this.wantedLang() !== langBefore) return this.relanguage()
    if (this.isSounding()) void this.beginAt(this.state.index)
  }

  /** The language the briefing must be in for the voice now chosen. */
  wantedLang(): BriefingLang {
    return briefingLanguage(this.state.voice)
  }

  setLength(length: BriefingSettings['length']) {
    this.updateSettings({ length })
  }

  /** "Test voice": speaks one short fixed sentence with the chosen voice and speed. */
  test() {
    if (this.isSounding()) this.pause()
    // The new session drops a briefing that is still loading, so don't leave the player waiting for it.
    if (this.state.status === 'loading') this.set({ status: 'idle' })
    const token = this.newSession()
    if (!this.deps.engine.supported || this.deps.engine.getVoices().length === 0) {
      this.set({ testing: false, note: 'This browser has no speech voices, so the test cannot play. The briefing can still be read as text.' })
      return
    }
    this.set({ testing: true, note: null })
    let started = false
    this.speakUtterance(TEST_SENTENCE[this.wantedLang()], token, {
      onStart: () => {
        started = true
        window.clearTimeout(this.watchdog)
      },
      onEnd: () => this.set({ testing: false }),
      onError: () => this.set({ testing: false, note: 'The voice could not be played. Try another voice.' }),
      onBoundary: () => {},
    })
    this.armWatchdog(token, () => !started, () => this.set({ testing: false, note: 'The voice did not start. Try another voice.' }))
  }

  // ------------------------------------------------------------------ internals
  private isSounding() {
    return this.state.status === 'playing' || this.state.status === 'starting'
  }

  private updateSettings(patch: Partial<BriefingSettings>) {
    const settings = { ...this.state.settings, ...patch }
    this.set({ settings })
    this.deps.saveSettings?.(settings)
  }

  /** Invalidate everything in flight: old callbacks, timers, and any sound still playing. */
  private newSession(): number {
    this.token += 1
    window.clearTimeout(this.watchdog)
    this.deps.engine.cancel()
    return this.token
  }

  private sectionStart(direction: 1 | -1): number | null {
    const { brief, index } = this.state
    if (!brief || brief.sections.length === 0) return null
    const at = brief.sections.findIndex((s) => index >= s.first && index < s.first + s.count)
    if (at < 0) return null
    if (direction === 1) return at + 1 < brief.sections.length ? brief.sections[at + 1].first : null
    if (index > brief.sections[at].first) return brief.sections[at].first
    return at > 0 ? brief.sections[at - 1].first : brief.sections[at].first
  }

  /** The id of the section that holds sentence `index` of the loaded briefing. */
  private sectionIdAt(index: number): BriefingSection['id'] | undefined {
    return this.state.brief?.sections.find((s) => index >= s.first && index < s.first + s.count)?.id
  }

  /**
   * The voice changed language (English <-> Urdu). The loaded sentences are in the old language, so fetch them
   * again in the new one and carry on from the same SECTION (the two languages can have different sentence
   * counts). Playing keeps playing, paused stays paused, finished waits for Play.
   */
  private relanguage() {
    const { brief, index, status } = this.state
    if (status === 'loading') return void this.start()
    if (!brief) {
      // A failed Urdu attempt is not worth showing once the user picked an English voice.
      if (this.state.error?.kind === 'translation') this.set({ status: 'idle', error: null })
      return
    }
    const section = this.sectionIdAt(index)
    if (this.isSounding()) return void this.start(0, { section })
    if (status === 'paused') return void this.start(0, { section, hold: 'paused' })
    void this.start(0, { hold: 'idle' }) // idle, ended or error: show the new language, play from the top
  }

  /** Move while playing (speak there), while paused (stay paused, just move), otherwise start there. */
  private jump(index: number) {
    if (this.state.status === 'paused') this.set({ index, charIndex: null })
    else void this.beginAt(index)
  }

  private async beginAt(index: number) {
    const token = this.newSession()
    this.set({ index, status: 'starting', charIndex: null, speaking: false, error: null, note: null, testing: false })
    await this.speakFrom(token)
  }

  /** Check the engine and voices, then speak the current sentence. */
  private async speakFrom(token: number) {
    if (!this.deps.engine.supported) {
      this.set({ status: 'error', speaking: false, error: {
        kind: 'unsupported',
        message: 'This browser cannot read aloud. The briefing is shown as text below. Chrome and Edge can read it out loud.' } })
      return
    }
    if (this.state.voices.length === 0) this.refreshVoices()
    if (this.state.voices.length === 0 && !(await this.waitForVoices())) {
      if (token !== this.token) return
      this.set({ status: 'error', speaking: false, error: {
        kind: 'no-voices',
        message: 'No speech voices were found in this browser, so the briefing cannot be read aloud. You can read it below, or install a voice in your system settings and try again.' } })
      return
    }
    if (token !== this.token) return
    // The voice that will speak may only be known now (voices load late). If the sentences are in the other
    // language, fetch the right ones first: an Urdu voice never reads English text, and the reverse.
    const { brief, index } = this.state
    if (brief && langOf(brief) !== this.wantedLang()) return void this.start(0, { section: this.sectionIdAt(index) })
    this.speakCurrent(token)
  }

  private waitForVoices(): Promise<boolean> {
    return new Promise((resolve) => {
      let done = false
      const finish = (ok: boolean) => {
        if (done) return
        done = true
        window.clearTimeout(timer)
        resolve(ok)
      }
      const timer = window.setTimeout(() => finish(this.deps.engine.getVoices().length > 0), this.voiceWaitMs)
      this.voiceWaiters.push(() => finish(true))
    })
  }

  private speakCurrent(token: number) {
    const { brief, index } = this.state
    const sentence = brief?.sentences[index]
    if (!brief || !sentence) return
    if (this.state.status !== 'playing') this.set({ status: 'starting' })
    this.set({ speaking: false, charIndex: null })
    let started = false
    let finished = false
    this.speakUtterance(sentence.speech, token, {
      onStart: () => {
        started = true
        window.clearTimeout(this.watchdog)
        if (this.awaitingStart) {
          this.awaitingStart = false
          learn('time', period())
        }
        this.set({ status: 'playing', speaking: true, error: null })
      },
      onBoundary: (charIndex) => this.set({ charIndex }),
      onEnd: () => {
        if (finished) return
        finished = true
        window.clearTimeout(this.watchdog)
        if (index + 1 < brief.sentences.length) {
          this.set({ index: index + 1, charIndex: null, speaking: false })
          this.speakCurrent(token)
        } else {
          learn('duration', 'complete')
          this.set({ status: 'ended', speaking: false, charIndex: null })
        }
      },
      onError: (code) => {
        if (finished) return
        finished = true
        window.clearTimeout(this.watchdog)
        this.failWith(code)
      },
    })
    this.armWatchdog(token, () => !started, () => {
      this.newSession()
      this.set({ status: 'error', speaking: false, error: {
        kind: 'no-sound',
        message: 'The browser did not start speaking. Check that your device sound is on and not muted, then press play. You can read the briefing below.' } })
    })
  }

  /** speak() with every callback guarded by the session token. */
  private speakUtterance(text: string, token: number, h: SpeakHandlers) {
    const live = <A extends unknown[]>(fn: (...a: A) => void) => (...a: A) => {
      if (token === this.token) fn(...a) // late events from a cancelled session are dropped here
    }
    this.deps.engine.speak(text, {
      voiceURI: this.state.voice?.voiceURI ?? null,
      rate: this.state.settings.rate,
      handlers: { onStart: live(h.onStart), onEnd: live(h.onEnd), onError: live(h.onError), onBoundary: live(h.onBoundary) },
    })
  }

  private armWatchdog(token: number, silent: () => boolean, fire: () => void) {
    window.clearTimeout(this.watchdog)
    this.watchdog = window.setTimeout(() => {
      if (token === this.token && silent()) fire()
    }, this.watchdogMs)
  }

  private failWith(code: string) {
    if (code === 'canceled' || code === 'interrupted') {
      // Someone else (another tab, the system) took the voice: treat as a pause the user can resume.
      this.set({ status: 'paused', speaking: false, charIndex: null })
      return
    }
    const blocked = code === 'not-allowed'
    this.set({
      status: 'error', speaking: false,
      error: blocked
        ? { kind: 'blocked', message: 'The browser blocked sound for this page. Press play again to allow it, or read the briefing below.' }
        : { kind: 'speech', message: `The voice stopped because of a speech error (${code}). Try another voice in Settings, or read the briefing below.` },
    })
  }
}
