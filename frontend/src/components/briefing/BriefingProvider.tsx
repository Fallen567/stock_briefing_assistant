import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { getBriefing } from '@/lib/api'
import { introSeen, loadSettings, markIntroSeen, saveSettings } from '@/lib/briefingSettings'
import { BriefingPlayer, type PlayerDeps, type PlayerState } from '@/lib/briefingPlayer'
import { createBrowserEngine } from '@/lib/speech'

interface BriefingContextValue {
  player: BriefingPlayer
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
  const [player] = useState(
    () => new BriefingPlayer({ engine: createBrowserEngine(), fetchBriefing: (l) => getBriefing(l), settings: loadSettings(), saveSettings, ...overrides }),
  )
  const state = useSyncExternalStore(player.subscribe, player.getState)
  const [introOpen, setIntroOpen] = useState(() => !introSeen())

  useEffect(() => player.attach(), [player]) // voices arrive late; leaving the page silences the voice

  const show = useCallback(() => setIntroOpen(true), [])
  const close = useCallback(() => {
    markIntroSeen()
    setIntroOpen(false)
  }, [])
  const value = useMemo(() => ({ player, state, intro: { open: introOpen, show, close } }), [player, state, introOpen, show, close])
  return <BriefingContext.Provider value={value}>{children}</BriefingContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useBriefing(): BriefingContextValue {
  const ctx = useContext(BriefingContext)
  if (!ctx) throw new Error('useBriefing must be used inside <BriefingProvider>')
  return ctx
}
