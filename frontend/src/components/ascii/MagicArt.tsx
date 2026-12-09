import { Pause, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useAppSettings } from '@/hooks/useAppSettings'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { PIECES, type PieceName } from '@/lib/ascii/magic/catalog'
import type { PieceModule } from '@/lib/ascii/magic/types'
import { cn } from '@/lib/utils'

/** Width of one character cell as a share of the font size (the package's own figure, runtime/canvas.js). */
const CELL_W = 0.602
const MAX_FPS = 24

type Player = typeof import('ascii-magic-art/runtime/player.js')

interface Props {
  piece: PieceName
  /** The tallest the art may be, in px. It also never gets wider than its container. */
  maxHeight: number
  /** Largest font size; the art shrinks to fit. */
  maxFontPx?: number
  /** Rows that must stay in view: the art may grow until only these middle rows fit, and the panel crops the
   * rest (empty sky) evenly above and below. Leave out to always show the whole scene. */
  keepRows?: number
  /** Where the crop keeps the picture: its middle (default) or its top (a sky with the sun or the lights in it). */
  align?: 'center' | 'top'
  /** Show the Pause button. Leave on, unless something else already stops the motion (the briefing's own Pause
   * ends the strip that runs while it plays). */
  pausable?: boolean
  className?: string
  testId?: string
}

/**
 * One animated ASCII scene from ascii-magic-art (Settings > Appearance > Art: Expressive). Decoration only:
 * - hidden from screen readers (the canvas and the text copy are aria-hidden); the page says everything in words;
 * - always on a dark panel, in light and dark themes, because the scenes are drawn in their own night colours;
 * - a Pause button on every scene (WCAG 2.2.2: anything that moves for more than 5 seconds can be paused), and one
 *   still frame with reduced motion (device setting or the app's own);
 * - plays only while it is on screen, at most 24 frames a second, and its code is fetched only when first shown.
 */
export function MagicArt({ piece, maxHeight, maxFontPx = 14, keepRows, align = 'center', pausable = true, className, testId }: Props) {
  const { settings } = useAppSettings()
  const reduced = useReducedMotion()
  const box = useRef<HTMLDivElement>(null)
  const pre = useRef<HTMLPreElement>(null)
  const time = useRef(0)
  const [loaded, setLoaded] = useState<{ name: PieceName; mod: PieceModule; player: Player } | null>(null)
  const [paused, setPaused] = useState(false)
  const [font, setFont] = useState(8)
  const mod = loaded?.name === piece ? loaded.mod : null

  useEffect(() => {
    let alive = true
    Promise.all([PIECES[piece](), import('ascii-magic-art/runtime/player.js')])
      .then(([m, player]) => {
        if (alive) setLoaded({ name: piece, mod: m as PieceModule, player })
      })
      .catch(() => {
        /* decoration: if it can't load, the panel just stays empty */
      })
    return () => {
      alive = false
    }
  }, [piece])

  // Fit: as large as allowed, but never wider than the box or taller than maxHeight.
  useEffect(() => {
    const el = box.current
    if (!el || !mod) return
    const { cols, rows, cell } = mod.meta
    const rowPx = cell === 'square' ? CELL_W : 1 // one row's height per px of font
    const shown = Math.min(rows, keepRows ?? rows)
    const fit = () => setFont(Math.max(2, Math.min(maxFontPx, (el.clientWidth - 2) / (cols * CELL_W), maxHeight / (shown * rowPx))))
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [mod, maxHeight, maxFontPx, keepRows])

  useEffect(() => {
    const el = pre.current
    if (!el || !mod || !loaded) return
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return // the unit-test DOM has no canvas
    let stop = () => {}
    try {
      stop = loaded.player.play(el, mod, {
        still: paused || reduced,
        t0: time.current,
        maxFps: MAX_FPS,
        look: settings.artLook === 'original' ? undefined : { look: settings.artLook },
        onFrame: (_f, t) => {
          time.current = t
        },
      })
    } catch {
      /* no canvas: nothing to show */
    }
    return () => stop()
  }, [mod, loaded, paused, reduced, settings.artLook])

  return (
    <div
      ref={box}
      className={cn('relative overflow-hidden rounded-card border border-border bg-[#0b0f17]', className)}
      style={{ height: maxHeight }}
      data-testid={testId}
      data-piece={piece}
    >
      {/* The player puts its canvas right after the <pre>, so the <pre> has a parent of its own. */}
      <div className={cn('flex h-full w-full justify-center', align === 'top' ? 'items-start' : 'items-center')}>
        <pre ref={pre} aria-hidden="true" className="m-0 font-mono text-zinc-200" style={{ fontSize: `${font}px` }} />
      </div>
      {pausable && !reduced && (
        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          aria-pressed={paused}
          aria-label={paused ? 'Play the animation' : 'Pause the animation'}
          className="absolute bottom-1.5 right-1.5 grid size-11 place-items-center rounded-full bg-black/55 text-zinc-100 outline-none transition-colors hover:bg-black/75 focus-visible:ring-2 focus-visible:ring-accent"
          data-testid={testId ? `${testId}-pause` : undefined}
        >
          {paused ? <Play aria-hidden="true" size={18} /> : <Pause aria-hidden="true" size={18} />}
        </button>
      )}
    </div>
  )
}
