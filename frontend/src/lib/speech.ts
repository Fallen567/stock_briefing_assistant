/**
 * A thin wrapper over the browser's Web Speech synthesis, so the player can be tested with a fake.
 *
 * Browser quirks this hides (PLAN 5d):
 * - Voices load late: the list is often EMPTY on the first call, and `voiceschanged` may or may not fire.
 * - Chrome can drop an utterance that nothing refers to, so we keep our own reference until it ends.
 * - Cancelling fires `end` or `error` for the old utterance later; the player ignores those (session token).
 */

export interface VoiceInfo {
  voiceURI: string
  name: string
  lang: string
  localService: boolean
  isDefault: boolean
}

export interface SpeakHandlers {
  onStart: () => void
  onEnd: () => void
  /** `code` is the browser's SpeechSynthesisErrorEvent.error, e.g. "not-allowed", "synthesis-failed". */
  onError: (code: string) => void
  /** Called per word where the browser supports it (charIndex counts characters of the spoken text). */
  onBoundary: (charIndex: number) => void
}

export interface SpeakOptions {
  voiceURI: string | null
  rate: number
  handlers: SpeakHandlers
}

export interface SpeechEngine {
  readonly supported: boolean
  getVoices(): VoiceInfo[]
  /** Returns a function that stops listening. Fires whenever the voice list may have changed. */
  onVoicesChanged(listener: () => void): () => void
  speak(text: string, options: SpeakOptions): void
  cancel(): void
}

const toInfo = (v: SpeechSynthesisVoice): VoiceInfo => ({
  voiceURI: v.voiceURI,
  name: v.name,
  lang: v.lang,
  localService: v.localService,
  isDefault: v.default,
})

export function createBrowserEngine(): SpeechEngine {
  const synth: SpeechSynthesis | undefined = typeof window !== 'undefined' ? window.speechSynthesis : undefined
  const supported = !!synth && typeof SpeechSynthesisUtterance !== 'undefined'
  const alive = new Set<SpeechSynthesisUtterance>() // strong references (see the note above)
  return {
    supported,
    getVoices: () => (synth ? synth.getVoices().map(toInfo) : []),
    onVoicesChanged(listener) {
      if (!synth) return () => {}
      synth.addEventListener('voiceschanged', listener)
      // Some browsers never fire the event for voices that were already installed: look again a few times.
      const timers = [300, 1000, 2500].map((ms) => window.setTimeout(listener, ms))
      return () => {
        synth.removeEventListener('voiceschanged', listener)
        timers.forEach((t) => window.clearTimeout(t))
      }
    },
    speak(text, { voiceURI, rate, handlers }) {
      if (!synth) return handlers.onError('unsupported')
      const u = new SpeechSynthesisUtterance(text)
      const voice = voiceURI ? synth.getVoices().find((v) => v.voiceURI === voiceURI) : undefined
      if (voice) {
        u.voice = voice
        u.lang = voice.lang
      }
      u.rate = rate
      u.onstart = () => handlers.onStart()
      u.onend = () => {
        alive.delete(u)
        handlers.onEnd()
      }
      u.onerror = (e) => {
        alive.delete(u)
        handlers.onError(e.error)
      }
      u.onboundary = (e) => {
        if (e.name === 'word' || e.name === undefined) handlers.onBoundary(e.charIndex)
      }
      alive.add(u)
      synth.speak(u)
    },
    cancel() {
      alive.clear()
      synth?.cancel()
    },
  }
}

/** Natural-sounding English voices first: en-PK, then en-IN, then en-GB, then other English. */
const LANG_RANK: Record<string, number> = { 'en-pk': 0, 'en-in': 1, 'en-gb': 2 }

export function voiceScore(v: VoiceInfo): number {
  const lang = v.lang.replace('_', '-').toLowerCase()
  const base = lang in LANG_RANK ? LANG_RANK[lang] : lang.startsWith('en') ? 3 : 9
  const natural = /natural|neural|online/i.test(v.name) ? -0.5 : 0 // Edge's "Natural" voices sound best
  return base + natural
}

export function sortVoices(voices: VoiceInfo[]): VoiceInfo[] {
  return [...voices].sort((a, b) => voiceScore(a) - voiceScore(b) || a.name.localeCompare(b.name))
}

/** Is this an Urdu voice (for example "Microsoft Asad - Urdu (Pakistan)", lang "ur-PK")? */
export function isUrduVoice(v: Pick<VoiceInfo, 'lang'> | null | undefined): boolean {
  return !!v && /^ur([-_]|$)/i.test(v.lang)
}

/** The briefing language that goes with a voice: an Urdu voice reads the Urdu briefing, every other voice English. */
export function briefingLanguage(v: Pick<VoiceInfo, 'lang'> | null | undefined): 'en' | 'ur' {
  return isUrduVoice(v) ? 'ur' : 'en'
}

/** The user's saved voice if it still exists, else the best English one, else nothing (browser default). */
export function chooseVoice(voices: VoiceInfo[], savedURI: string | null): VoiceInfo | null {
  if (savedURI) {
    const saved = voices.find((v) => v.voiceURI === savedURI)
    if (saved) return saved
  }
  const best = sortVoices(voices)[0]
  return best && voiceScore(best) < 9 ? best : (voices.find((v) => v.isDefault) ?? best ?? null)
}
