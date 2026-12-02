/**
 * "Hear trend" (PLAN 5d): a chart's saved closes turned into a short rising and falling tone, using the Web Audio API
 * directly (no library).
 *
 * How it sounds: the last 30 (or up to 90) closes become at most 30 notes over about 3 seconds. The lowest close
 * is 220 Hz and the highest 880 Hz, so a rising price is a rising pitch. The sound pans from the left ear to the
 * right ear as time passes. A soft tick marks the start. A period that ended higher than it began is a brighter
 * (triangle) tone; one that ended lower is a softer (sine) tone, so the overall direction is also in the timbre.
 *
 * Rules (HCI): it never starts by itself, only from a user action (Midas touch). Only one sound at a time:
 * starting it stops the previous one, and the briefing / spoken answers / microphone stop it. It is released
 * (oscillators stopped, audio context closed) when it ends, is stopped, or the chart leaves the screen.
 * Where Web Audio is missing it says so, and the text summary still describes the trend.
 */
import { formatDay, formatPercent, formatRs } from '@/lib/format'

export const FREQ_LOW = 220
export const FREQ_HIGH = 880
export const MAX_NOTES = 30
export const DURATION_S = 3

export interface Note {
  /** Index of the chart point this note stands for. */
  index: number
  freq: number
  /** −1 (left ear) to +1 (right ear). */
  pan: number
  /** Start time in seconds from the beginning. */
  at: number
}

export interface TrendSpec {
  notes: Note[]
  noteLength: number
  rising: boolean
  duration: number
}

/** Which of n chart points get a note: all of them up to MAX_NOTES, else evenly spaced, always including both ends. */
export function pickIndices(n: number, max = MAX_NOTES): number[] {
  if (n <= 0) return []
  if (n <= max) return Array.from({ length: n }, (_, i) => i)
  return Array.from({ length: max }, (_, k) => Math.round((k * (n - 1)) / (max - 1)))
}

/** The notes for a series of values. Equal values give a flat middle tone, never a divide-by-zero. */
export function buildTrend(values: number[], duration = DURATION_S): TrendSpec | null {
  const clean = values.filter((v) => Number.isFinite(v))
  if (clean.length < 2 || clean.length !== values.length) return null
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const idx = pickIndices(values.length)
  const step = duration / idx.length
  const notes = idx.map((index, k) => ({
    index,
    freq: hi === lo ? (FREQ_LOW + FREQ_HIGH) / 2 : FREQ_LOW + ((values[index] - lo) / (hi - lo)) * (FREQ_HIGH - FREQ_LOW),
    pan: idx.length === 1 ? 0 : -1 + (2 * k) / (idx.length - 1),
    at: k * step,
  }))
  return { notes, noteLength: step * 0.85, rising: values[values.length - 1] >= values[0], duration }
}

/** The text that goes with the sound (screen readers and anyone who cannot hear it). */
export function describeTrend(symbol: string, closes: { date: string; value: number }[]): string {
  if (closes.length < 2) return `No sound for ${symbol}: fewer than two saved days.`
  const first = closes[0]
  const last = closes[closes.length - 1]
  const lo = closes.reduce((a, p) => (p.value < a.value ? p : a))
  const hi = closes.reduce((a, p) => (p.value > a.value ? p : a))
  const change = (100 * (last.value / first.value - 1))
  const word = change > 0.005 ? 'higher' : change < -0.005 ? 'lower' : 'at the same level'
  return (
    `${symbol} over ${closes.length} saved days, ${formatDay(first.date)} to ${formatDay(last.date)}: from ${formatRs(first.value, { compact: false })} ` +
    `to ${formatRs(last.value, { compact: false })} (${formatPercent(change)}), so it ended ${word}. Lowest ${formatRs(lo.value, { compact: false })} on ${formatDay(lo.date)}, ` +
    `highest ${formatRs(hi.value, { compact: false })} on ${formatDay(hi.date)}. ` +
    `The sound lasts about ${DURATION_S} seconds: a higher pitch means a higher price, and it moves from the left ear to the right ear over time. ` +
    `${change >= 0 ? 'A brighter tone means it ended higher than it began.' : 'A softer tone means it ended lower than it began.'}`
  )
}

// ------------------------------------------------------------------ playing it
/** The slice of the Web Audio API this file uses, so tests can plug in a fake. */
export interface AudioNodeLike {
  connect(next: unknown): unknown
  disconnect?(): void
}
export interface ParamLike {
  value: number
  setValueAtTime(v: number, t: number): unknown
  linearRampToValueAtTime(v: number, t: number): unknown
  exponentialRampToValueAtTime?(v: number, t: number): unknown
}
export interface OscillatorLike extends AudioNodeLike {
  type: string
  frequency: ParamLike
  start(t?: number): void
  stop(t?: number): void
  onended: (() => void) | null
}
export interface GainLike extends AudioNodeLike {
  gain: ParamLike
}
export interface PannerLike extends AudioNodeLike {
  pan: ParamLike
}
export interface AudioContextLike {
  currentTime: number
  state?: string
  destination: unknown
  createOscillator(): OscillatorLike
  createGain(): GainLike
  createStereoPanner?(): PannerLike
  resume?(): Promise<void>
  close(): Promise<void>
}

export type SonifyStatus = 'idle' | 'playing'
export interface SonifyState {
  status: SonifyStatus
  /** Which chart point is sounding now (for the position marker), or null. */
  position: number | null
  /** Who started it, so only that chart reacts. */
  owner: string | null
  note: string | null
}

const IDLE: SonifyState = { status: 'idle', position: null, owner: null, note: null }

export function browserAudioContext(): AudioContextLike | null {
  const w = window as unknown as { AudioContext?: new () => AudioContextLike; webkitAudioContext?: new () => AudioContextLike }
  const Ctor = w.AudioContext ?? w.webkitAudioContext
  if (!Ctor) return null
  try {
    return new Ctor()
  } catch {
    return null
  }
}

export class Sonifier {
  private state: SonifyState = IDLE
  private listeners = new Set<() => void>()
  private ctx: AudioContextLike | null = null
  private timers: ReturnType<typeof setTimeout>[] = []
  private oscillators: OscillatorLike[] = []
  private token = 0
  private readonly make: () => AudioContextLike | null

  constructor(make: () => AudioContextLike | null = browserAudioContext) {
    this.make = make
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }
  getState = () => this.state
  private set(patch: Partial<SonifyState>) {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((l) => l())
  }

  get supported(): boolean {
    if (typeof window === 'undefined') return false
    const w = window as unknown as { AudioContext?: unknown; webkitAudioContext?: unknown }
    return Boolean(w.AudioContext ?? w.webkitAudioContext)
  }

  /** Play a trend. Call only from a click or key press. Any sound already playing is stopped first (no overlap). */
  play(spec: TrendSpec, owner: string): boolean {
    this.stop()
    const ctx = this.make()
    if (!ctx) {
      this.set({ ...IDLE, note: 'This browser cannot play audio, so there is no sound. The text summary describes the trend.' })
      return false
    }
    const token = ++this.token
    this.ctx = ctx
    void ctx.resume?.().catch(() => undefined)
    const t0 = ctx.currentTime + 0.05
    try {
      this.tick(ctx, t0)
      for (const note of spec.notes) this.tone(ctx, spec, note, t0)
    } catch {
      this.release()
      this.set({ ...IDLE, note: 'The sound could not be played. The text summary describes the trend.' })
      return false
    }
    this.set({ status: 'playing', owner, position: spec.notes[0]?.index ?? null, note: null })
    spec.notes.forEach((note) => {
      this.timers.push(
        setTimeout(() => {
          if (token === this.token) this.set({ position: note.index })
        }, note.at * 1000),
      )
    })
    this.timers.push(
      setTimeout(() => {
        if (token === this.token) this.stop()
      }, (spec.duration + 0.2) * 1000),
    )
    return true
  }

  /** Stop now and release everything (timers, oscillators, the audio context). Safe to call any time. */
  stop() {
    this.token += 1
    this.release()
    if (this.state.status !== 'idle' || this.state.position !== null) this.set({ ...IDLE, note: this.state.note })
  }

  private release() {
    this.timers.forEach(clearTimeout)
    this.timers = []
    for (const o of this.oscillators) {
      try {
        o.onended = null
        o.stop()
      } catch {
        /* already stopped */
      }
      try {
        o.disconnect?.()
      } catch {
        /* already disconnected */
      }
    }
    this.oscillators = []
    const ctx = this.ctx
    this.ctx = null
    if (ctx) void ctx.close().catch(() => undefined)
  }

  private tick(ctx: AudioContextLike, t0: number) {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(1200, t0)
    gain.gain.setValueAtTime(0.0001, t0)
    gain.gain.linearRampToValueAtTime(0.05, t0 + 0.005)
    gain.gain.linearRampToValueAtTime(0.0001, t0 + 0.04)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(t0)
    osc.stop(t0 + 0.05)
    this.oscillators.push(osc)
  }

  private tone(ctx: AudioContextLike, spec: TrendSpec, note: Note, t0: number) {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    const at = t0 + 0.08 + note.at
    osc.type = spec.rising ? 'triangle' : 'sine'
    osc.frequency.setValueAtTime(note.freq, at)
    // A short fade in and out stops each note clicking.
    gain.gain.setValueAtTime(0.0001, at)
    gain.gain.linearRampToValueAtTime(spec.rising ? 0.14 : 0.18, at + 0.012)
    gain.gain.linearRampToValueAtTime(0.0001, at + spec.noteLength)
    osc.connect(gain)
    const panner = ctx.createStereoPanner?.()
    if (panner) {
      panner.pan.setValueAtTime(note.pan, at)
      gain.connect(panner)
      panner.connect(ctx.destination)
    } else {
      gain.connect(ctx.destination) // no stereo panner: still plays, just centred
    }
    osc.start(at)
    osc.stop(at + spec.noteLength + 0.02)
    this.oscillators.push(osc)
  }
}

/** The one sonifier of the app: a second sound can never start while another plays. */
export const sonifier = new Sonifier()
