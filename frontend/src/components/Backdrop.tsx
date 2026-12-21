import { Flow } from './ascii/Flow'
import { useEffect, useRef, useState } from 'react'
import { GRADIENTS, useBackgroundMoving } from '@/hooks/useBackground'
import { useAppSettings } from '@/hooks/useAppSettings'
import { loadPhoto } from '@/lib/backgroundPhoto'
import { PIECES, type PieceName } from '@/lib/ascii/magic/catalog'
import type { Background } from '@/lib/appSettings'
import type { PieceModule } from '@/lib/ascii/magic/types'

const CELL_W = 0.602
const SCENES: Partial<Record<Background, PieceName>> = {
  'scene-lights': 'northern-lights',
  'scene-sea': 'moonlit-sea',
  'scene-stars': 'psx-constellation',
}
/** An animated ASCII scene that covers the whole window (cropped, never stretched). */
function Wallpaper({ piece, moving }: { piece: PieceName; moving: boolean }) {
  const pre = useRef<HTMLPreElement>(null)
  const [mod, setMod] = useState<{ name: PieceName; mod: PieceModule; play: typeof import('ascii-magic-art/runtime/player.js').play } | null>(null)
  const [font, setFont] = useState(10)
  const time = useRef(0)

  useEffect(() => {
    let alive = true
    Promise.all([PIECES[piece](), import('ascii-magic-art/runtime/player.js')])
      .then(([m, p]) => alive && setMod({ name: piece, mod: m as PieceModule, play: p.play }))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [piece])

  useEffect(() => {
    if (!mod) return
    const fit = () => {
      const { cols, rows, cell } = mod.mod.meta
      const rowPx = cell === 'square' ? CELL_W : 1
      setFont(Math.max(window.innerWidth / (cols * CELL_W), window.innerHeight / (rows * rowPx)))
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [mod])

  useEffect(() => {
    const el = pre.current
    if (!el || !mod || mod.name !== piece || /jsdom/i.test(navigator.userAgent)) return
    let stop = () => {}
    try {
      stop = mod.play(el, mod.mod, { still: !moving, t0: time.current, maxFps: 15, onFrame: (_f, t) => (time.current = t) })
    } catch {
      /* no canvas */
    }
    return () => stop()
  }, [mod, piece, moving])

  return (
    <div className="absolute inset-0 flex items-center justify-center overflow-hidden bg-[#0b0f17]">
      <pre ref={pre} aria-hidden="true" className="m-0 font-mono text-zinc-200" style={{ fontSize: `${font}px` }} />
    </div>
  )
}

function Photo() {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let current: string | null = null
    const load = () =>
      void loadPhoto().then((blob) => {
        if (current) URL.revokeObjectURL(current)
        current = blob ? URL.createObjectURL(blob) : null
        setUrl(current)
      })
    load()
    window.addEventListener('psx-background-photo', load)
    return () => {
      window.removeEventListener('psx-background-photo', load)
      if (current) URL.revokeObjectURL(current)
    }
  }, [])
  if (!url) return null
  return <img src={url} alt="" className="absolute inset-0 h-full w-full object-cover" data-testid="backdrop-photo" />
}

/**
 * The page background the user chose (Settings > Appearance > Background). Rules (PLAN §5b, phase A):
 * - it sits behind everything and catches no clicks; cards and the header stay solid, so text contrast never depends on it;
 * - pictures and scenes get a dimming layer in the theme's background colour;
 * - movement stops with reduced motion, on small screens, and with the sidebar's Pause background button (WCAG 2.2.2).
 */
export function Backdrop() {
  const { settings } = useAppSettings()
  const moving = useBackgroundMoving()
  const bg = settings.background
  if (bg === 'none') return null
  const scene = SCENES[bg]
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" data-testid="backdrop" data-background={bg}>
      {(GRADIENTS as readonly string[]).includes(bg) && <div className={`backdrop-gradient backdrop-${bg} ${moving ? 'backdrop-moving' : ''}`} />}
      {(bg === 'wind' || bg === 'water') && <Flow kind={bg} moving={moving} />}
      {scene && <Wallpaper piece={scene} moving={moving} />}
      {bg === 'photo' && <Photo />}
      {/* stronger in light mode: a dark night scene under a light page must stay a faint texture, not a grey wash */}
      {(scene || bg === 'photo') && <div className="backdrop-dim absolute inset-0 bg-background/[0.88] dark:bg-background/75" />}
    </div>
  )
}
