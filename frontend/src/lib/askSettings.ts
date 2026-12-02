/** Ask preferences, remembered in the browser. Storage can fail (private windows): the helpers in
 * briefingSettings already fall back to memory, so the app then just forgets between visits. */
import { readStored, writeStored } from '@/lib/briefingSettings'

const KEY = 'ask.speak'

/** Spoken answers are ON unless the user switched them off. */
export const loadSpeakAnswers = (): boolean => readStored(KEY) !== 'off'
export const saveSpeakAnswers = (on: boolean): void => writeStored(KEY, on ? 'on' : 'off')

export const MAX_QUESTION = 200

/** First-tap questions. Each phrase is understood by the backend's matcher (services/intents.py). */
export const SUGGESTED_QUESTIONS: { label: string; q: string }[] = [
  { label: 'How is my portfolio doing?', q: 'how is my portfolio doing' },
  { label: 'How is the market today?', q: 'how is the market today' },
  { label: 'Anything unusual today?', q: 'anything unusual today' },
  { label: 'Recent notices', q: 'recent notices' },
  { label: 'Sector exposure', q: 'what is my sector exposure' },
  { label: 'Compare with the KSE-100', q: 'compare my portfolio with the kse-100' },
]
