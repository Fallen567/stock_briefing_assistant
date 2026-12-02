/**
 * Microphone input for Ask: browser speech recognition plus a live sound level for the ring.
 * No React and no direct browser globals in the logic, so it is tested with fakes.
 *
 * Rules (PLAN 5d, 5c):
 * - The mic NEVER starts by itself: only `start()`, called from a click or key press, opens it.
 * - Everything that was opened is released on stop, error, cancel and dispose: the recogniser is aborted, every
 *   audio track is stopped (the browser's red "recording" dot goes out), the audio context is closed.
 * - SESSION TOKEN: every start/cancel makes a new token. Results or errors that arrive from an older session
 *   are ignored (a browser can deliver them late).
 * - Honest failures, each with what happened, why and what to do: no support, permission denied, no
 *   microphone, no network, nothing heard. Typing always still works.
 * - The browser's speech service may send the audio to the browser maker's servers (Chrome and Edge do).
 *   The Ask sheet says so in plain words.
 */

export interface RecognitionResultLike {
  isFinal: boolean
  0: { transcript: string; confidence?: number }
  length: number
}
export interface RecognitionEventLike {
  resultIndex: number
  results: ArrayLike<RecognitionResultLike>
}
export interface RecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onstart: (() => void) | null
  onresult: ((e: RecognitionEventLike) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}

export type VoiceStatus = 'idle' | 'starting' | 'listening' | 'done' | 'error'
export type VoiceErrorKind = 'unsupported' | 'denied' | 'no-mic' | 'no-network' | 'no-speech' | 'blocked' | 'other'

export interface VoiceError {
  kind: VoiceErrorKind
  message: string
}

export interface VoiceState {
  status: VoiceStatus
  supported: boolean
  /** What has been recognised so far (not final yet). */
  interim: string
  /** The final text, once the browser is sure. */
  final: string | null
  /** 0..1, the loudness of the microphone right now. */
  level: number
  /** True once real input levels are being read (so the ring is honest about what it shows). */
  metering: boolean
  error: VoiceError | null
}

export interface AudioLike {
  getUserMedia?: (c: MediaStreamConstraints) => Promise<MediaStream>
  createContext?: () => AudioContext | null
}

export interface VoiceDeps {
  createRecognition: () => RecognitionLike | null
  audio: AudioLike
  isOnline?: () => boolean
  /** Longest a single question may listen. */
  maxListenMs?: number
  pollMs?: number
}

export const MESSAGES: Record<VoiceErrorKind, string> = {
  unsupported: 'Voice input is not available in this browser. Chrome and Edge support it. You can still type your question.',
  denied:
    'The microphone is blocked for this site. Allow it in your browser’s site settings (the lock icon next to the address), then try again. You can still type.',
  'no-mic': 'No microphone was found. Plug one in or check your system sound settings, then try again. You can still type.',
  'no-network':
    'Voice input needs an internet connection, because your browser sends the audio to its speech service. Check your connection, or type your question.',
  'no-speech': 'Nothing was heard. Check that the right microphone is selected, speak after the ring appears, then try again. Or type your question.',
  blocked: 'The browser’s speech service is blocked on this device (a setting or a policy). You can still type your question.',
  other: 'Voice input stopped unexpectedly. Try again, or type your question.',
}

const SPEECH_ERRORS: Record<string, VoiceErrorKind | 'ignore'> = {
  'not-allowed': 'denied',
  'service-not-allowed': 'blocked',
  'audio-capture': 'no-mic',
  network: 'no-network',
  'no-speech': 'no-speech',
  aborted: 'ignore',
}

type MaybeCtor<T> = (new () => T) | undefined

/** The real browser pieces. Chrome and Edge expose the recogniser as webkitSpeechRecognition. */
export function browserVoiceDeps(): VoiceDeps {
  const w = (typeof window === 'undefined' ? {} : window) as unknown as {
    SpeechRecognition?: MaybeCtor<RecognitionLike>
    webkitSpeechRecognition?: MaybeCtor<RecognitionLike>
    AudioContext?: MaybeCtor<AudioContext>
    webkitAudioContext?: MaybeCtor<AudioContext>
  }
  const Recognition = w.SpeechRecognition ?? w.webkitSpeechRecognition
  const Ctx = w.AudioContext ?? w.webkitAudioContext
  const md = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices
  return {
    createRecognition: () => (Recognition ? new Recognition() : null),
    audio: {
      getUserMedia: md?.getUserMedia ? (c) => md.getUserMedia(c) : undefined,
      createContext: () => (Ctx ? new Ctx() : null),
    },
    isOnline: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
  }
}

/** Is there a speech recogniser in this browser at all? (Checked without creating one.) */
export function voiceSupported(): boolean {
  const w = (typeof window === 'undefined' ? {} : window) as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }
  return !!(w.SpeechRecognition ?? w.webkitSpeechRecognition)
}

const rms = (data: Uint8Array) => {
  let sum = 0
  for (const v of data) sum += ((v - 128) / 128) ** 2
  return Math.sqrt(sum / data.length)
}

export class VoiceInput {
  private state: VoiceState
  private listeners = new Set<() => void>()
  private token = 0
  private rec: RecognitionLike | null = null
  private stream: MediaStream | null = null
  private ctx: AudioContext | null = null
  private poll: ReturnType<typeof setInterval> | undefined
  private limit: ReturnType<typeof setTimeout> | undefined
  private readonly deps: VoiceDeps
  private onFinal: (text: string) => void

  constructor(deps: VoiceDeps, supported: boolean, onFinal: (text: string) => void = () => {}) {
    this.deps = deps
    this.onFinal = onFinal
    this.state = { status: 'idle', supported, interim: '', final: null, level: 0, metering: false, error: null }
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }
  getState = () => this.state
  setOnFinal(fn: (text: string) => void) {
    this.onFinal = fn
  }
  private set(patch: Partial<VoiceState>) {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((l) => l())
  }

  /** Open the microphone and listen for one question. Call only from a user's click or key press. */
  start() {
    if (this.state.status === 'starting' || this.state.status === 'listening') return
    this.release()
    const token = ++this.token
    const rec = this.deps.createRecognition()
    if (!rec) return this.fail(token, 'unsupported')
    if (this.deps.isOnline && !this.deps.isOnline()) return this.fail(token, 'no-network')
    this.set({ status: 'starting', interim: '', final: null, level: 0, metering: false, error: null })
    this.rec = rec
    rec.lang = 'en-PK'
    rec.continuous = false
    rec.interimResults = true
    rec.maxAlternatives = 1
    const live =
      <A extends unknown[]>(fn: (...a: A) => void) =>
      (...a: A) => {
        if (token === this.token) fn(...a) // late events from an older session are dropped here
      }
    rec.onstart = live(() => this.set({ status: 'listening' }))
    rec.onresult = live((e: RecognitionEventLike) => this.onResult(token, e))
    rec.onerror = live((e: { error: string }) => this.onError(token, e.error))
    rec.onend = live(() => this.onEnd(token))
    try {
      rec.start()
    } catch {
      return this.fail(token, 'other')
    }
    this.armLimit(token, this.deps.maxListenMs ?? 15000)
    void this.openMeter(token)
  }

  /** The user pressed stop: take what was heard so far. */
  stop() {
    if (this.state.status !== 'listening' && this.state.status !== 'starting') return
    try {
      this.rec?.stop()
    } catch {
      /* already stopped */
    }
    // Some browsers never send a final result after stop(): finish with the interim text shortly after.
    this.armLimit(this.token, 900)
  }

  /** Close everything without producing an answer (sheet closed, page left). */
  cancel() {
    this.token += 1
    this.release()
    if (this.state.status !== 'idle') this.set({ status: 'idle', interim: '', level: 0, metering: false, error: null })
  }

  dispose() {
    this.token += 1
    this.release()
    this.listeners.clear()
  }

  private armLimit(token: number, ms: number) {
    clearTimeout(this.limit)
    this.limit = setTimeout(() => this.finishWithWhatWeHave(token), ms)
  }

  // ------------------------------------------------------------------ recogniser events
  private onResult(token: number, e: RecognitionEventLike) {
    let interim = ''
    let final = ''
    for (let i = 0; i < e.results.length; i++) {
      const r = e.results[i]
      if (r.isFinal) final += r[0].transcript
      else interim += r[0].transcript
    }
    if (final.trim()) return this.complete(token, final)
    this.set({ interim: interim.trim() })
  }

  private onError(token: number, code: string) {
    const kind = SPEECH_ERRORS[code] ?? 'other'
    if (kind === 'ignore') return
    this.fail(token, kind)
  }

  private onEnd(token: number) {
    if (this.state.status === 'listening' || this.state.status === 'starting') this.finishWithWhatWeHave(token)
  }

  private finishWithWhatWeHave(token: number) {
    if (token !== this.token || (this.state.status !== 'listening' && this.state.status !== 'starting')) return
    if (this.state.interim.trim()) this.complete(token, this.state.interim)
    else this.fail(token, 'no-speech')
  }

  private complete(token: number, text: string) {
    if (token !== this.token) return
    const clean = text.replace(/\s+/g, ' ').trim()
    this.token += 1 // the session is over: anything it delivers later is ignored
    this.release()
    this.set({ status: 'done', final: clean, interim: '', level: 0, metering: false })
    this.onFinal(clean)
  }

  private fail(token: number, kind: VoiceErrorKind) {
    if (token !== this.token) return
    this.token += 1
    this.release()
    this.set({
      status: 'error',
      interim: '',
      level: 0,
      metering: false,
      error: { kind, message: MESSAGES[kind] },
      supported: kind === 'unsupported' ? false : this.state.supported,
    })
  }

  // ------------------------------------------------------------------ the live level (for the ring)
  private async openMeter(token: number) {
    const { getUserMedia, createContext } = this.deps.audio
    if (!getUserMedia) return
    let stream: MediaStream
    try {
      stream = await getUserMedia({ audio: true })
    } catch (err) {
      const name = (err as { name?: string })?.name
      if (name === 'NotAllowedError' || name === 'SecurityError') return this.fail(token, 'denied')
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') return this.fail(token, 'no-mic')
      return // busy or odd: recognition may still work, there is just no live ring
    }
    if (token !== this.token) {
      stream.getTracks().forEach((t) => t.stop()) // the session ended while the browser was asking: let go at once
      return
    }
    this.stream = stream
    try {
      const ctx = createContext?.() ?? null
      if (!ctx) return
      this.ctx = ctx
      if (ctx.state === 'suspended') await ctx.resume().catch(() => undefined)
      if (token !== this.token) return
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 512
      ctx.createMediaStreamSource(stream).connect(analyser)
      const data = new Uint8Array(analyser.fftSize)
      this.set({ metering: true })
      this.poll = setInterval(() => {
        analyser.getByteTimeDomainData(data)
        const level = Math.min(1, rms(data) * 4)
        if (Math.abs(level - this.state.level) > 0.03) this.set({ level })
      }, this.deps.pollMs ?? 80)
    } catch {
      /* no ring: the words still arrive */
    }
  }

  /** Let go of everything that was opened. Safe to call twice. */
  private release() {
    clearTimeout(this.limit)
    clearInterval(this.poll)
    this.poll = undefined
    const rec = this.rec
    this.rec = null
    if (rec) {
      rec.onstart = rec.onresult = rec.onerror = rec.onend = null
      try {
        rec.abort()
      } catch {
        /* already stopped */
      }
    }
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    const ctx = this.ctx
    this.ctx = null
    if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => undefined)
  }
}
