import type { Briefing } from '@/lib/api'
import type { SpeakOptions, SpeechEngine, VoiceInfo } from '@/lib/speech'

export interface Spoken extends SpeakOptions {
  text: string
  cancelled: boolean
}

export const voice = (name: string, lang: string, extra: Partial<VoiceInfo> = {}): VoiceInfo => ({
  voiceURI: name,
  name,
  lang,
  localService: true,
  isDefault: false,
  ...extra,
})

/** A speech engine that does nothing by itself: tests decide when an utterance starts, ends or fails. */
export class FakeEngine implements SpeechEngine {
  supported = true
  voices: VoiceInfo[]
  spoken: Spoken[] = []
  /** Times speak() was called while a previous, not-cancelled utterance was still active (must stay 0). */
  overlaps = 0
  cancels = 0
  private active: Spoken | null = null
  private listeners = new Set<() => void>()

  constructor(voices: VoiceInfo[] = [voice('Test Voice', 'en-GB')]) {
    this.voices = voices
  }

  getVoices = () => this.voices
  onVoicesChanged(listener: () => void) {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  /** Voices appear (the browser's `voiceschanged`). */
  setVoices(voices: VoiceInfo[]) {
    this.voices = voices
    this.listeners.forEach((l) => l())
  }
  speak(text: string, options: SpeakOptions) {
    if (this.active && !this.active.cancelled) this.overlaps += 1
    const item: Spoken = { ...options, text, cancelled: false }
    this.spoken.push(item)
    this.active = item
  }
  cancel() {
    this.cancels += 1
    if (this.active) this.active.cancelled = true
    this.active = null
  }

  get last(): Spoken {
    return this.spoken[this.spoken.length - 1]
  }
  /** The browser began speaking `item` (default: the newest utterance). */
  start(item: Spoken = this.last) {
    item.handlers.onStart()
  }
  /** The browser finished `item`. Pass an OLD item to simulate a late event from a cancelled utterance. */
  end(item: Spoken = this.last) {
    if (this.active === item) this.active = null // finished: the voice is free before the next sentence is requested
    item.handlers.onEnd()
  }
  error(code: string, item: Spoken = this.last) {
    if (this.active === item) this.active = null
    item.handlers.onError(code)
  }
  boundary(charIndex: number, item: Spoken = this.last) {
    item.handlers.onBoundary(charIndex)
  }
  /** Start then finish the newest utterance, like a sentence that was spoken normally. */
  speakThrough() {
    this.start()
    this.end()
  }
  get texts() {
    return this.spoken.map((s) => s.text)
  }
}

export function makeBriefing(overrides: Partial<Briefing> = {}): Briefing {
  const sentences: Briefing['sentences'] = [
    { id: 'm1', section: 'market', key: 'a', text: 'The KSE-100 rose today, up 0.35% (+120.5 points).', speech: 'The K S E 100 rose today, up 0.35 percent, plus 120.5 points.' },
    { id: 'm2', section: 'market', key: 'b', text: '54 of 100 KSE-100 stocks rose.', speech: '54 of 100 K S E 100 stocks rose.' },
    { id: 'p3', section: 'portfolio', key: 'c', text: 'Your portfolio is down Rs 3,200 (−0.40%) today.', speech: 'Your portfolio is down 3,200 rupees, minus 0.40 percent today.' },
    { id: 'p4', section: 'portfolio', key: 'd', text: 'OGDC is 26% of your portfolio.', speech: 'OGDC is 26 percent of your portfolio.' },
    { id: 'a5', section: 'attention', key: 'e', text: 'BAFL reached its daily upper price limit.', speech: 'BAFL reached its daily upper price limit.' },
    { id: 'a6', section: 'attention', key: 'f', text: 'Information only, not investment advice.', speech: 'Information only, not investment advice.' },
  ]
  return {
    date: '2026-11-27',
    length: 'standard',
    generated_at: '2026-11-27T12:00:00Z',
    session_date: '2026-11-27',
    data: { state: 'closed', as_of: '2026-11-27T11:45:00Z', as_of_pkt: '2026-11-27 16:45', age_minutes: 15, market_open: false, stale: false },
    checks_off: true,
    sections: [
      { id: 'market', title: 'The market', first: 0, count: 2 },
      { id: 'portfolio', title: 'Your portfolio', first: 2, count: 2 },
      { id: 'attention', title: 'Needs attention', first: 4, count: 2 },
    ],
    sentences,
    word_count: 50,
    estimated_seconds: 20,
    disclaimer: 'Information only, not investment advice.',
    source: 'built',
    ...overrides,
  }
}

/** The same briefing as the backend writes it in Urdu (lang=ur): same numbers, kept left-to-right in isolates. */
export function makeUrduBriefing(overrides: Partial<Briefing> = {}): Briefing {
  const sentences: Briefing['sentences'] = [
    { id: 'm1', section: 'market', key: 'a', text: 'کے ایس ای-100 آج بڑھا، ⁦0.35%⁩ اضافہ (⁦+120.5⁩ پوائنٹس)۔', speech: 'کے ایس ای 100 آج بڑھا، 0.35 فیصد اضافہ، پلس 120.5 پوائنٹس۔' },
    { id: 'p2', section: 'portfolio', key: 'c', text: 'آپ کا پورٹ فولیو آج ⁦3,200⁩ روپے (⁦−0.40%⁩) گرا ہے۔', speech: 'آپ کا پورٹ فولیو آج 3,200 روپے، مائنس 0.40 فیصد گرا ہے۔' },
    { id: 'p3', section: 'portfolio', key: 'd', text: 'OGDC آپ کے پورٹ فولیو کا ⁦26%⁩ ہے۔', speech: 'OGDC آپ کے پورٹ فولیو کا 26 فیصد ہے۔' },
    { id: 'a4', section: 'attention', key: 'e', text: 'BAFL اپنی روزانہ کی بالائی قیمت کی حد تک پہنچ گیا۔', speech: 'BAFL اپنی روزانہ کی بالائی قیمت کی حد تک پہنچ گیا۔' },
    { id: 'a5', section: 'attention', key: 'f', text: 'صرف معلومات، سرمایہ کاری کا مشورہ نہیں۔', speech: 'صرف معلومات، سرمایہ کاری کا مشورہ نہیں۔' },
  ]
  return makeBriefing({
    lang: 'ur',
    sections: [
      { id: 'market', title: 'مارکیٹ', first: 0, count: 1 },
      { id: 'portfolio', title: 'آپ کا پورٹ فولیو', first: 1, count: 2 },
      { id: 'attention', title: 'توجہ طلب', first: 3, count: 2 },
    ],
    sentences,
    ...overrides,
  })
}
