import { Camera } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { useBriefing } from '@/components/briefing/BriefingProvider'
import { useAsk } from '@/components/ask/AskProvider'
import { useDockActions } from '@/hooks/useDockActions'
import { createCameraSession } from '@/gesture/cameraSession'
import { COMMAND_LABEL, GestureController, type GestureCommand } from '@/gesture/gestureController'
import { drawHand } from '@/gesture/kit/draw'
import { pointingPosition, stockAtPoint, visibleTarget, type StockTarget } from '@/gesture/stockPointer'
import './stockPointer.css'

const POSE_LABEL: Record<string, string> = { open: 'Open palm', 'thumbs-up': 'Thumbs up', point: 'Pointing' }

function cameraError(error: unknown): string {
  if (error instanceof Error && error.name === 'NotAllowedError') return 'Camera permission denied. Allow camera access in your browser and try again.'
  if (error instanceof Error && error.name === 'NotFoundError') return 'No camera found. Connect a camera and try again.'
  if (error instanceof Error && error.name === 'NotReadableError') return 'Camera is busy or unavailable. Close other camera applications and try again.'
  return error instanceof Error ? error.message : 'Camera could not start. Try again.'
}

export function GestureControl() {
  const { player, intro } = useBriefing()
  const { open: askOpen, speaker } = useAsk()
  const { play } = useDockActions()
  const location = useLocation()
  const navigate = useNavigate()
  const portfolio = location.pathname === '/portfolio' && !['relationships', 'notices'].includes(new URLSearchParams(location.search).get('view') ?? '')
  const scope = useRef({ portfolio, blocked: intro.open || askOpen })
  const pointer = useRef<HTMLDivElement>(null)
  const hovered = useRef<StockTarget | null>(null)
  const selected = useRef<StockTarget | null>(null)
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null)
  const [hoverSymbol, setHoverSymbol] = useState<string | null>(null)
  const panelId = useId()
  const video = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const session = useRef<ReturnType<typeof createCameraSession> | null>(null)
  const [status, setStatus] = useState<'off' | 'loading' | 'on' | 'error'>('off')
  const [error, setError] = useState('')
  const [pose, setPose] = useState('No hand detected')
  const [progress, setProgress] = useState(0)
  const [release, setRelease] = useState(false)
  const [feedback, setFeedback] = useState('No gesture recognized yet.')

  const clearHover = useCallback(() => {
    hovered.current?.element.removeAttribute('data-gesture-hovered')
    hovered.current = null
    if (pointer.current) pointer.current.hidden = true
    setHoverSymbol(null)
  }, [])
  const clearSelection = useCallback(() => {
    selected.current?.element.removeAttribute('data-gesture-selected')
    selected.current = null
    setSelectedSymbol(null)
  }, [])

  useEffect(() => {
    scope.current = { portfolio, blocked: intro.open || askOpen }
    if (!portfolio || intro.open || askOpen) clearHover()
  }, [portfolio, intro.open, askOpen, clearHover])
  useEffect(() => {
    clearHover()
    if (selected.current) setFeedback('Selection cleared after navigation.')
    clearSelection()
  }, [location.key, clearHover, clearSelection])

  const handleCommand = useCallback((command: GestureCommand, target: StockTarget | null): string => {
    // No gesture actions behind a modal or while the Ask interface is open.
    if (intro.open || askOpen || document.querySelector('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')) {
      return `${COMMAND_LABEL[command]} detected. Close the open dialog first.`
    }
    if (command === 'select') {
      if (!portfolio) return 'Point detected. Open Portfolio overview to select a stock.'
      if (!target || !visibleTarget(target)) return 'Point at a visible stock and hold.'
      clearSelection()
      selected.current = target
      target.element.setAttribute('data-gesture-selected', 'true')
      setSelectedSymbol(target.symbol)
      return `${target.symbol} selected. Lower your hand, then give a thumbs up to confirm.`
    }
    if (command === 'confirm') {
      const choice = selected.current
      if (!portfolio || !choice || !visibleTarget(choice)) {
        clearSelection()
        return 'Thumbs up detected. Select a visible stock first.'
      }
      clearSelection()
      clearHover()
      void navigate(`/stock/${encodeURIComponent(choice.symbol)}`)
      return `${choice.symbol} confirmed. Opening stock details.`
    }
    const current = player.getState()
    if (command === 'toggle-briefing') {
      if (current.status === 'loading' || current.testing) return 'Briefing is busy. Try again.'
      play()
      return 'Open palm detected: play/pause requested.'
    }
    if (!current.brief || !['playing', 'starting', 'paused'].includes(current.status)) return 'Swipe detected. Start the briefing first.'
    speaker.stop()
    if (command === 'previous-section') player.prevSection()
    else player.nextSection()
    return `${COMMAND_LABEL[command]} detected: section navigation requested.`
  }, [intro.open, askOpen, player, play, speaker, portfolio, navigate, clearHover, clearSelection])
  const commandRef = useRef(handleCommand)
  useEffect(() => { commandRef.current = handleCommand }, [handleCommand])

  const stop = useCallback(() => {
    const current = session.current
    session.current = null
    current?.stop()
    clearHover()
    clearSelection()
    setStatus('off')
    setError('')
    setProgress(0)
    setRelease(false)
    setPose('No hand detected')
    setFeedback('No gesture recognized yet.')
    const c = canvas.current
    c?.getContext('2d')?.clearRect(0, 0, c.width, c.height)
  }, [clearHover, clearSelection])

  useEffect(() => {
    const onHidden = () => { if (document.hidden) stop() }
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', stop)
    return () => {
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', stop)
      const current = session.current
      session.current = null
      current?.stop()
      hovered.current?.element.removeAttribute('data-gesture-hovered')
      selected.current?.element.removeAttribute('data-gesture-selected')
    }
  }, [stop])

  function start() {
    if (!video.current || session.current) return
    setStatus('loading')
    setError('')
    setFeedback('No gesture recognized yet.')
    const controller = new GestureController()
    let lastUi = -Infinity
    let firstFrame = true
    const current = createCameraSession(video.current, (frame) => {
      if (session.current !== current) return
      if (firstFrame) { firstFrame = false; setStatus('on') }
      const c = canvas.current
      const v = video.current
      if (c && v && v.videoWidth && v.videoHeight) {
        if (c.width !== v.videoWidth) c.width = v.videoWidth
        if (c.height !== v.videoHeight) c.height = v.videoHeight
        const ctx = c.getContext('2d')
        if (ctx) {
          ctx.clearRect(0, 0, c.width, c.height)
          for (const hand of frame.hands) drawHand(ctx, hand.landmarks, c.width, c.height, { color: '#8bdbff', lineWidth: 3, jointRadius: 3 })
        }
      }
      const allowed = scope.current.portfolio && !scope.current.blocked &&
        !document.querySelector('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')
      const point = allowed ? pointingPosition(frame, window.innerWidth, window.innerHeight) : null
      const target = point ? stockAtPoint(point) : null
      if (pointer.current) {
        pointer.current.hidden = !point
        if (point) {
          pointer.current.style.left = `${point.x}px`
          pointer.current.style.top = `${point.y}px`
        }
      }
      if (hovered.current?.element !== target?.element) {
        hovered.current?.element.removeAttribute('data-gesture-hovered')
        hovered.current = target
        target?.element.setAttribute('data-gesture-hovered', 'true')
        setHoverSymbol(target?.symbol ?? null)
      }
      if (selected.current && !visibleTarget(selected.current)) {
        clearSelection()
        setFeedback('Selection cleared. Point at a visible stock.')
      }
      const decision = controller.update(frame, scope.current.portfolio ? target?.key ?? null : undefined)
      if (decision.command) setFeedback(commandRef.current(decision.command, target))
      if (frame.t - lastUi >= 100 || decision.command) {
        lastUi = frame.t
        const hand = frame.hands[0]
        setPose(frame.hands.length > 1 ? 'Use one hand at a time' : hand ?
          (hand.pose && POSE_LABEL[hand.pose] ? `${POSE_LABEL[hand.pose]} · match ${Math.round(hand.confidence * 100)}%` : 'Hand detected') : 'No hand detected')
        setProgress(decision.progress)
        setRelease(decision.waitingForRelease)
      }
    }, (cause) => {
      if (session.current !== current) return
      session.current = null
      clearHover()
      clearSelection()
      setStatus('error')
      setError(cameraError(cause))
    })
    session.current = current
    void current.start()
  }

  const active = status === 'on' || status === 'loading'
  return (
    <div className="relative">
      <Button size="md" onClick={active || status === 'error' ? stop : start} aria-pressed={active} aria-controls={panelId}>
        <Camera size={18} aria-hidden="true" />
        {active ? 'Stop camera' : status === 'error' ? 'Close camera message' : 'Gestures'}
      </Button>
      <section id={panelId} hidden={status === 'off'} aria-label="Gesture controls" className="absolute right-0 top-full z-20 mt-2 max-h-[65dvh] w-[min(22rem,calc(100vw-2rem))] overflow-auto rounded-2xl border border-border bg-surface p-3 shadow-card">
        <h2 className="font-semibold">Gesture controls</h2>
        <p className="text-xs text-muted">Camera processing stays on this device. No video is recorded or uploaded.</p>
        <p role="status" className="my-2 text-sm font-medium">{status === 'loading' ? 'Starting camera and loading recognition…' : status === 'on' ? 'Camera on · one hand at a time' : status === 'error' ? 'Camera off' : 'Camera off'}</p>
        {status === 'error' && <p role="alert" className="text-sm">{error}</p>}
        <div className="relative overflow-hidden rounded-lg bg-black" hidden={!active}>
          <video ref={video} muted playsInline className="block w-full" style={{ transform: 'scaleX(-1)' }} aria-hidden="true" />
          <canvas ref={canvas} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true" />
        </div>
        {active && <div className="mt-2 space-y-2 text-sm">
          <p>{pose}</p>
          <progress aria-label="Gesture hold progress" max={1} value={progress} className="w-full" />
          {release && <p className="text-muted">Relax or lower your hand before the next gesture.</p>}
          {portfolio && <p className="text-xs text-muted">Target: {hoverSymbol ?? 'Point at a stock'}</p>}
          {selectedSymbol && <div className="rounded-lg border border-accent p-2">
            <p className="font-semibold">Selected: {selectedSymbol}</p>
            <Button size="md" variant="ghost" onClick={() => { clearSelection(); setFeedback('Selection cleared.') }}>Clear selection</Button>
          </div>}
          <p role="status" aria-live="polite" className="font-medium">{feedback}</p>
          <p className="text-xs text-muted">Hold an open palm to play/pause. Move an open hand left or right quickly to change sections. In Portfolio overview, point at a stock until selected, lower your hand, then give a thumbs up to confirm.</p>
        </div>}
      </section>
      {createPortal(<div ref={pointer} className="psx-gesture-pointer" hidden aria-hidden="true" />, document.body)}
    </div>
  )
}
