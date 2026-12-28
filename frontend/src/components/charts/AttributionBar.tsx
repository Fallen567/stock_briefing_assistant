import { motion } from 'motion/react'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { useMode } from '@/hooks/useChartHooks'
import { attributionSegments, PALETTE, type Parts } from '@/lib/chart'
import { formatPercent } from '@/lib/format'
import { DURATION, EASE } from '@/lib/motion'
import { cn } from '@/lib/utils'

interface Props {
  parts: Parts
  className?: string
}

/**
 * "Why did it move": the move split into the market's part, the sector's part and the company's own part.
 * A bar that starts at zero in the middle: blue to the right = added to the move, orange to the left = took
 * away. Colour is never the only signal: every part is listed underneath with its name and a +/- value.
 */
export function AttributionBar({ parts, className }: Props) {
  const mode = useMode()
  const reduced = useReducedMotion('tickers')
  const { segments, zeroX, sectorMissing } = attributionSegments(parts, 100)
  const colour = (sign: string) => (sign === 'down' ? PALETTE[mode].loss : sign === 'up' ? PALETTE[mode].gain : PALETTE[mode].neutral)

  return (
    <div className={className} data-testid="attribution">
      {/* The picture is decoration for sighted readers; the list below says the same in words. */}
      <div aria-hidden="true" className="relative h-3 w-full rounded-full bg-border/60">
        {segments.map((s, i) => (
          <motion.span
            key={s.key}
            className={cn('absolute top-0 block h-3 rounded-[4px]')}
            style={{
              left: `calc(${s.x}% + 1px)`,
              width: `max(calc(${s.w}% - 2px), 3px)`,
              background: colour(s.sign),
              transformOrigin: s.value >= 0 ? 'left' : 'right',
            }}
            initial={reduced ? false : { scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: DURATION.slow, ease: EASE, delay: reduced ? 0 : i * 0.04 }}
          />
        ))}
        <span className="absolute -top-1 h-5 w-px bg-foreground/50" style={{ left: `${zeroX}%` }} />
      </div>
      <ul className="num mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {segments.map((s) => (
          <li key={s.key} className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2.5 rounded-[3px]" style={{ background: colour(s.sign) }} />
            <span className="text-muted">{s.label}</span>
            <span className="font-semibold">{formatPercent(s.value)}</span>
          </li>
        ))}
        {sectorMissing && (
          <li className="text-muted">
            Sector <span className="font-semibold">not estimated</span>
          </li>
        )}
      </ul>
    </div>
  )
}
