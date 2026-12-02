import { vi } from 'vitest'
import type { RecognitionEventLike, RecognitionLike, VoiceDeps } from '@/lib/voiceInput'

/** A scripted speech recogniser: tests decide when it starts, hears something, fails or ends. */
export class FakeRecognition implements RecognitionLike {
  lang = ''
  continuous = true
  interimResults = false
  maxAlternatives = 0
  onstart: (() => void) | null = null
  onresult: ((e: RecognitionEventLike) => void) | null = null
  onerror: ((e: { error: string }) => void) | null = null
  onend: (() => void) | null = null
  started = 0
  stopped = 0
  aborted = 0
  start() {
    this.started += 1
  }
  stop() {
    this.stopped += 1
  }
  abort() {
    this.aborted += 1
  }
  // ---- what the browser would do
  begin() {
    this.onstart?.()
  }
  hear(text: string, final = false) {
    this.onresult?.({ resultIndex: 0, results: [{ isFinal: final, 0: { transcript: text }, length: 1 }] })
  }
  fail(code: string) {
    this.onerror?.({ error: code })
  }
  end() {
    this.onend?.()
  }
}

export interface FakeTrack {
  stop: ReturnType<typeof vi.fn>
}

/** A microphone whose loudness a test can set (0 to 1), and which records that it was let go. */
export class FakeMic {
  tracks: FakeTrack[] = []
  opened = 0
  contexts: { closed: boolean }[] = []
  /** Samples fed to the analyser: 128 is silence; further from 128 is louder. */
  amplitude = 0
  getUserMedia: ReturnType<typeof vi.fn>

  constructor(reject?: { name: string }) {
    this.getUserMedia = vi.fn(async () => {
      this.opened += 1
      if (reject) throw Object.assign(new Error(reject.name), { name: reject.name })
      const track: FakeTrack = { stop: vi.fn() }
      this.tracks.push(track)
      return { getTracks: () => [track] } as unknown as MediaStream
    })
  }

  context = () => {
    const record = { closed: false }
    this.contexts.push(record)
    return {
      state: 'running',
      resume: async () => undefined,
      close: async () => {
        record.closed = true
      },
      createAnalyser: () => ({
        fftSize: 512,
        getByteTimeDomainData: (data: Uint8Array) => data.forEach((_, i) => (data[i] = 128 + (i % 2 === 0 ? 1 : -1) * Math.round(this.amplitude * 127))),
      }),
      createMediaStreamSource: () => ({ connect: () => undefined }),
    } as unknown as AudioContext
  }

  get released() {
    return this.tracks.every((t) => t.stop.mock.calls.length > 0) && this.contexts.every((c) => c.closed)
  }
}

export function makeVoiceDeps(options: { mic?: FakeMic; online?: boolean; unsupported?: boolean } = {}) {
  const mic = options.mic ?? new FakeMic()
  const made: FakeRecognition[] = []
  const deps: VoiceDeps = {
    createRecognition: () => {
      if (options.unsupported) return null
      const r = new FakeRecognition()
      made.push(r)
      return r
    },
    audio: { getUserMedia: mic.getUserMedia as unknown as VoiceDeps['audio']['getUserMedia'], createContext: mic.context },
    isOnline: () => options.online ?? true,
    pollMs: 10,
    maxListenMs: 5000,
  }
  return { deps, mic, made, get rec() { return made[made.length - 1] } }
}
