import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { getBriefing } from '@/lib/api'
import { introSeen, loadSettings, markIntroSeen, saveSettings } from '@/lib/briefingSettings'
import { BriefingPlayer, type PlayerDeps, type PlayerState } from '@/lib/briefingPlayer'
import { getAppSettings, subscribeAppSettings } from '@/lib/appSettings'
import { sonifier } from '@/lib/sonify'
import { createBrowserEngine, type SpeechEngine } from '@/lib/speech'

interface BriefingContextValue {
  player: BriefingPlayer
  /** The one speech engine of the app. The Ask answers use it too, so two voices can never overlap. */
  engine: SpeechEngine
  state: PlayerState
  intro: { open: boolean; show: () => void; close: () => void }
}

const BriefingContext = createContext<BriefingContextValue | null>(null)

type Overrides = Partial<Pick<PlayerDeps, 'engine' | 'fetchBriefing' | 'watchdogMs' | 'voiceWaitMs'>>

/**
 * One player for the whole app, ABOVE the router, so the briefing keeps playing when you change page.
 * The overrides exist so tests can plug in a fake speech engine.
 */
export function BriefingProvider({ children, ...overrides }: { children: ReactNode } & Overrides) {
  const [engine] = useState<SpeechEngine>(() => overrides.engine ?? createBrowserEngine())
  const [player] = useState(
    () => new BriefingPlayer({ fetchBriefing: (l, lang) => getBriefing(l, lang), settings: loadSettings(), saveSettings, ...overrides, engine }),
  )
  const state = useSyncExternalStore(player.subscribe, player.getState)
  const [introOpen, setIntroOpen] = useState(() => !introSeen())

  useEffect(() => player.attach(), [player]) // voices arrive late; leaving the page silences the voice

  // The briefing starting takes over from a chart sound: never two sounds at once.
  useEffect(
    () =>
      player.subscribe(() => {
        const { status, speaking } = player.getState()
        if (status === 'loading' || status === 'starting' || (status === 'playing' && speaking)) sonifier.stop()
      }),
    [player],
  )
  // A new needs-attention sensitivity makes any loaded briefing out of date: drop it unless it is sounding
  // (the next Play fetches one built with the new setting).
  useEffect(() => {
    let level = getAppSettings().sensitivity
    return subscribeAppSettings(() => {
      const now = getAppSettings().sensitivity
      if (now === level) return
      level = now
      const { status } = player.getState()
      if (status !== 'playing' && status !== 'starting' && status !== 'loading') player.stop()
    })
  }, [player])

  const show = useCallback(() => setIntroOpen(true), [])
  const close = useCallback(() => {
    markIntroSeen()
    setIntroOpen(false)
  }, [])
  const value = useMemo(() => ({ player, engine, state, intro: { open: introOpen, show, close } }), [player, engine, state, introOpen, show, close])
  return <BriefingContext.Provider value={value}>{children}</BriefingContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useBriefing(): BriefingContextValue {
  const ctx = useContext(BriefingContext)
  if (!ctx) throw new Error('useBriefing must be used inside <BriefingProvider>')
  return ctx
}
