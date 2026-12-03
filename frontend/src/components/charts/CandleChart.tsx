import { useCallback, useId, useState, type KeyboardEvent } from 'react'
import { DataTableToggle } from '@/components/charts/DataTableToggle'
import { HearTrend } from '@/components/charts/HearTrend'
import { useMode, useWidth } from '@/hooks/useChartHooks'
import type { Candle } from '@/lib/api'
import { PALETTE } from '@/lib/chart'
import { formatDay, formatPercent } from '@/lib/format'
import { candleMove, describeCandle, rs, summarizeCandles } from '@/lib/candles'
import { niceTicks, nearestIndex, stepIndex, xAt, type Box, type StepKey } from '@/lib/stockChart'

const STEP_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'])
function Table({ symbol, candles }: { symbol: string; candles: Candle[] }) {
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={`${symbol} daily prices table`}>
      <table className="num w-full text-xs sm:text-sm">
        <caption className="sr-only">{symbol} daily open, high, low and close prices saved by the app</caption>
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted">
            <th scope="col" className="py-2 pr-2 font-medium">Day</th>
            {['Open', 'High', 'Low', 'Close'].map((h) => (
              <th key={h} scope="col" className="px-2 py-2 text-right font-medium">{h}</th>
            ))}
            <th scope="col" className="py-2 pl-2 text-right font-medium">Open to close</th>
          </tr>
        </thead>
        <tbody>
          {[...candles].reverse().map((c) => {
            const mv = candleMove(c)
            return (
              <tr key={c.date} className="border-b border-border last:border-0">
                <th scope="row" className="whitespace-nowrap py-2 pr-2 text-left font-medium">{formatDay(c.date)}</th>
                <td className="whitespace-nowrap px-2 py-2 text-right">{rs(c.open)}</td>
                <td className="whitespace-nowrap px-2 py-2 text-right">{rs(c.high)}</td>
                <td className="whitespace-nowrap px-2 py-2 text-right">{rs(c.low)}</td>
                <td className="whitespace-nowrap px-2 py-2 text-right">{rs(c.close)}</td>
                <td className="whitespace-nowrap py-2 pl-2 text-right font-semibold">{mv > 0.005 ? '▲ ' : mv < -0.005 ? '▼ ' : ''}{formatPercent(mv)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function Plot({ symbol, candles, range }: { symbol: string; candles: Candle[]; range: string }) {
  const { ref, width } = useWidth<HTMLDivElement>()
  const mode = useMode()
  const n = candles.length
  const [picked, setPicked] = useState<number | null>(null)
  const [spoken, setSpoken] = useState('')
  const hintId = useId()
  const active = picked == null ? n - 1 : Math.min(picked, n - 1)
  const height = width > 0 && width < 480 ? 240 : 300
  const box: Box = { left: 62, right: 14, top: 12, bottom: 28 }
  const lo = Math.min(...candles.map((c) => c.low))
  const hi = Math.max(...candles.map((c) => c.high))
  const pad = Math.max((hi - lo) * 0.08, 0.01)
  const dLo = lo - pad
  const dHi = hi + pad
  const y = (v: number) => box.top + ((dHi - v) / (dHi - dLo)) * (height - box.top - box.bottom)
  const x = (i: number) => xAt(i, n, box, width)
  const slot = n > 1 ? (width - box.left - box.right) / (n - 1) : 20
  const bodyW = Math.max(3, Math.min(16, slot * 0.62))
  const ticks = niceTicks(dLo, dHi, 4)
  const palette = PALETTE[mode]
  const onPosition = useCallback((i: number | null) => setPicked(i), [])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!STEP_KEYS.has(e.key)) return
    e.preventDefault()
    const next = stepIndex(active, n, e.key as StepKey)
    setPicked(next)
    setSpoken(describeCandle(symbol, candles[next]))
  }
  const c = candles[active]
  const mv = candleMove(c)

  return (
    <div>
      <div
        ref={ref}
        tabIndex={0}
        role="group"
        aria-roledescription="candlestick chart"
        aria-label={summarizeCandles(symbol, candles, range)}
        aria-describedby={hintId}
        onKeyDown={onKeyDown}
        onBlur={() => setPicked(null)}
        className="rounded-xl outline-offset-4"
        data-testid="candle-chart"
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
                <line x1={box.left} x2={width - box.right} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeWidth={1} />
                <text x={box.left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle" fontSize={12} fill="var(--muted)" className="num">
                  {t.toLocaleString('en-PK', { maximumFractionDigits: 2 })}
                </text>
              </g>
            ))}
            <text x={box.left} y={height - 6} fontSize={12} fill="var(--muted)" className="num">{formatDay(candles[0].date)}</text>
            <text x={width - box.right} y={height - 6} fontSize={12} fill="var(--muted)" textAnchor="end" className="num">{formatDay(candles[n - 1].date)}</text>
            <line x1={x(active)} x2={x(active)} y1={box.top} y2={height - box.bottom} stroke="var(--muted)" strokeWidth={1} strokeDasharray="2 3" />
            {candles.map((k, i) => {
              const up = k.close >= k.open
              const color = up ? palette.gain : palette.loss
              const top = y(Math.max(k.open, k.close))
              const h = Math.max(1.5, Math.abs(y(k.open) - y(k.close)))
              return (
                <g key={k.date} data-testid="candle" data-up={up}>
                  <line x1={x(i)} x2={x(i)} y1={y(k.high)} y2={y(k.low)} stroke={color} strokeWidth={1.5} />
                  {/* Up candles are hollow, down candles are filled: direction is readable without colour. */}
                  <rect
                    x={x(i) - bodyW / 2}
                    y={top}
                    width={bodyW}
                    height={h}
                    rx={1.5}
                    fill={up ? 'var(--surface)' : color}
                    stroke={color}
                    strokeWidth={1.75}
                    opacity={i === active ? 1 : 0.9}
                  />
                </g>
              )
            })}
          </svg>
        )}
      </div>
      <p id={hintId} className="mt-1 text-xs text-muted">
        Move across the chart, or focus it and use the left and right arrow keys, to read each day. Home and End jump to the first and last.
      </p>
      <p className="num mt-3 rounded-xl bg-surface-muted px-3 py-2 text-sm" data-testid="candle-readout">
        <span className="font-semibold">{formatDay(c.date)}</span> · open {rs(c.open)} · high {rs(c.high)} · low {rs(c.low)} · close {rs(c.close)} ·{' '}
        <span className="font-semibold">{mv > 0.005 ? '▲ ' : mv < -0.005 ? '▼ ' : ''}{formatPercent(mv)}</span> from the open
      </p>
      <p aria-live="polite" role="status" className="sr-only">{spoken}</p>
      <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm" aria-label="Legend">
        <li className="flex items-center gap-2">
          <svg width="16" height="22" aria-hidden="true"><line x1="8" x2="8" y1="1" y2="21" stroke={palette.gain} strokeWidth="1.5" /><rect x="3" y="6" width="10" height="10" rx="1.5" fill="var(--surface)" stroke={palette.gain} strokeWidth="1.75" /></svg>
          <span>▲ Hollow: closed at or above the open</span>
        </li>
        <li className="flex items-center gap-2">
          <svg width="16" height="22" aria-hidden="true"><line x1="8" x2="8" y1="1" y2="21" stroke={palette.loss} strokeWidth="1.5" /><rect x="3" y="6" width="10" height="10" rx="1.5" fill={palette.loss} stroke={palette.loss} strokeWidth="1.75" /></svg>
          <span>▼ Filled: closed below the open</span>
        </li>
        <li className="text-muted">The thin line is the day&rsquo;s highest and lowest price.</li>
      </ul>
      <HearTrend symbol={symbol} closes={candles.map((k) => ({ date: k.date, value: k.close }))} onPosition={onPosition} />
    </div>
  )
}

/** Candlesticks from REAL saved open, high, low and close prices only. The caller checks they exist. */
export function CandleChart({ symbol, candles, range }: { symbol: string; candles: Candle[]; range: string }) {
  return (
    <DataTableToggle
      chart={<Plot key={range} symbol={symbol} candles={candles} range={range} />}
      table={<Table symbol={symbol} candles={candles} />}
      noun="chart"
    />
  )
}
