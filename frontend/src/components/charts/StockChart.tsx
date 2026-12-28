import { line } from 'd3-shape'
import { motion } from 'motion/react'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { useCallback, useId, useMemo, useState, type KeyboardEvent } from 'react'
import { CandleChart } from '@/components/charts/CandleChart'
import { DataTableToggle } from '@/components/charts/DataTableToggle'
import { HearTrend } from '@/components/charts/HearTrend'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useAppSettings } from '@/hooks/useAppSettings'
import { useWidth } from '@/hooks/useChartHooks'
import type { ChartPoint, RangeKey, StockChart as ChartData } from '@/lib/api'
import { formatDay, formatPercent, formatRs } from '@/lib/format'
import { EASE } from '@/lib/motion'
import { niceTicks, nearestIndex, readout, stepIndex, summarizeChart, unavailableNotes, valueDomain, xAt, type Box, type StepKey } from '@/lib/stockChart'
import { cn } from '@/lib/utils'

const RANGES: RangeKey[] = ['1M', '3M', '6M', '1Y']
const STEP_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'])

interface Props {
  symbol: string
  chart: ChartData | null
  /** The range the user asked for (the chart may still show the previous one while the new one loads). */
  range: RangeKey
  onRange: (r: RangeKey) => void
  error: string | null
  retry: () => void
}

const since = (v: number | null) => (v == null ? '—' : formatPercent(v - 100))

function Table({ symbol, points }: { symbol: string; points: ChartPoint[] }) {
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={`${symbol} saved closes table`}>
      <table className="num w-full text-xs sm:text-sm">
        <caption className="sr-only">{symbol} and the KSE-100, saved closing values, both rebased to 100 on the first day</caption>
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted">
            <th scope="col" className="py-2 pr-2 font-medium sm:pr-3">Day</th>
            <th scope="col" className="px-2 py-2 text-right font-medium sm:px-3">{symbol} close</th>
            <th scope="col" className="px-2 py-2 text-right font-medium sm:px-3">{symbol} since start</th>
            <th scope="col" className="hidden px-3 py-2 text-right font-medium sm:table-cell">KSE-100 level</th>
            <th scope="col" className="py-2 pl-2 text-right font-medium sm:pl-3">KSE-100 since start</th>
          </tr>
        </thead>
        <tbody>
          {[...points].reverse().map((p) => (
            <tr key={p.date} className="border-b border-border last:border-0">
              <th scope="row" className="whitespace-nowrap py-2 pr-2 text-left font-medium sm:pr-3">{formatDay(p.date)}</th>
              <td className="whitespace-nowrap px-2 py-2 text-right sm:px-3">{formatRs(p.close, { compact: false })}</td>
              <td className="whitespace-nowrap px-2 py-2 text-right sm:px-3">{since(p.stock)}</td>
              <td className="hidden whitespace-nowrap px-3 py-2 text-right sm:table-cell">{p.index_close == null ? '—' : p.index_close.toLocaleString('en-PK', { maximumFractionDigits: 0 })}</td>
              <td className="whitespace-nowrap py-2 pl-2 text-right sm:pl-3">{since(p.index)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Plot({ symbol, chart }: { symbol: string; chart: ChartData }) {
  const reduced = useReducedMotion('tickers')
  const { ref, width } = useWidth<HTMLDivElement>()
  const points = chart.points
  const n = points.length
  const [picked, setPicked] = useState<number | null>(null)
  const [spoken, setSpoken] = useState('')
  const hintId = useId()
  const active = picked == null ? n - 1 : Math.min(picked, n - 1)
  const height = width > 0 && width < 480 ? 220 : 280
  const box: Box = { left: 48, right: 14, top: 12, bottom: 28 }
  const [lo, hi] = useMemo(() => valueDomain(points), [points])
  const y = (v: number) => box.top + ((hi - v) / (hi - lo)) * (height - box.top - box.bottom)
  const x = (i: number) => xAt(i, n, box, width)
  const base = chart.base_date ?? points[0].date
  const summary = summarizeChart(symbol, points, chart.range)
  const onPosition = useCallback((i: number | null) => setPicked(i), [])

  const path = (pick: (p: ChartPoint) => number | null) => {
    const gen = line<ChartPoint>()
      .defined((p) => pick(p) != null)
      .x((_, i) => x(i))
      .y((p) => y(pick(p) as number))
    return gen(points) ?? ''
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!STEP_KEYS.has(e.key)) return
    e.preventDefault()
    const next = stepIndex(active, n, e.key as StepKey)
    setPicked(next)
    setSpoken(readout(symbol, points[next], base)) // announced to screen readers, one point at a time
  }
  const ticks = niceTicks(lo, hi, 4)
  const first = points[0]
  const last = points[n - 1]
  const p = points[active]
  const lastIndex = [...points].reverse().find((q) => q.index != null)?.index ?? null
  const gaps = chart.index_gaps ?? 0

  return (
    <div>
      {/* The tab stop IS the chart: arrow keys step through the days, and the value is announced and shown. */}
      <div
        ref={ref}
        tabIndex={0}
        role="group"
        aria-roledescription="line chart"
        aria-label={summary}
        aria-describedby={hintId}
        onKeyDown={onKeyDown}
        onBlur={() => setPicked(null)}
        className="rounded-xl outline-offset-4"
        data-testid="stock-chart"
      >
        {width > 0 && (
          <svg
            width={width}
            height={height}
            className="block touch-pan-y select-none overflow-visible"
            aria-hidden="true"
            onPointerMove={(e) => setPicked(nearestIndex(e.clientX - e.currentTarget.getBoundingClientRect().left, n, box, width))}
            onPointerLeave={() => setPicked(null)}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line x1={box.left} x2={width - box.right} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeWidth={t === 100 ? 1.5 : 1} strokeDasharray={t === 100 ? '2 4' : undefined} />
                <text x={box.left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle" fontSize={12} fill="var(--muted)" className="num">
                  {Math.round(t * 10) / 10}
                </text>
              </g>
            ))}
            <text x={box.left} y={height - 6} fontSize={12} fill="var(--muted)" className="num">{formatDay(first.date)}</text>
            <text x={width - box.right} y={height - 6} fontSize={12} fill="var(--muted)" textAnchor="end" className="num">{formatDay(last.date)}</text>

            {/* KSE-100: grey and dashed. The stock: dark and solid. They differ by line style, not by colour alone. */}
            {!chart.index_missing && (
              <motion.path
                d={path((q) => q.index)}
                fill="none"
                stroke="var(--chart-bar)"
                strokeWidth={2}
                data-testid="index-line" // fades in: animating pathLength would replace the dashes
                strokeDasharray="7 5"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={reduced ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.7, ease: EASE, delay: 0.08 }}
              />
            )}
            {/* A saved index day between two gaps has no neighbour to join, so a line would not show it: draw a dot. */}
            {!chart.index_missing &&
              points.map((q, i) =>
                q.index != null && points[i - 1]?.index == null && points[i + 1]?.index == null ? (
                  <circle key={q.date} cx={x(i)} cy={y(q.index)} r={3} fill="var(--chart-bar)" data-testid="index-dot" />
                ) : null,
              )}
            <motion.path
              d={path((q) => q.stock)}
              fill="none"
              stroke="var(--foreground)"
              strokeWidth={2.75}
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={reduced ? false : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 0.7, ease: EASE }}
            />
            <line x1={x(active)} x2={x(active)} y1={box.top} y2={height - box.bottom} stroke="var(--muted)" strokeWidth={1} />
            {p.index != null && <circle cx={x(active)} cy={y(p.index)} r={4.5} fill="var(--chart-bar)" stroke="var(--surface)" strokeWidth={2} />}
            <circle cx={x(active)} cy={y(p.stock)} r={5.5} fill="var(--foreground)" stroke="var(--surface)" strokeWidth={2} />
          </svg>
        )}
      </div>
      <p id={hintId} className="mt-1 text-xs text-muted">
        Move across the chart, or focus it and use the left and right arrow keys, to read each saved day. Home and End jump to the first and last.
      </p>

      <p className="num mt-3 rounded-xl bg-surface-muted px-3 py-2 text-sm" data-testid="chart-readout">
        <span className="font-semibold">{formatDay(p.date)}</span> · {symbol} {formatRs(p.close, { compact: false })} (<span className="font-semibold">{since(p.stock)}</span> since {formatDay(base)})
        {p.index != null ? (
          <>
            {' '}
            · KSE-100 <span className="font-semibold">{since(p.index)}</span>
          </>
        ) : (
          !chart.index_missing && <span className="text-muted"> · KSE-100 not saved for this day</span>
        )}
      </p>
      <p aria-live="polite" role="status" className="sr-only">{spoken}</p>

      <HearTrend symbol={symbol} closes={points.map((q) => ({ date: q.date, value: q.close }))} onPosition={onPosition} />

      <ul className="num mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm" aria-label="Legend">
        <li className="flex items-center gap-2">
          <svg width="28" height="8" aria-hidden="true"><line x1="0" x2="28" y1="4" y2="4" stroke="var(--foreground)" strokeWidth="3" strokeLinecap="round" /></svg>
          <span className="font-semibold">{symbol}</span>
          <span className="text-muted">ended {since(last.stock)}</span>
        </li>
        {!chart.index_missing && (
          <li className="flex items-center gap-2">
            <svg width="28" height="8" aria-hidden="true"><line x1="0" x2="28" y1="4" y2="4" stroke="var(--chart-bar)" strokeWidth="2.5" strokeDasharray="6 4" /></svg>
            <span className="font-semibold">KSE-100</span>
            <span className="text-muted">ended {since(lastIndex)}</span>
          </li>
        )}
      </ul>
      {chart.index_missing && <p className="mt-2 text-sm text-muted">The KSE-100 line is left out: it has fewer saved days than this stock in this range.</p>}
      {!chart.index_missing && gaps > 0 && (
        <p className="mt-2 text-sm text-muted" data-testid="index-gaps">
          The KSE-100 line has gaps: no index level is saved for {gaps} of these {n} days (the app was not running then, and PSX&rsquo;s daily price file has no index row). Nothing is filled in.
        </p>
      )}
      {chart.index_estimated && (
        <p className="mt-2 text-xs text-muted">Some KSE-100 levels were worked out from index points because the portal shows no index row, so they are estimates.</p>
      )}
    </div>
  )
}

/**
 * The stock against the KSE-100 (PLAN 5, phase 7). Drawn only from closes the app saved itself; when there are
 * too few it says so and shows nothing, instead of inventing a line. Range tabs that cannot be drawn say why.
 */
export function StockChart({ symbol, chart, range, onRange, error, retry }: Props) {
  const stale = chart != null && chart.range !== range
  const notes = chart ? unavailableNotes(chart.ranges).filter((n) => chart.available || n.why !== chart.reason) : [] // the box below already says the selected range's reason
  const noteId = useId()
  const { settings, set } = useAppSettings()
  const candles = settings.chartStyle === 'candles'

  return (
    <div>
      <div role="group" aria-label="Time range" className="flex flex-wrap gap-2">
        {RANGES.map((r) => {
          const info = chart?.ranges[r]
          const off = !!info && !info.enabled
          return (
            <Button
              key={r}
              size="md"
              aria-pressed={range === r}
              aria-disabled={off || undefined} // stays focusable so the reason can be reached
              aria-describedby={off ? noteId : undefined}
              onClick={off ? undefined : () => onRange(r)}
              className={cn('min-w-14', range === r && 'border-accent ring-2 ring-accent', off && 'opacity-45')}
            >
              {r}
            </Button>
          )
        })}
      </div>
      <div role="group" aria-label="Chart style" className="mt-3 flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted">Style</span>
        {(['line', 'candles'] as const).map((v) => (
          <Button key={v} size="md" aria-pressed={settings.chartStyle === v} onClick={() => set({ chartStyle: v })}
            className={cn(settings.chartStyle === v && 'border-accent ring-2 ring-accent')}>
            {v === 'line' ? 'Line' : 'Candlestick'}
          </Button>
        ))}
      </div>
      {notes.length > 0 && (
        <p id={noteId} className="mt-2 text-sm text-muted" data-testid="range-notes">
          {notes.map((n) => (
            <span key={n.why} className="block">
              <span className="font-semibold text-foreground">{n.keys.join(', ')} unavailable:</span> {n.why}
            </span>
          ))}
        </p>
      )}

      <div className={cn('mt-4 [&_svg]:transition-opacity', stale && '[&_svg]:opacity-60')} aria-busy={stale}>
        {error && !chart ? (
          <div role="alert">
            <p className="text-sm">{error}</p>
            <Button className="mt-3" onClick={retry}>Try again</Button>
          </div>
        ) : !chart ? (
          <div role="status">
            <span className="sr-only">Loading the chart</span>
            <Skeleton className="h-[280px] rounded-xl" />
          </div>
        ) : !chart.available ? (
          <div className="rounded-xl border border-dashed border-border p-5" data-testid="chart-collecting">
            <p className="font-semibold">Collecting data: {chart.saved_in_range} of {chart.needed} saved days</p>
            <p className="mt-1 max-w-prose text-sm text-muted">
              {chart.reason ?? 'There are not enough saved closing prices to draw a line yet.'} Closing prices come from PSX's daily market summary
              file, read in the background for each trading day, so the chart fills in by itself. Nothing is estimated or filled in.
            </p>
          </div>
        ) : candles && chart.candles_available ? (
          <CandleChart symbol={symbol} candles={chart.candles} range={chart.range} />
        ) : (
          <>
            {candles && (
              <div role="status" className="mb-4 rounded-xl border border-dashed border-border p-4" data-testid="candles-unavailable">
                <p className="font-semibold">Candlestick view is not available for {symbol}</p>
                <p className="mt-1 max-w-prose text-sm text-muted">
                  {chart.candles_reason ?? 'Open, high and low prices are not saved for this stock.'} Showing the line chart instead. Nothing is estimated.
                </p>
              </div>
            )}
            <DataTableToggle chart={<Plot key={chart.range} symbol={symbol} chart={chart} />} table={<Table symbol={symbol} points={chart.points} />} noun="chart" />
          </>
        )}
      </div>
    </div>
  )
}
