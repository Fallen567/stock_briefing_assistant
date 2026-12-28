import { line } from 'd3-shape'
import { motion } from 'motion/react'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { useState } from 'react'
import { useWidth } from '@/hooks/useChartHooks'
import { formatDay } from '@/lib/format'
import { DURATION, EASE } from '@/lib/motion'
import { collectingText, MIN_TREND_POINTS } from '@/lib/trend'

export interface TrendPoint {
  date: string
  value: number
}

interface Props {
  points: TrendPoint[]
  /** What the line shows, for the accessible name: "Portfolio value" */
  label: string
  /** How to write a value in the text alternative: formatRs, formatRs... */
  format: (n: number) => string
  height?: number
  width?: number
  /** Short wording for table cells. */
  compact?: boolean
  minPoints?: number
}

/**
 * A small trend line (the "shape" of recent days, not a chart to read values from). A 2px line in a
 * quiet colour, a dot on the latest value with a surface-coloured ring, and a "Show values" table so
 * the numbers are never only in the picture.
 */
export function Sparkline({ points, label, format, height = 56, width, compact = false, minPoints = MIN_TREND_POINTS }: Props) {
  const reduced = useReducedMotion('tickers')
  const { ref, width: measuredWidth } = useWidth<HTMLDivElement>()
  const [table, setTable] = useState(false)
  const w = width ?? measuredWidth

  if (points.length < minPoints) {
    return (
      <p className={compact ? 'text-xs text-muted' : 'text-sm text-muted'} data-testid="trend-collecting">
        {collectingText(points.length, minPoints, compact)}
      </p>
    )
  }

  const values = points.map((p) => p.value)
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const pad = 6
  const x = (i: number) => pad + (i * (w - 2 * pad)) / (points.length - 1)
  const y = (v: number) => (hi === lo ? height / 2 : height - pad - ((v - lo) / (hi - lo)) * (height - 2 * pad))
  const path = line<TrendPoint>().x((_, i) => x(i)).y((p) => y(p.value))(points) ?? ''
  const last = points[points.length - 1]
  const summary = `${label}: ${points.length} saved days, from ${format(points[0].value)} on ${formatDay(points[0].date)} to ${format(last.value)} on ${formatDay(last.date)}.`

  return (
    <div ref={ref} className="w-full" style={width ? { width } : undefined}>
      {w > 0 && (
        <svg role="img" aria-label={summary} width={w} height={height} className="block overflow-visible">
          <motion.path
            d={path}
            fill="none"
            stroke="var(--chart-bar)"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={reduced ? false : { pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.7, ease: EASE }}
          />
          <motion.circle
            cx={x(points.length - 1)}
            cy={y(last.value)}
            r={4}
            fill="var(--foreground)"
            stroke="var(--surface)"
            strokeWidth={2}
            initial={reduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: reduced ? 0 : 0.7, duration: DURATION.fast }}
          />
        </svg>
      )}
      {!compact && (
        <>
          <button
            type="button"
            aria-expanded={table}
            onClick={() => setTable((v) => !v)}
            className="mt-1 min-h-11 cursor-pointer rounded-lg px-2 text-xs font-medium text-muted hover:bg-surface-muted hover:text-foreground"
          >
            {table ? 'Hide values' : 'Show values'}
          </button>
          {table && (
            <table className="num mt-1 w-full max-w-xs text-xs">
              <caption className="sr-only">{label}, saved days</caption>
              <thead>
                <tr className="text-left text-muted">
                  <th scope="col" className="py-1 font-medium">Day</th>
                  <th scope="col" className="py-1 text-right font-medium">Value</th>
                </tr>
              </thead>
              <tbody>
                {points.map((p) => (
                  <tr key={p.date} className="border-t border-border">
                    <td className="py-1">{formatDay(p.date)}</td>
                    <td className="py-1 text-right">{format(p.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  )
}
