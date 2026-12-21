import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAsk } from '@/components/ask/AskProvider'
import { useBriefing } from '@/components/briefing/BriefingProvider'
import { useToast } from '@/components/Toast'
import { CameraError, defaultSource, type CameraStatus, type FrameSource } from '@/lib/gestures/camera'
import { GestureEngine, type GestureAction, type GestureName, type GestureState } from '@/lib/gestures/engine'
import { logStudyEvent } from '@/lib/study'
import { gesturesOnStart, getAppSettings } from '@/lib/appSettings'

/**
 * Camera gestures for the whole app (PLAN phase 11, proposal §6). Off until the user switches them on. Someone who
 * always uses gestures can pick the "Camera gestures" or "Hands-free" start-up mode in Settings: then the camera starts
 * when the app opens (their own standing choice; the header shows it with a Stop button). Otherwise it never starts
 * by itself. A hidden tab lets go of the camera and takes it back when the tab returns; Stop ends it for the visit.
 *
 * Each gesture does what a key or a button already does (they are equivalents, never the only way):
 *   open palm, held    -> Play / pause the briefing          (B key, Play button)
 *   swipe right / left -> next / previous briefing section,  (the player's arrows)
 *                         or next / previous page when no briefing is open (the tab bar)
 *   thumbs up, held    -> press the focused button            (Enter)
 *   point up, held     -> Ask; on a stock page, "tell me about this one" (A key; multimodal fusion)
 * Every action gives feedback three ways: the hold ring fills, a short tone plays, and a message says what happened.
 */

const PAGES = ['/', '/portfolio', '/holdings', '/settings']
const PAGE_NAMES: Record<string, string> = { '/': 'Home', '/portfolio': 'Portfolio', '/holdings': 'Holdings', '/settings': 'Settings' }


type Swipe = (direction: 'next' | 'previous') => string
interface GestureContextValue {
  setSwipeHandler: (handler: Swipe | null) => void
  status: CameraStatus
  message: string | null
  start: () => void
  stop: () => void
  hold: GestureState
  /** The live camera stream for the preview (null when off, or in tests). */
  stream: MediaStream | null
  lastAction: { action: GestureAction; label: string; at: number } | null
}

const IDLE: GestureState = { holding: null, progress: 0, coolingDown: false, hand: false }
const GestureContext = createContext<GestureContextValue | null>(null)

/** A short two-note tone: "done" (rising). Quiet, and skipped if audio is not allowed yet. */
function chime(ctx: { current: AudioContext | null }) {
  try {
    const ac = (ctx.current ??= new AudioContext())
    const t = ac.currentTime
    ;[660, 880].forEach((f, i) => {
      const o = ac.createOscillator()
      const g = ac.createGain()
      o.frequency.value = f
      g.gain.setValueAtTime(0.0001, t + i * 0.09)
      g.gain.exponentialRampToValueAtTime(0.08, t + i * 0.09 + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.09 + 0.12)
      o.connect(g).connect(ac.destination)
      o.start(t + i * 0.09)
      o.stop(t + i * 0.09 + 0.14)
    })
  } catch {
    /* no audio: the message and the ring still give feedback */
  }
}

export function GestureProvider({ children, source: makeSource = defaultSource }: { children: ReactNode; source?: () => FrameSource }) {
  const { player } = useBriefing()
  const { openAsk, askNow, contextSymbol, speaker } = useAsk()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const notify = useToast()
  const [status, setStatus] = useState<CameraStatus>('off')
  const [message, setMessage] = useState<string | null>(null)
  const [hold, setHold] = useState<GestureState>(IDLE)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [lastAction, setLastAction] = useState<GestureContextValue['lastAction']>(null)
  const sourceRef = useRef<FrameSource | null>(null)
  const engine = useRef(new GestureEngine())
  const audio = useRef<AudioContext | null>(null)

  // The latest app state, read by the frame callback without restarting the camera on every change.
  const live = useRef({ player, openAsk, askNow, contextSymbol, speaker, navigate, pathname, notify })
  useLayoutEffect(() => {
    live.current = { player, openAsk, askNow, contextSymbol, speaker, navigate, pathname, notify }
  })

  const swipe = useRef<Swipe | null>(null)
  const setSwipeHandler = useCallback((handler: Swipe | null) => { swipe.current = handler }, [])
  const perform = useCallback((action: GestureAction, cause: GestureName | 'swipe') => {
    const { player: p, openAsk: open, askNow: askQ, contextSymbol: sym, speaker: sp, navigate: go, pathname: path, notify: say } = live.current
    let label = ''
    const briefing = p.getState()
    const briefingOpen = briefing.open && briefing.status !== 'idle'
    switch (action) {
      case 'toggle_play': {
        sp.stop()
        const playing = briefing.status === 'playing' || briefing.status === 'starting'
        p.play()
        label = playing ? 'Briefing paused' : 'Briefing playing'
        break
      }
      case 'next':
      case 'previous': {
        if (briefingOpen && briefing.brief) {
          if (action === 'next') p.nextSection()
          else p.prevSection()
          label = action === 'next' ? 'Next briefing section' : 'Previous briefing section'
        } else if (cause === "swipe" && swipe.current) {
          label = swipe.current(action)
        } else {
          const i = Math.max(PAGES.indexOf(path), 0)
          const to = PAGES[(i + (action === 'next' ? 1 : PAGES.length - 1)) % PAGES.length]
          void go(to)
          label = `Opened ${PAGE_NAMES[to]}`
        }
        break
      }
      case 'confirm': {
        const el = document.activeElement
        if (el instanceof HTMLElement && el !== document.body && (el.tagName === 'BUTTON' || el.tagName === 'A' || el.getAttribute('role') === 'button')) {
          el.click()
          label = `Pressed “${(el.getAttribute('aria-label') || el.textContent || 'button').trim().slice(0, 40)}”`
        } else {
          label = 'Thumbs up: move the keyboard focus to a button first'
        }
        break
      }
      case 'select': {
        if (sym) {
          askQ('tell me about this one')
          label = `Asking about ${sym}`
        } else {
          open()
          label = 'Ask opened'
        }
        break
      }
    }
    chime(audio)
    say(`${cause === 'swipe' ? 'Swipe' : 'Gesture'}: ${label}.`)
    setLastAction({ action, label, at: Date.now() })
    logStudyEvent('gesture', action, 'gesture')
  }, [])

  /** Does the user want the camera on? (Stop and the switch change it; hiding the tab does not.) */
  const wanted = useRef(false)

  const release = useCallback(() => {
    sourceRef.current?.stop()
    sourceRef.current = null
    engine.current.reset()
    setStream(null)
    setHold(IDLE)
    setStatus('off')
    setMessage(null)
  }, [])

  const begin = useCallback(() => {
    if (sourceRef.current) return
    const src = makeSource()
    sourceRef.current = src
    setStatus('starting')
    setMessage(null)
    src
      .start((frame) => {
        const step = engine.current.feed(frame)
        setHold((prev) =>
          prev.holding === step.state.holding && Math.abs(prev.progress - step.state.progress) < 0.04 && prev.hand === step.state.hand
            ? prev
            : step.state,
        )
        if (step.action && step.cause) perform(step.action, step.cause)
      })
      .then(() => {
        if (sourceRef.current !== src) return
        setStream(src.stream)
        setStatus('on')
      })
      .catch((err: unknown) => {
        if (sourceRef.current !== src) return
        sourceRef.current = null
        const e = err instanceof CameraError ? err : new CameraError('The camera could not be started.', 'error')
        setStatus(e.status)
        setMessage(e.message)
        live.current.notify(e.message) // started from the header or at start-up, the Settings card's message isn't on screen
      })
  }, [makeSource, perform])

  const start = useCallback(() => {
    wanted.current = true
    begin()
  }, [begin])
  const stop = useCallback(() => {
    wanted.current = false
    release()
  }, [release])

  // The tab hidden: let go of the camera. Back again: take it back if the user still wants it.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') release()
      else if (wanted.current) begin()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      sourceRef.current?.stop()
      sourceRef.current = null
    }
  }, [release, begin])

  // The user's start-up mode: open the app with the camera on. (Runs once; React's development double-mount stops
  // and restarts it cleanly, because the cleanup above forgets the old camera.)
  useEffect(() => {
    if (gesturesOnStart(getAppSettings().inputMode)) start()
  }, [start])

  const value = useMemo(() => ({ setSwipeHandler, status, message, start, stop, hold, stream, lastAction }), [setSwipeHandler, status, message, start, stop, hold, stream, lastAction])
  return <GestureContext.Provider value={value}>{children}</GestureContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useGestures(): GestureContextValue {
  const ctx = useContext(GestureContext)
  if (!ctx) throw new Error('useGestures must be used inside <GestureProvider>')
  return ctx
}

/** The same, or null where there is no provider (lets shared components such as the palette work in any test). */
// eslint-disable-next-line react-refresh/only-export-components
export function useGesturesOptional(): GestureContextValue | null {
  return useContext(GestureContext)
}
