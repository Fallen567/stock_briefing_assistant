import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAsk } from '@/components/ask/AskProvider'
import { useBriefing } from '@/components/briefing/BriefingProvider'
import { useToast } from '@/components/Toast'
import { CameraError, defaultSource, type CameraStatus, type FrameSource } from '@/lib/gestures/camera'
import { GestureEngine, type GestureAction, type GestureName, type GestureState } from '@/lib/gestures/engine'
import { HandPointer, openDialog, press, type PointTarget } from '@/lib/gestures/pointer'
import './pointer.css'
import { logStudyEvent } from '@/lib/study'
import { gesturesOnStart, getAppSettings } from '@/lib/appSettings'
import { readStored, writeStored } from '@/lib/briefingSettings'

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
 *   fist opens fast    -> scroll down the page, or the open window; open hand closes fast -> scroll up
 *   point up           -> move a pointer; held on any control, it selects it
 *                         held on empty space (not on Portfolio), Ask (contextual on stock pages)
 *   thumbs up, held    -> press what was selected, or else the control with keyboard focus
 * While a window (dialog) is open, only pointing, pressing and scrolling work, and only inside it.
 * Every action gives feedback three ways: the hold ring fills, a short tone plays, and a message says what happened.
 */

const PAGES = ['/', '/portfolio', '/market', '/holdings', '/settings']
/** Pointing at nothing: a longer rest than on a control, so pausing the finger doesn't open Ask by accident. */
const ASK_HOLD_MS = 1300
/** Remembers "don't show the rules each time". */
const RULES_KEY = 'gestures.rules'
const PAGE_NAMES: Record<string, string> = { '/': 'Home', '/portfolio': 'Portfolio', '/market': 'Market', '/holdings': 'Holdings', '/settings': 'Settings' }

/** A page's own use of a sideways swipe (the 3D market turns); returns the message to show. */
type SwipeHandler = (direction: 'next' | 'previous') => string

interface GestureContextValue {
  /** While set, a sideways swipe calls this instead of changing page (a briefing that is open still comes first). */
  setSwipeHandler: (handler: SwipeHandler | null) => void
  status: CameraStatus
  message: string | null
  start: () => void
  stop: () => void
  hold: GestureState
  /** The live camera stream for the preview (null when off, or in tests). */
  stream: MediaStream | null
  lastAction: { action: GestureAction; label: string; at: number } | null
  /** Names of the control that is selected, and of the one under the pointer. */
  selected: string | null
  pointed: string | null
  /** The rules panel: open now, and whether it opens each time the camera turns on. */
  rulesOpen: boolean
  setRulesOpen: (open: boolean) => void
  rulesOnStart: boolean
  setRulesOnStart: (show: boolean) => void
}

const IDLE: GestureState = { holding: null, progress: 0, coolingDown: false, hand: false }
const GestureContext = createContext<GestureContextValue | null>(null)

/** A short two-note tone: "done" (rising). Quiet, and skipped if audio is not allowed yet. */
function chime(ctx: { current: AudioContext | null }) {
  try {
    if (!ctx.current && navigator.userActivation?.hasBeenActive === false) return // not allowed yet
    const ac = (ctx.current ??= new AudioContext())
    if (ac.state !== 'running') return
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

/** Scroll most of a screen, so a few lines stay in view as a landmark. False when there is nowhere left to go. */
function scrollPage(dialog: HTMLElement | null, down: boolean): boolean {
  const canScroll = (el: Element) => el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)
  const box = dialog ? [dialog, ...dialog.querySelectorAll('*')].find(canScroll) : document.scrollingElement
  if (!box) return false
  const room = down ? box.scrollHeight - box.clientHeight - box.scrollTop : box.scrollTop
  if (room < 2) return false
  const mode = getAppSettings().motion
  const still = mode === 'off' || mode === 'reduced' || (mode === 'device' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  box.scrollBy({ top: (down ? 0.7 : -0.7) * box.clientHeight, behavior: still ? 'auto' : 'smooth' })
  return true
}

export function GestureProvider({ children, source: makeSource = defaultSource }: { children: ReactNode; source?: () => FrameSource }) {
  const { player } = useBriefing()
  const { open: askOpen, openAsk, askNow, contextSymbol, speaker } = useAsk()
  const navigate = useNavigate()
  const { pathname, search, key } = useLocation()
  const notify = useToast()
  const [status, setStatus] = useState<CameraStatus>('off')
  const [message, setMessage] = useState<string | null>(null)
  const [hold, setHold] = useState<GestureState>(IDLE)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [lastAction, setLastAction] = useState<GestureContextValue['lastAction']>(null)
  const sourceRef = useRef<FrameSource | null>(null)
  const engine = useRef(new GestureEngine())
  const audio = useRef<AudioContext | null>(null)
  const pointer = useRef(new HandPointer())
  const [selected, setSelected] = useState<string | null>(null)
  const [pointed, setPointed] = useState<string | null>(null)
  const [rulesOpen, setRulesOpen] = useState(false)
  const [rulesOnStart, setRulesOnStartState] = useState(() => readStored(RULES_KEY) !== 'off')
  const setRulesOnStart = useCallback((show: boolean) => {
    writeStored(RULES_KEY, show ? 'on' : 'off')
    setRulesOnStartState(show)
  }, [])

  const clearPointer = useCallback(() => {
    pointer.current.clear()
    setSelected(null)
    setPointed(null)
  }, [])

  // Clear the outgoing page's selection before the next page paints.
  useLayoutEffect(() => () => {
    clearPointer()
    engine.current.cancelHold()
  }, [pathname, search, key, askOpen, clearPointer])

  // The page the user is on or already going to. Updated at once on a swipe, so a quick second swipe continues from
  // the new page even while it is still loading (redraws in between would report the old one).
  const page = useRef(pathname)
  useLayoutEffect(() => {
    page.current = pathname
  }, [pathname])

  // The latest app state, read by the frame callback without restarting the camera on every change.
  const live = useRef({ player, openAsk, askNow, contextSymbol, speaker, navigate, notify, askOpen })
  useLayoutEffect(() => {
    live.current = { player, openAsk, askNow, contextSymbol, speaker, navigate, notify, askOpen }
  })

  const swipeHandler = useRef<SwipeHandler | null>(null)
  const setSwipeHandler = useCallback((handler: SwipeHandler | null) => {
    swipeHandler.current = handler
  }, [])

  const perform = useCallback((action: GestureAction, cause: GestureName | 'swipe' | 'fist', target: PointTarget | null) => {
    const { player: p, openAsk: open, askNow: askQ, contextSymbol: sym, speaker: sp, navigate: go, notify: say } = live.current
    const path = page.current
    let label = ''
    const briefing = p.getState()
    const briefingOpen = briefing.open && briefing.status !== 'idle'
    const dialog = openDialog()
    if (dialog && (action === 'toggle_play' || action === 'next' || action === 'previous')) {
      say('A window is open. Point at one of its buttons, or at Close.')
      return
    }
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
        } else if (cause === 'swipe' && swipeHandler.current) {
          label = swipeHandler.current(action)
        } else {
          const i = Math.max(PAGES.indexOf(path), 0)
          const to = PAGES[(i + (action === 'next' ? 1 : PAGES.length - 1)) % PAGES.length]
          void go(to)
          page.current = to
          label = `Opened ${PAGE_NAMES[to]}`
        }
        break
      }
      case 'scroll_down':
      case 'scroll_up': {
        const down = action === 'scroll_down'
        const moved = scrollPage(dialog, down)
        if (!moved) {
          say(down ? 'You are at the bottom.' : 'You are at the top.')
          return
        }
        // The page moving is the message; a toast for every scroll would cover what the user is reading.
        chime(audio)
        setLastAction({ action, label: down ? 'Scrolled down' : 'Scrolled up', at: Date.now() })
        logStudyEvent('gesture', action, 'gesture')
        return
      }
      case 'confirm': {
        const choice = pointer.current.getSelection()
        const focused = document.activeElement
        if (choice) {
          clearPointer()
          if (choice.stock) {
            void go('/stock/' + encodeURIComponent(choice.stock))
            label = `Opened ${choice.stock}`
          } else label = press(choice.element)
        } else if (
          focused instanceof HTMLElement &&
          (!dialog || dialog.contains(focused)) &&
          (focused.tagName === 'BUTTON' || focused.tagName === 'A' || focused.getAttribute('role') === 'button')
        ) {
          label = press(focused)
        } else {
          setSelected(null)
          say('Point at something and hold to select it, then give a thumbs up.')
          return
        }
        break
      }
      case 'select': {
        if (target) {
          pointer.current.select(target)
          setSelected(target.label)
          label = `Selected ${target.label}. Thumbs up to ${target.stock ? 'open its details' : 'press it'}`
          break
        }
        if (dialog || path === '/portfolio') return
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
  }, [clearPointer])

  /** Does the user want the camera on? (Stop and the switch change it; hiding the tab does not.) */
  const wanted = useRef(false)

  const release = useCallback(() => {
    sourceRef.current?.stop()
    sourceRef.current = null
    engine.current.reset()
    clearPointer()
    setStream(null)
    setHold(IDLE)
    setStatus('off')
    setMessage(null)
  }, [clearPointer])

  const begin = useCallback(() => {
    if (sourceRef.current) return
    const src = makeSource()
    sourceRef.current = src
    setStatus('starting')
    setMessage(null)
    const fail = (err: unknown) => {
      if (sourceRef.current !== src) return
      src.stop()
      sourceRef.current = null
      wanted.current = false
      engine.current.reset()
      clearPointer()
      setHold(IDLE)
      setStream(null)
      const e = err instanceof CameraError ? err : new CameraError('The camera could not be started.', 'error')
      setStatus(e.status)
      setMessage(e.message)
      live.current.notify(e.message)
    }
    src
      .start((frame) => {
        if (sourceRef.current !== src) return
        const target = pointer.current.update(frame)
        setPointed(target?.label ?? null)
        // Ask is not opened from Portfolio (a finger rests there between tiles) or from inside a window.
        const nothingThere = page.current === '/portfolio' || openDialog() ? null : undefined
        const step = engine.current.feed(frame, target?.key ?? nothingThere, frame.tip ? ASK_HOLD_MS : undefined)
        pointer.current.setProgress(step.state.holding === 'pointing_up' ? step.state.progress : 0)
        setHold((prev) =>
          prev.holding === step.state.holding && Math.abs(prev.progress - step.state.progress) < 0.04 && prev.hand === step.state.hand && prev.coolingDown === step.state.coolingDown
            ? prev
            : step.state,
        )
        if (step.action && step.cause) perform(step.action, step.cause, target)
      }, fail)
      .then(() => {
        if (sourceRef.current !== src) return
        setStream(src.stream)
        setStatus('on')
      })
      .catch(fail)
  }, [makeSource, perform, clearPointer])

  const start = useCallback(() => {
    // Browsers only allow sound after a click or key press. Start is usually a button; with a camera start-up mode it is
    // not, and then sound is set up by the first action instead (see chime).
    if (navigator.userActivation?.isActive !== false) try {
      const ac = (audio.current ??= new AudioContext())
      if (ac.state === 'suspended') void ac.resume().catch(() => {})
    } catch { /* visual feedback remains available */ }
    wanted.current = true
    setRulesOpen(readStored(RULES_KEY) !== 'off')
    begin()
  }, [begin])
  const stop = useCallback(() => {
    wanted.current = false
    release()
  }, [release])

  // The tab hidden: let go of the camera. Back again: take it back if the user still wants it.
  useEffect(() => {
    // Both refs are created once and never replaced, so the cleanup can hold on to them.
    const hand = pointer.current
    const decide = engine.current
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') release()
      else if (wanted.current) begin()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      sourceRef.current?.stop()
      sourceRef.current = null
      hand.clear()
      decide.reset()
      if (audio.current) {
        void audio.current.close().catch(() => {})
        audio.current = null
      }
    }
  }, [release, begin])

  // The user's start-up mode: open the app with the camera on. (Runs once; React's development double-mount stops
  // and restarts it cleanly, because the cleanup above forgets the old camera.)
  useEffect(() => {
    if (!gesturesOnStart(getAppSettings().inputMode)) return
    // Let StrictMode finish its trial mount before requesting camera access.
    let cancelled = false
    queueMicrotask(() => {
      if (!cancelled && document.visibilityState !== 'hidden') start()
      else if (!cancelled) wanted.current = true
    })
    return () => { cancelled = true }
  }, [start])

  const value = useMemo(() => ({ setSwipeHandler, status, message, start, stop, hold, stream, lastAction, selected, pointed, rulesOpen, setRulesOpen, rulesOnStart, setRulesOnStart }), [setSwipeHandler, status, message, start, stop, hold, stream, lastAction, selected, pointed, rulesOpen, setRulesOpen, rulesOnStart, setRulesOnStart])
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
