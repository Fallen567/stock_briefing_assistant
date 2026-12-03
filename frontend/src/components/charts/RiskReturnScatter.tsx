import { useId, useMemo, useState, type KeyboardEvent } from 'react'
import { DataTableToggle } from '@/components/charts/DataTableToggle'
import { useWidth } from '@/hooks/useChartHooks'
import type { RelationPoint, Relations } from '@/lib/api'
import { formatDay } from '@/lib/format'
import { niceTicks } from '@/lib/stockChart'
import { describePoint, GRID_KEYS, nextPoint, placeLabels, scatterDomain, type GridKey, type PlotBox } from '@/lib/relations'

type Scatter = Relations['scatter']

const pct = (v: number, signed = false) => (signed && Math.abs(v) >= 0.005 ? `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}%` : `${Math.abs(v).toFixed(2)}%`)

function Table({ s }: { s: Scatter }) {
  const rows = [...s.points, ...(s.benchmark ? [s.benchmark] : [])]
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={"Swing and change table"}>
      <table className="num w-full text-sm">
        <caption className="sr-only">Typical daily swing and change over the period for each holding</caption>
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted">
            <th scope="col" className="py-2 pr-3 font-medium">Stock</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Typical daily swing</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Change over the period</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Daily changes</th>
            <th scope="col" className="py-2 pl-3 font-medium">Period</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.symbol} className="border-b border-border last:border-0">
              <th scope="row" className="whitespace-nowrap py-2 pr-3 text-left font-medium">{p.symbol === 'KSE100' ? 'KSE-100' : p.symbol}</th>
              <td className="whitespace-nowrap px-3 py-2 text-right">{pct(p.volatility_pct ?? 0)}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right font-semibold">
                {(p.return_pct ?? 0) > 0.005 ? '▲ ' : (p.return_pct ?? 0) < -0.005 ? '▼ ' : ''}{pct(p.return_pct ?? 0, true)}
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-right">{p.n}</td>
              <td className="whitespace-nowrap py-2 pl-3 text-muted">{formatDay(p.from ?? '')} to {formatDay(p.to ?? '')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Plot({ s }: { s: Scatter }) {
  const { ref, width } = useWidth<HTMLDivElement>()
  const hintId = useId()
  const all = useMemo<RelationPoint[]>(() => [...s.points, ...(s.benchmark ? [s.benchmark] : [])], [s.points, s.benchmark])
  const [active, setActive] = useState(-1)
  const [spoken, setSpoken] = useState('')
  const height = width > 0 && width < 480 ? 300 : 360
  const box: PlotBox = { left: 68, right: 16, top: 14, bottom: 46 }
  const dom = useMemo(() => scatterDomain(all as { volatility_pct: number; return_pct: number }[]), [all])
  const x = (v: number) => box.left + ((v - dom.x[0]) / (dom.x[1] - dom.x[0])) * (width - box.left - box.right)
  const y = (v: number) => box.top + ((dom.y[1] - v) / (dom.y[1] - dom.y[0])) * (height - box.top - box.bottom)
  const labels = useMemo(
    () => (width > 0 ? placeLabels(all.map((p) => ({ symbol: p.symbol === 'KSE100' ? 'KSE-100' : p.symbol, x: x(p.volatility_pct ?? 0), y: y(p.return_pct ?? 0) })), width - box.right, box.left) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, width, height],
  )
  const xt = niceTicks(dom.x[0], dom.x[1], 4)
  const yt = niceTicks(dom.y[0], dom.y[1], 4)
  const shown = active >= 0 ? all[active] : null

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!GRID_KEYS.has(e.key)) return
    e.preventDefault()
    const next = nextPoint(all, active, e.key as GridKey)
    setActive(next)
    if (next >= 0) setSpoken(describePoint(all[next]))
  }

  return (
    <div>
      <div
        ref={ref}
        tabIndex={0}
        role="group"
        aria-roledescription="scatter chart"
        aria-label={s.summary ?? 'Risk and return of your holdings'}
        aria-describedby={hintId}
        onKeyDown={onKeyDown}
        onFocus={() => active < 0 && all.length > 0 && setActive(nextPoint(all, -1, 'Home'))}
        onBlur={() => setActive(-1)}
        className="rounded-xl outline-offset-4"
        data-testid="scatter"
      >
        {width > 0 && (
          <svg width={width} height={height} className="block overflow-visible" aria-hidden="true">
            {yt.map((t) => (
              <g key={`y${t}`}>
                <line x1={box.left} x2={width - box.right} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeWidth={Math.abs(t) < 1e-9 ? 1.5 : 1} strokeDasharray={Math.abs(t) < 1e-9 ? '3 4' : undefined} />
                <text x={box.left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle" fontSize={12} fill="var(--muted)" className="num">
                  {t > 0.0001 ? '+' : t < -0.0001 ? '−' : ''}{Math.abs(t).toFixed(Math.abs(t) < 10 ? 1 : 0)}%
                </text>
              </g>
            ))}
            {xt.map((t) => (
              <text key={`x${t}`} x={x(t)} y={height - box.bottom + 18} textAnchor="middle" fontSize={12} fill="var(--muted)" className="num">{t.toFixed(t < 10 ? 1 : 0)}%</text>
            ))}
            <text x={box.left + (width - box.left - box.right) / 2} y={height - 6} textAnchor="middle" fontSize={12} fill="var(--foreground)" fontWeight={600}>
              Typical daily swing (volatility) →
            </text>
            <text transform={`translate(14 ${box.top + (height - box.top - box.bottom) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12} fill="var(--foreground)" fontWeight={600}>
              Change over the period →
            </text>
            {labels.map((l, i) => {
              const p = all[all.findIndex((q) => (q.symbol === 'KSE100' ? 'KSE-100' : q.symbol) === l.symbol)]
              const bench = p?.symbol === 'KSE100'
              const isActive = shown?.symbol === p?.symbol
              return (
                <g key={l.symbol} data-testid={bench ? 'scatter-benchmark' : 'scatter-point'} data-symbol={l.symbol}>
                  {(l.ly !== l.y) && <line x1={l.x} y1={l.y} x2={l.lx} y2={l.ly} stroke="var(--muted)" strokeWidth={1} />}
                  {bench ? (
                    <rect x={l.x - 6} y={l.y - 6} width={12} height={12} transform={`rotate(45 ${l.x} ${l.y})`} fill="var(--surface)" stroke="var(--foreground)" strokeWidth={2.25} />
                  ) : (
                    <circle cx={l.x} cy={l.y} r={isActive ? 8 : 6.5} fill="var(--chart-bar)" stroke="var(--surface)" strokeWidth={2} />
                  )}
                  {isActive && <circle cx={l.x} cy={l.y} r={11} fill="none" stroke="var(--accent)" strokeWidth={2.5} />}
                  <text x={l.lx} y={l.ly} dy="0.34em" textAnchor={l.anchor} fontSize={12} fontWeight={isActive ? 700 : 600} fill="var(--foreground)" paintOrder="stroke" stroke="var(--surface)" strokeWidth={3} onPointerEnter={() => setActive(i >= 0 ? all.findIndex((q) => (q.symbol === 'KSE100' ? 'KSE-100' : q.symbol) === l.symbol) : -1)}>
                    {l.symbol}
                  </text>
                </g>
              )
            })}
          </svg>
        )}
      </div>
      <p id={hintId} className="mt-1 text-xs text-muted">Focus the chart and use the arrow keys to move from stock to stock: left and right by swing, up and down by change.</p>
      <p className="mt-3 min-h-10 rounded-xl bg-surface-muted px-3 py-2 text-sm" data-testid="scatter-readout">
        {shown ? describePoint(shown) : 'Focus the chart or move the pointer over a stock to read its numbers.'}
      </p>
      <p role="status" aria-live="polite" className="sr-only">{spoken}</p>
      <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm" aria-label="Legend">
        <li className="flex items-center gap-2"><svg width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="var(--chart-bar)" /></svg> Your stocks</li>
        {s.benchmark && (
          <li className="flex items-center gap-2">
            <svg width="16" height="16" aria-hidden="true"><rect x="3" y="3" width="10" height="10" transform="rotate(45 8 8)" fill="var(--surface)" stroke="var(--foreground)" strokeWidth="2" /></svg>
            KSE-100{s.benchmark.estimated ? ' (some levels estimated)' : ''}
          </li>
        )}
        <li className="text-muted">The dashed line is no change over the period. Position is a description of the past, not a rating.</li>
      </ul>
    </div>
  )
}

/** Each holding by how much it usually swings in a day (across) and how far it moved over the period (up). */
export function RiskReturnScatter({ s }: { s: Scatter }) {
  return <DataTableToggle chart={<Plot s={s} />} table={<Table s={s} />} noun="chart" />
}
