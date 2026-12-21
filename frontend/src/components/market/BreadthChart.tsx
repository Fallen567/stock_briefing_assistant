import { scaleLinear, scaleTime } from 'd3-scale'
import { area, line } from 'd3-shape'
import { useId, useMemo, useState, type KeyboardEvent } from 'react'
import { DataTableToggle } from '@/components/charts/DataTableToggle'
import { useWidth } from '@/hooks/useChartHooks'
import { formatDay } from '@/lib/format'
import type { BreadthPoint } from '@/lib/market'

const H = 220
const M = { top: 12, right: 12, bottom: 26, left: 40 }

/**
 * Market breadth over time: on each saved trading day, the share of moving shares that rose. Above the middle line
 * more shares rose than fell; below it, more fell. Blue fill above, orange below, plus the ▲/▼ words in the readout.
 * Keyboard: focus the chart, then Left/Right (Home/End) walk the days.
 */
export function BreadthChart({ points }: { points: BreadthPoint[] }) {
  const pts = useMemo(() => points.filter((p) => p.up_share != null) as (BreadthPoint & { up_share: number })[], [points])
  const { ref, width } = useWidth<HTMLDivElement>()
  const [i, setI] = useState<number | null>(null)
  const clipUp = useId()
  const clipDown = useId()
  const w = Math.max(width, 0)
  const x = scaleTime()
    .domain(pts.length ? [new Date(pts[0].date), new Date(pts[pts.length - 1].date)] : [new Date(0), new Date(1)])
    .range([M.left, w - M.right])
  const y = scaleLinear().domain([0, 100]).range([H - M.bottom, M.top])
  const at = (p: (typeof pts)[number]) => x(new Date(p.date))
  const path = line<(typeof pts)[number]>().x(at).y((p) => y(p.up_share))(pts) ?? ''
  const fill = area<(typeof pts)[number]>().x(at).y0(y(50)).y1((p) => y(p.up_share))(pts) ?? ''
  const sel = i == null ? null : pts[i]
  const broadUp = pts.filter((p) => p.up_share >= 65).length
  const broadDown = pts.filter((p) => p.up_share <= 35).length
  const summary = pts.length
    ? `Market breadth over ${pts.length} saved trading days, from ${formatDay(pts[0].date)} to ${formatDay(pts[pts.length - 1].date)}. On ${broadUp} days at least two in three moving shares rose; on ${broadDown} days at least two in three fell.`
    : 'No saved days yet.'
  const readout = (p: (typeof pts)[number]) =>
    `${formatDay(p.date)}: ${p.up} rose, ${p.down} fell, ${p.flat} unchanged. ${p.up_share >= 50 ? '▲ more rose' : '▼ more fell'} (${p.up_share.toFixed(0)}% of moving shares rose).`

  const onKey = (e: KeyboardEvent) => {
    if (!pts.length) return
    const cur = i ?? pts.length - 1
    let n = cur
    if (e.key === 'ArrowLeft') n = Math.max(0, cur - 1)
    else if (e.key === 'ArrowRight') n = Math.min(pts.length - 1, cur + 1)
    else if (e.key === 'Home') n = 0
    else if (e.key === 'End') n = pts.length - 1
    else return
    e.preventDefault()
    setI(n)
  }

  const chart = (
    <figure className="m-0">
      <div ref={ref} className="w-full">
        {w > 0 && pts.length > 1 && (
          <svg
            width={w}
            height={H}
            tabIndex={0}
            role="img"
            aria-label={`${summary} Use the left and right arrow keys to read each day.`}
            className="block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-accent"
            onKeyDown={onKey}
            onMouseMove={(e) => {
              const box = (e.currentTarget as SVGSVGElement).getBoundingClientRect()
              const t = x.invert(e.clientX - box.left).getTime()
              let best = 0
              pts.forEach((p, k) => {
                if (Math.abs(new Date(p.date).getTime() - t) < Math.abs(new Date(pts[best].date).getTime() - t)) best = k
              })
              setI(best)
            }}
            onMouseLeave={() => setI(null)}
            data-testid="breadth-chart"
          >
            <defs>
              <clipPath id={clipUp}>
                <rect x={0} y={0} width={w} height={y(50)} />
              </clipPath>
              <clipPath id={clipDown}>
                <rect x={0} y={y(50)} width={w} height={H - y(50)} />
              </clipPath>
            </defs>
            {[0, 50, 100].map((v) => (
              <g key={v}>
                <line x1={M.left} x2={w - M.right} y1={y(v)} y2={y(v)} stroke="var(--border)" strokeDasharray={v === 50 ? '0' : '3 3'} />
                <text x={M.left - 6} y={y(v) + 4} textAnchor="end" fontSize={11} fill="var(--muted)">
                  {v}%
                </text>
              </g>
            ))}
            <path d={fill} fill="var(--gain)" opacity={0.25} clipPath={`url(#${clipUp})`} />
            <path d={fill} fill="var(--loss)" opacity={0.25} clipPath={`url(#${clipDown})`} />
            <path d={path} fill="none" stroke="var(--foreground)" strokeWidth={1.25} opacity={0.8} />
            {x.ticks(Math.max(2, Math.floor(w / 110))).map((t) => (
              <text key={t.toISOString()} x={x(t)} y={H - 6} textAnchor="middle" fontSize={11} fill="var(--muted)">
                {t.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' })}
              </text>
            ))}
            {sel && (
              <g pointerEvents="none">
                <line x1={at(sel)} x2={at(sel)} y1={M.top} y2={H - M.bottom} stroke="var(--accent)" strokeWidth={1.5} />
                <circle cx={at(sel)} cy={y(sel.up_share)} r={4} fill="var(--accent)" />
              </g>
            )}
          </svg>
        )}
      </div>
      <p className="mt-2 min-h-10 text-sm" aria-live="polite" data-testid="breadth-readout">
        {sel ? readout(sel) : <span className="text-muted">Point at the chart, or focus it and use the arrow keys, to read a day.</span>}
      </p>
      <p className="text-xs text-muted">Above the line: more shares rose than fell. Below: more fell. The middle line is half and half.</p>
    </figure>
  )
  const table = (
    <div className="max-h-96 overflow-auto" tabIndex={0} role="region" aria-label="Market breadth table">
      <table className="num w-full text-sm" data-testid="breadth-table">
        <caption className="sr-only">How many shares rose, fell or stayed unchanged on each saved trading day, newest first</caption>
        <thead className="sticky top-0 bg-surface">
          <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
            <th scope="col" className="py-2 pr-3 font-semibold">Day</th>
            <th scope="col" className="py-2 pr-3 text-right font-semibold">Rose ▲</th>
            <th scope="col" className="py-2 pr-3 text-right font-semibold">Fell ▼</th>
            <th scope="col" className="py-2 text-right font-semibold">Share that rose</th>
          </tr>
        </thead>
        <tbody>
          {[...pts].reverse().map((p) => (
            <tr key={p.date} className="border-b border-border last:border-0">
              <th scope="row" className="py-1.5 pr-3 text-left font-medium">{formatDay(p.date)}</th>
              <td className="py-1.5 pr-3 text-right">{p.up}</td>
              <td className="py-1.5 pr-3 text-right">{p.down}</td>
              <td className="py-1.5 text-right">{p.up_share.toFixed(0)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
  if (pts.length < 2) return <p className="text-sm text-muted">Breadth needs at least two saved trading days.</p>
  return <DataTableToggle chart={chart} table={table} />
}
