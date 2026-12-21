import { useEffect, useRef, useState } from 'react'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { revealFrame } from '@/lib/ascii/render'
import { cn } from '@/lib/utils'

/** Average width of one monospace character as a share of the font size. */
const CHAR_WIDTH = 0.6
const REVEAL_MS = 700
/** Block and box-drawing characters must touch the next row (line height 1), or the letters look striped. */
const JOINED = /[─-▟]/

interface Props {
  lines: readonly string[]
  /** Read by screen readers instead of the characters. Leave out when the art is pure decoration. */
  label?: string
  /** Largest font size in px; the art shrinks to fit narrower containers (down to 6 px). */
  maxFontPx?: number
  tone?: 'muted' | 'accent' | 'foreground'
  /** Characters appear once, quickly, when the art first shows (skipped with reduced motion). */
  reveal?: boolean
  className?: string
  testId?: string
}

/**
 * ASCII art as real text (PLAN phase 12). The characters are hidden from screen readers (a row of "╔═╗" read aloud
 * helps nobody); `label`, when given, is read instead. The font size follows the container so the art never causes
 * sideways scrolling on a phone (WCAG 1.4.10 reflow), and it inherits the theme's colours, light or dark.
 */
export function AsciiArt({ lines, label, maxFontPx = 14, tone = 'muted', reveal = true, className, testId }: Props) {
  const reduced = useReducedMotion()
  const box = useRef<HTMLDivElement>(null)
  const columns = Math.max(1, ...lines.map((l) => [...l].length))
  const joined = lines.some((l) => JOINED.test(l))
  const [font, setFont] = useState(maxFontPx)
  const [progress, setProgress] = useState(reveal && !reduced ? 0 : 1)

  useEffect(() => {
    const el = box.current
    if (!el) return
    const fit = () => setFont(Math.max(6, Math.min(maxFontPx, el.clientWidth / (columns * CHAR_WIDTH))))
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [columns, maxFontPx])

  useEffect(() => {
    if (!reveal || reduced) return
    let raf = 0
    const start = performance.now()
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / REVEAL_MS)
      setProgress(p)
      if (p < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [reveal, reduced])

  const shown = reduced || progress >= 1 ? lines : revealFrame([...lines], progress)
  return (
    <div ref={box} className={cn('w-full max-w-full overflow-hidden', className)} data-testid={testId}>
      {label && <span className="sr-only">{label}</span>}
      <pre
        aria-hidden="true"
        className={cn(
          'm-0 select-none whitespace-pre font-mono',
          joined ? 'leading-none' : 'leading-[1.15]',
          tone === 'muted' && 'text-muted',
          tone === 'accent' && 'text-accent',
          tone === 'foreground' && 'text-foreground',
        )}
        style={{ fontSize: `${font}px` }}
      >
        {shown.join('\n')}
      </pre>
    </div>
  )
}
