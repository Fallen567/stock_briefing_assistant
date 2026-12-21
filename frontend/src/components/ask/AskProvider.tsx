import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useBriefing } from '@/components/briefing/BriefingProvider'
import { AnswerSpeaker, type SpeakerState } from '@/lib/answerSpeaker'
import { loadSpeakAnswers, saveSpeakAnswers } from '@/lib/askSettings'
import { sonifier } from '@/lib/sonify'

interface AskContextValue {
  open: boolean
  openAsk: () => void
  /** Open Ask and ask this right away (a camera gesture: "tell me about this one"). */
  askNow: (question: string) => void
  /** The question waiting for the sheet to open (read while rendering, so it never changes state). */
  peekPendingQuestion: () => string | null
  clearPendingQuestion: () => void
  closeAsk: () => void
  speaker: AnswerSpeaker
  speakerState: SpeakerState
  speakAnswers: boolean
  setSpeakAnswers: (on: boolean) => void
  /** The stock page in view, so "tell me about this one" knows which stock is meant. */
  contextSymbol: string | null
  setContextSymbol: (symbol: string | null) => void
}

const AskContext = createContext<AskContextValue | null>(null)

/**
 * Ask state for the whole app: is the sheet open, the answer speaker (sharing the briefing's speech engine),
 * the "read answers aloud" preference, and which stock page is in view. Lives above the pages, so the A key
 * and the dock's Ask button reach it from anywhere.
 */
export function AskProvider({ children }: { children: ReactNode }) {
  const { player, engine } = useBriefing()
  const [open, setOpen] = useState(false)
  const [speaker] = useState(() => new AnswerSpeaker(engine, { getState: player.getState, pause: () => player.pause(), stop: () => player.stop() }))
  const speakerState = useSyncExternalStore(speaker.subscribe, speaker.getState)
  const [speakAnswers, setSpeak] = useState(loadSpeakAnswers)
  const [contextSymbol, setContextSymbol] = useState<string | null>(null)

  // Starting the briefing takes the voice over from an answer that is being read.
  useEffect(
    () =>
      player.subscribe(() => {
        const { status, speaking } = player.getState()
        if ((status === 'starting' || (status === 'playing' && speaking)) && speaker.getState().status !== 'idle') speaker.yieldVoice()
      }),
    [player, speaker],
  )
  // A spoken answer takes over from a chart sound (never two sounds at once).
  useEffect(
    () =>
      speaker.subscribe(() => {
        const { status } = speaker.getState()
        if (status === 'starting' || status === 'speaking') sonifier.stop()
      }),
    [speaker],
  )
  useEffect(() => () => speaker.stop(), [speaker]) // leaving the app never leaves a voice talking

  const setSpeakAnswers = useCallback(
    (on: boolean) => {
      saveSpeakAnswers(on)
      setSpeak(on)
      if (!on) speaker.stop()
    },
    [speaker],
  )
  const openAsk = useCallback(() => setOpen(true), [])
  const closeAsk = useCallback(() => setOpen(false), [])
  const pending = useRef<string | null>(null)
  const askNow = useCallback((question: string) => {
    pending.current = question
    setOpen(true)
  }, [])
  const peekPendingQuestion = useCallback(() => pending.current, [])
  const clearPendingQuestion = useCallback(() => {
    pending.current = null
  }, [])

  const value = useMemo(
    () => ({ open, openAsk, askNow, peekPendingQuestion, clearPendingQuestion, closeAsk, speaker, speakerState, speakAnswers, setSpeakAnswers, contextSymbol, setContextSymbol }),
    [open, openAsk, askNow, peekPendingQuestion, clearPendingQuestion, closeAsk, speaker, speakerState, speakAnswers, setSpeakAnswers, contextSymbol],
  )
  return <AskContext.Provider value={value}>{children}</AskContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAsk(): AskContextValue {
  const ctx = useContext(AskContext)
  if (!ctx) throw new Error('useAsk must be used inside <AskProvider>')
  return ctx
}

/** A stock page calls this so "tell me about this one" means that stock while the page is open. */
// eslint-disable-next-line react-refresh/only-export-components
export function useAskContext(symbol: string | null) {
  const { setContextSymbol } = useAsk()
  useEffect(() => {
    setContextSymbol(symbol)
    return () => setContextSymbol(null)
  }, [symbol, setContextSymbol])
}
