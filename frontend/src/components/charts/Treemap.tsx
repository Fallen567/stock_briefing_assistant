import { motion } from 'motion/react'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { DataTableToggle } from '@/components/charts/DataTableToggle'
import { Delta } from '@/components/Delta'
import { useMode, useWidth } from '@/hooks/useChartHooks'
import {
  COLOR_RANGE_PCT, dayLabel, labelPlan, layoutTreemap, nextTile, readableInk, summarizeTreemap, tileFill,
  type Tile, type TreeInput,
} from '@/lib/chart'
import { formatRs } from '@/lib/format'
import { DURATION, EASE } from '@/lib/motion'

const spokenDay = (pct: number | null) =>
  pct == null ? 'no price change available' : `${pct > 0.005 ? 'up' : pct < -0.005 ? 'down' : 'unchanged'} ${Math.abs(pct).toFixed(2)} percent today`

/** The colour key: the same colours the tiles use, from −3% (orange) through grey to +3% (blue). */
function Legend({ mode }: { mode: 'light' | 'dark' }) {
  const stops = [-3, -2, -1, 0, 1, 2, 3].map((v) => tileFill(v, mode)).join(', ')
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted" data-testid="treemap-legend">
      <span className="font-medium text-foreground">Today&rsquo;s move</span>
      <span className="num">▼ −{COLOR_RANGE_PCT}% or lower</span>
      <span aria-hidden="true" className="h-3 w-40 rounded-full" style={{ background: `linear-gradient(to right, ${stops})` }} />
      <span className="num">▲ +{COLOR_RANGE_PCT}% or higher</span>
      <span>Grey = little changed. Size = how much money is in the stock.</span>
    </div>
  )
}

function Chart({ items }: { items: TreeInput[] }) {
  const { ref, width } = useWidth<HTMLDivElement>()
  const mode = useMode()
  const reduced = useReducedMotion('tickers')
  const navigate = useNavigate()
  const tipId = useId()
  const nodes = useRef(new Map<string, SVGGElement>())
  const [hover, setHover] = useState<string | null>(null)
  const [focus, setFocus] = useState<string | null>(null)
  const [tabStop, setTabStop] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')

  const height = width < 520 ? Math.max(320, Math.round(width * 1.05)) : 380
  const { tiles, sectors } = useMemo(
    () => (width > 0 ? layoutTreemap(items, width, height) : { tiles: [], sectors: [] }),
    [items, width, height],
  )
  const active = hover ?? focus
  const activeTile = tiles.find((t) => t.symbol === active)
  const stop = tabStop && tiles.some((t) => t.symbol === tabStop) ? tabStop : tiles[0]?.symbol

  const announce = (t: Tile) =>
    setAnnouncement(`${t.symbol}: ${t.weight_pct.toFixed(0)}% of your portfolio, ${formatRs(t.value, { compact: false })}, ${spokenDay(t.change_pct)}.`)

  const goTo = (t: Tile) => {
    setTabStop(t.symbol)
    nodes.current.get(t.symbol)?.focus()
  }

  const onKeyDown = (e: KeyboardEvent, t: Tile) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      void navigate(`/stock/${t.symbol}`)
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      goTo(tiles[e.key === 'Home' ? 0 : tiles.length - 1])
    } else if (e.key.startsWith('Arrow')) {
      e.preventDefault()
      const next = nextTile(tiles, t, e.key as 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown')
      if (next) goTo(next)
    }
  }

  return (
    <figure className="m-0">
      <div ref={ref} className="relative w-full" style={{ height }}>
        {width > 0 && (
          <svg
            width={width}
            height={height}
            role="group"
            aria-label={`Treemap of your stocks by sector. ${summarizeTreemap(items)} Use the arrow keys to move between stocks and Enter to open one.`}
            className="block"
          >
            {sectors.map((s) =>
              s.x1 - s.x0 >= s.sector.length * 6.4 + 8 ? (
                <text key={s.sector} x={s.x0 + 2} y={s.y0 + 12} fontSize={11} fontWeight={600} fill="var(--muted)" aria-hidden="true">
                  {s.sector}
                </text>
              ) : null,
            )}
            {tiles.map((t, i) => {
              const w = t.x1 - t.x0
              const h = t.y1 - t.y0
              const fill = tileFill(t.change_pct, mode)
              const ink = readableInk(fill)
              const plan = labelPlan(w, h, t.symbol, dayLabel(t.change_pct))
              const dim = active != null && active !== t.symbol
              return (
                <motion.g
                  key={t.symbol}
                  style={{ transformOrigin: `${(t.x0 + t.x1) / 2}px ${(t.y0 + t.y1) / 2}px` }}
                  initial={reduced ? false : { opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: DURATION.slow, ease: EASE, delay: reduced ? 0 : Math.min(i * 0.03, 0.3) }}
                >
                  <g
                    ref={(el) => {
                      if (el) nodes.current.set(t.symbol, el)
                      else nodes.current.delete(t.symbol)
                    }}
                    className="tile cursor-pointer"
                    role="link"
                    tabIndex={t.symbol === stop ? 0 : -1}
                    // WCAG 2.5.3: the name starts with exactly the words drawn on the tile (symbol, then the move), then the company name.
                    aria-label={`${plan.pct ? `${t.symbol} ${dayLabel(t.change_pct)}` : t.symbol}, ${t.name}`}
                    aria-describedby={active === t.symbol ? tipId : undefined}
                    data-tile=""
                    data-symbol={t.symbol}
                    style={{ opacity: dim ? 0.3 : 1, transition: 'opacity 150ms ease-out' }}
                    onMouseEnter={() => setHover(t.symbol)}
                    onMouseLeave={() => setHover(null)}
                    onFocus={() => {
                      setFocus(t.symbol)
                      setTabStop(t.symbol)
                      announce(t)
                    }}
                    onBlur={() => setFocus(null)}
                    onKeyDown={(e) => onKeyDown(e, t)}
                    onClick={() => void navigate(`/stock/${t.symbol}`)}
                  >
                    <rect x={t.x0} y={t.y0} width={w} height={h} rx={4} fill={fill} />
                    {plan.symbol && (
                      <text x={t.x0 + 8} y={t.y0 + 20} fontSize={13} fontWeight={700} fill={ink} pointerEvents="none">
                        {t.symbol}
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
            className="pointer-events-none absolute z-10 w-56 rounded-xl border border-border bg-surface p-3 text-sm shadow-card"
            style={{
              left: Math.min(Math.max(activeTile.x0, 0), Math.max(width - 224, 0)),
              top: activeTile.y1 + 8 + 130 > height ? Math.max(activeTile.y0 - 130, 0) : activeTile.y1 + 8,
            }}
          >
            <p className="num text-base font-bold">{activeTile.symbol}</p>
            <p className="break-words text-xs text-muted sm:truncate">{activeTile.name}</p>
            <dl className="num mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
              <dt className="text-muted">Value</dt>
              <dd className="text-right font-semibold">{formatRs(activeTile.value, { compact: false })}</dd>
              <dt className="text-muted">Share</dt>
              <dd className="text-right font-semibold">{activeTile.weight_pct.toFixed(1)}%</dd>
              <dt className="text-muted">Today</dt>
              <dd className="text-right">{activeTile.change_pct == null ? '—' : <Delta value={activeTile.change_pct} />}</dd>
            </dl>
          </div>
        )}
      </div>
      <figcaption className="sr-only">Size shows how much money is in each stock. Colour shows today&rsquo;s move.</figcaption>
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>
      <Legend mode={mode} />
    </figure>
  )
}

/** Sector -> stock treemap with a table twin. Keyboard: Tab enters, arrows move, Enter opens the stock. */
export function Treemap({ items }: { items: TreeInput[] }) {
  const table = (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={"Your stocks by sector table"}>
      <table className="num w-full text-sm" data-testid="treemap-table">
        <caption className="sr-only">Your stocks by sector, with value, share of portfolio and today&rsquo;s move</caption>
        <thead>
          <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
            <th scope="col" className="py-2 pr-3 font-semibold">Stock and sector</th>
            <th scope="col" className="py-2 pr-3 text-right font-semibold">Value and share</th>
            <th scope="col" className="py-2 text-right font-semibold">Today</th>
          </tr>
        </thead>
        <tbody>
          {[...items].sort((a, b) => b.value - a.value).map((t) => (
            <tr key={t.symbol} className="border-b border-border align-top last:border-0">
              <th scope="row" className="py-2.5 pr-3 text-left font-normal">
                <span className="block font-bold">{t.symbol}</span>
                <span className="block text-xs text-muted">{t.sector}</span>
              </th>
              <td className="whitespace-nowrap py-2.5 pr-3 text-right">
                <span className="block font-semibold">{formatRs(t.value, { compact: false })}</span>
                <span className="block text-xs text-muted">{t.weight_pct.toFixed(1)}% of portfolio</span>
              </td>
              <td className="whitespace-nowrap py-2.5 text-right">{t.change_pct == null ? '—' : <Delta value={t.change_pct} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
  return <DataTableToggle chart={<Chart items={items} />} table={table} />
}
