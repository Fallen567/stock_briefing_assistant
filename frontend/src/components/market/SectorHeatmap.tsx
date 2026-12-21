import { ChevronLeft } from 'lucide-react'
import { motion } from 'motion/react'
import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { DataTableToggle } from '@/components/charts/DataTableToggle'
import { Delta } from '@/components/Delta'
import { Button } from '@/components/ui/button'
import { useMode, useWidth } from '@/hooks/useChartHooks'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { COLOR_RANGE_PCT, dayLabel, labelPlan, layoutTreemap, nextTile, readableInk, tileFill, type Tile } from '@/lib/chart'
import { formatRs } from '@/lib/format'
import { companyTiles, sectorTiles, type SectorToday } from '@/lib/market'
import { DURATION, EASE } from '@/lib/motion'

const spoken = (pct: number | null) =>
  pct == null ? 'no move available' : `${pct > 0.005 ? 'up' : pct < -0.005 ? 'down' : 'unchanged'} ${Math.abs(pct).toFixed(2)} percent`

function Legend({ mode }: { mode: 'light' | 'dark' }) {
  const stops = [-3, -2, -1, 0, 1, 2, 3].map((v) => tileFill(v, mode)).join(', ')
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted" data-testid="sector-legend">
      <span className="font-medium text-foreground">Today&rsquo;s move</span>
      <span className="num">▼ −{COLOR_RANGE_PCT}% or lower</span>
      <span aria-hidden="true" className="h-3 w-40 rounded-full" style={{ background: `linear-gradient(to right, ${stops})` }} />
      <span className="num">▲ +{COLOR_RANGE_PCT}% or higher</span>
      <span>· Size: market value</span>
    </div>
  )
}

/**
 * The whole market as a treemap (Shneiderman's mantra: overview first, zoom and filter, details on demand):
 * first every sector (size = the companies' total market value, colour = their size-weighted move today), then, after
 * Enter or a click, that sector's companies; Enter on a company opens its page. Arrow keys move between tiles; a
 * table twin holds the same numbers.
 */
export function SectorHeatmap({ sectors }: { sectors: SectorToday[] }) {
  const mode = useMode()
  const reduced = useReducedMotion()
  const navigate = useNavigate()
  const tipId = useId()
  const { ref, width } = useWidth<HTMLDivElement>()
  const [open, setOpen] = useState<string | null>(null)
  const [focus, setFocus] = useState<string | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [tabStop, setTabStop] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const nodes = useRef(new Map<string, SVGGElement>())

  const current = open ? sectors.find((s) => s.sector === open) ?? null : null
  const items = useMemo(() => (current ? companyTiles(current) : sectorTiles(sectors)), [current, sectors])
  const height = width < 520 ? Math.max(340, Math.round(width * 1.1)) : 420
  const { tiles } = useMemo(() => (width > 0 ? layoutTreemap(items, width, height, { sectorLabel: 0 }) : { tiles: [] as Tile[] }), [items, width, height])
  const stop = tabStop && tiles.some((t) => t.symbol === tabStop) ? tabStop : tiles[0]?.symbol
  const active = hover ?? focus
  const activeTile = tiles.find((t) => t.symbol === active)
  const sectorOf = (name: string) => sectors.find((s) => s.sector === name)

  const describe = (t: Tile) => {
    if (current) return `${t.symbol}, ${t.name}: ${spoken(t.change_pct)} today, ${t.weight_pct.toFixed(0)}% of the sector's market value.`
    const s = sectorOf(t.symbol)
    return `${t.symbol}: ${spoken(t.change_pct)} on average today; ${s?.up ?? 0} companies rose and ${s?.down ?? 0} fell; ${t.weight_pct.toFixed(1)}% of the market's value. Press Enter to see its companies.`
  }
  const activate = (t: Tile) => {
    if (current) return void navigate(`/stock/${t.symbol}`)
    setOpen(t.symbol)
    setTabStop(null)
    setAnnouncement(`Showing the companies in ${t.symbol}. Use Back to all sectors to return.`)
  }
  const goTo = (t: Tile) => {
    setTabStop(t.symbol)
    nodes.current.get(t.symbol)?.focus()
  }
  const onKeyDown = (e: KeyboardEvent, t: Tile) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      activate(t)
    } else if (e.key === 'Escape' && current) {
      e.preventDefault()
      setOpen(null)
    } else if (e.key.startsWith('Arrow')) {
      e.preventDefault()
      const next = nextTile(tiles, t, e.key as 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown')
      if (next) goTo(next)
    }
  }

  const up = sectors.filter((s) => (s.change_pct ?? 0) > 0.005).length
  const down = sectors.filter((s) => (s.change_pct ?? 0) < -0.005).length
  const summary = current
    ? `${current.sector}: ${current.count} companies, ${current.up} rose and ${current.down} fell; on average ${spoken(current.change_pct)}, weighted by size.`
    : `${sectors.length} sectors: ${up} rose on average and ${down} fell, weighted by company size.`

  const chart = (
    <figure className="m-0">
      <div className="mb-2 flex min-h-11 flex-wrap items-center gap-2">
        {current ? (
          <>
            <Button size="md" onClick={() => setOpen(null)} data-testid="sector-back">
              <ChevronLeft aria-hidden="true" size={18} />
              Back to all sectors
            </Button>
            <p className="text-sm">
              <span className="font-semibold">{current.sector}</span>{' '}
              {current.change_pct != null && <Delta value={current.change_pct} />}{' '}
              <span className="text-muted">
                · {current.up} rose, {current.down} fell
              </span>
            </p>
          </>
        ) : (
          <p className="text-sm text-muted">Select a sector to see its companies.</p>
        )}
      </div>
      <div ref={ref} className="relative w-full" style={{ height }}>
        {width > 0 && (
          <svg width={width} height={height} role="group" aria-label={`Market heatmap. ${summary} Use the arrow keys to move and Enter to ${current ? 'open a company' : 'open a sector'}.`} className="block" data-testid="sector-heatmap" data-level={current ? 'companies' : 'sectors'}>
            {tiles.map((t, i) => {
              const w = t.x1 - t.x0
              const h = t.y1 - t.y0
              const fill = tileFill(t.change_pct, mode)
              const ink = readableInk(fill)
              const label = current ? t.symbol : t.symbol
              const plan = labelPlan(w, h, label.length > 18 ? label.slice(0, 18) : label, dayLabel(t.change_pct))
              const dim = active != null && active !== t.symbol
              return (
                <motion.g
                  key={`${open ?? 'all'}-${t.symbol}`}
                  style={{ transformOrigin: `${(t.x0 + t.x1) / 2}px ${(t.y0 + t.y1) / 2}px` }}
                  initial={reduced ? false : { opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: DURATION.slow, ease: EASE, delay: reduced ? 0 : Math.min(i * 0.015, 0.3) }}
                >
                  <g
                    ref={(el) => {
                      if (el) nodes.current.set(t.symbol, el)
                      else nodes.current.delete(t.symbol)
                    }}
                    className="tile cursor-pointer"
                    role={current ? 'link' : 'button'}
                    tabIndex={t.symbol === stop ? 0 : -1}
                    aria-label={`${plan.pct ? `${label} ${dayLabel(t.change_pct)}` : label}, ${t.name}`}
                    aria-describedby={active === t.symbol ? tipId : undefined}
                    data-tile=""
                    data-name={t.symbol}
                    style={{ opacity: dim ? 0.35 : 1, transition: 'opacity 150ms ease-out' }}
                    onMouseEnter={() => setHover(t.symbol)}
                    onMouseLeave={() => setHover(null)}
                    onFocus={() => {
                      setFocus(t.symbol)
                      setTabStop(t.symbol)
                      setAnnouncement(describe(t))
                    }}
                    onBlur={() => setFocus(null)}
                    onKeyDown={(e) => onKeyDown(e, t)}
                    onClick={() => activate(t)}
                  >
                    <rect x={t.x0} y={t.y0} width={w} height={h} rx={4} fill={fill} />
                    {plan.symbol && (
                      <text x={t.x0 + 8} y={t.y0 + 20} fontSize={13} fontWeight={700} fill={ink} pointerEvents="none">
                        {label.length > 18 ? `${label.slice(0, 17)}…` : label}
                      </text>
                    )}
                    {plan.pct && (
                      <text x={t.x0 + 8} y={t.y0 + 37} fontSize={12} fontWeight={600} fill={ink} pointerEvents="none" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {dayLabel(t.change_pct)}
                      </text>
                    )}
                    <rect className="tile-ring" x={t.x0 + 1.5} y={t.y0 + 1.5} width={Math.max(w - 3, 0)} height={Math.max(h - 3, 0)} rx={3} fill="none" strokeWidth={3} pointerEvents="none" />
                  </g>
                </motion.g>
              )
            })}
          </svg>
        )}
        {activeTile && (
          <div
            id={tipId}
            role="tooltip"
            className="pointer-events-none absolute z-10 w-60 rounded-xl border border-border bg-surface p-3 text-sm shadow-card"
            style={{
              left: Math.min(Math.max(activeTile.x0, 0), Math.max(width - 240, 0)),
              top: activeTile.y1 + 8 + 120 > height ? Math.max(activeTile.y0 - 120, 0) : activeTile.y1 + 8,
            }}
          >
            <p className="font-bold">{activeTile.symbol}</p>
            <p className="break-words text-xs text-muted">{activeTile.name}</p>
            <dl className="num mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
              <dt className="text-muted">Today</dt>
              <dd className="text-right">{activeTile.change_pct == null ? '—' : <Delta value={activeTile.change_pct} />}</dd>
              <dt className="text-muted">Market value</dt>
              <dd className="text-right font-semibold">{formatRs(activeTile.value, { compact: true })}</dd>
              <dt className="text-muted">{current ? 'Share of sector' : 'Share of market'}</dt>
              <dd className="text-right font-semibold">{activeTile.weight_pct.toFixed(1)}%</dd>
            </dl>
          </div>
        )}
      </div>
      <figcaption className="sr-only">Size shows market value. Colour shows today&rsquo;s move, blue up and orange down.</figcaption>
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>
      <Legend mode={mode} />
    </figure>
  )

  const table = (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Sectors today table">
      <table className="num w-full text-sm" data-testid="sector-table">
        <caption className="sr-only">Every sector today: average move weighted by company size, how many companies rose and fell, and total market value</caption>
        <thead>
          <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
            <th scope="col" className="py-2 pr-3 font-semibold">Sector</th>
            <th scope="col" className="py-2 pr-3 text-right font-semibold">Today</th>
            <th scope="col" className="py-2 pr-3 text-right font-semibold">Rose / fell</th>
            <th scope="col" className="py-2 text-right font-semibold">Market value</th>
          </tr>
        </thead>
        <tbody>
          {sectors.map((s) => (
            <tr key={s.sector} className="border-b border-border last:border-0">
              <th scope="row" className="py-2 pr-3 text-left font-medium">{s.sector}</th>
              <td className="py-2 pr-3 text-right">{s.change_pct == null ? '—' : <Delta value={s.change_pct} />}</td>
              <td className="py-2 pr-3 text-right">
                {s.up} / {s.down}
              </td>
              <td className="py-2 text-right">{formatRs(s.market_cap, { compact: true })}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
  return <DataTableToggle chart={chart} table={table} noun="heatmap" />
}
