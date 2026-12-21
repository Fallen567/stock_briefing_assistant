import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { AttributionBar } from '@/components/charts/AttributionBar'
import { InfoPopover } from '@/components/charts/InfoPopover'
import { Sparkline } from '@/components/charts/Sparkline'
import { Delta } from '@/components/Delta'
import { Card } from '@/components/ui/card'
import type { Insight, Position, SeriesPoint } from '@/lib/api'
import type { Parts } from '@/lib/chart'
import { formatRs } from '@/lib/format'
import { SORT_LABELS, sortPositions, type SortDir, type SortKey } from '@/lib/sort'

interface Props {
  positions: Position[]
  series: Record<string, SeriesPoint[]> | null
  insights: Record<string, Insight[]>
}

const money = (n: number) => formatRs(n, { compact: false })
const num = (v: unknown) => (typeof v === 'number' ? v : null)

function moveOf(list: Insight[] | undefined) {
  const move = list?.find((i) => i.category === 'move_attribution')
  if (!move) return null
  const market = num(move.facts.market_pct)
  const company = num(move.facts.specific_pct)
  if (market == null || company == null) return null
  const parts: Parts = { market, sector: num(move.facts.sector_pct), company }
  return { parts, text: move.text, how: move.how_we_know }
}

/** `width` is fixed in the table (a table cell has no width of its own to measure); cards use the full width. */
function Trend({ symbol, series, width }: { symbol: string; series: Props['series']; width?: number }) {
  if (!series) return <span className="text-xs text-muted">Loading…</span>
  const points = (series[symbol] ?? []).map((p) => ({ date: p.date, value: p.close }))
  return <Sparkline points={points} label={`${symbol} closing price`} format={money} compact height={32} width={width} />
}

function Why({ list, changePct }: { list: Insight[] | undefined; changePct: number | null }) {
  const move = moveOf(list)
  if (!move) {
    // Say WHY there is no split: a stock that did move but cannot be split is not the same as "nothing to explain".
    const moved = changePct != null && Math.abs(changePct) >= 0.005
    return (
      <span className="text-xs text-muted" data-testid="why-missing">
        {changePct == null ? 'No price change yet' : moved ? 'Not split: the KSE-100 move is not known yet' : 'No move to explain'}
      </span>
    )
  }
  return (
    <div>
      <AttributionBar parts={move.parts} />
      {/* The sentence the backend wrote, one press away: keeps the rows short and the table scannable. */}
      <InfoPopover label="Explain in words" className="-ml-2.5">
        <p>{move.text}</p>
        <p className="text-muted">{move.how}</p>
      </InfoPopover>
    </div>
  )
}

function SortHead({ k, sort, onSort }: { k: SortKey; sort: { key: SortKey; dir: SortDir }; onSort: (k: SortKey) => void }) {
  const active = sort.key === k
  const Icon = active ? (sort.dir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown
  return (
    <th scope="col" aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className="px-2 py-1 text-right font-semibold">
      <button
        type="button"
        onClick={() => onSort(k)}
        className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-lg px-2 uppercase tracking-wide hover:bg-border/50"
      >
        {SORT_LABELS[k]}
        <Icon aria-hidden="true" size={14} className={active ? '' : 'opacity-50'} />
      </button>
    </th>
  )
}

function Name({ p }: { p: Position }) {
  return (
    <Link
  to={`/stock/${p.symbol}`}
  data-gesture-stock={p.symbol}
  className="group flex min-h-11 min-w-0 items-center gap-1 rounded-lg"
>
      <span className="min-w-0">
        <span className="block font-bold group-hover:underline">{p.symbol}</span>
        <span className="block break-words text-xs text-muted sm:truncate">{p.name}</span>
      </span>
      <ChevronRight aria-hidden="true" size={18} className="shrink-0 text-muted" />
    </Link>
  )
}

/** Table on wide screens, one card per stock below. One sort order, shared by both. */
export function StockTable({ positions, series, insights }: Props) {
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'value', dir: 'desc' })
  const rows = sortPositions(positions, sort.key, sort.dir)
  const toggle = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: 'desc' }))

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2 xl:hidden">
        <label htmlFor="sort-by" className="text-sm font-medium">
          Sort by
        </label>
        <select
          id="sort-by"
          value={sort.key}
          onChange={(e) => setSort({ key: e.target.value as SortKey, dir: 'desc' })}
          className="field min-h-11 w-auto py-0 pr-8 text-sm"
        >
          {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
            <option key={k} value={k}>
              {SORT_LABELS[k]}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setSort((s) => ({ ...s, dir: s.dir === 'desc' ? 'asc' : 'desc' }))}
          className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border px-3 text-sm font-semibold hover:bg-surface-muted"
        >
          {sort.dir === 'desc' ? <ArrowDown aria-hidden="true" size={16} /> : <ArrowUp aria-hidden="true" size={16} />}
          {sort.dir === 'desc' ? 'High to low' : 'Low to high'}
        </button>
      </div>

      <Card className="hidden overflow-hidden p-0 sm:p-0 xl:block" aria-label="Your stocks">
        <table className="num w-full table-fixed text-sm" data-testid="stock-table">
          <caption className="sr-only">Your stocks, one row per company</caption>
          <colgroup>
            <col className="w-[9.5rem]" />
            <col className="w-[6.75rem]" />
            <col className="w-[4.75rem]" />
            <col className="w-[6rem]" />
            <col className="w-[8rem]" />
            <col className="w-[7rem]" />
            <col />
          </colgroup>
          <thead>
            <tr className="border-b border-border bg-surface-muted text-xs text-muted">
              <th scope="col" className="py-1 pl-5 text-left font-semibold uppercase tracking-wide">Stock</th>
              <SortHead k="value" sort={sort} onSort={toggle} />
              <SortHead k="weight_pct" sort={sort} onSort={toggle} />
              <SortHead k="change_pct" sort={sort} onSort={toggle} />
              <SortHead k="pl" sort={sort} onSort={toggle} />
              <th scope="col" className="px-2 py-1 text-left font-semibold uppercase tracking-wide">Trend</th>
              <th scope="col" className="py-1 pl-2 pr-5 text-left font-semibold uppercase tracking-wide">Why it moved</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.symbol} className="border-b border-border align-top last:border-0">
                <th scope="row" className="py-3 pl-5 text-left font-normal"><Name p={p} /></th>
                <td className="whitespace-nowrap px-2 py-3 text-right font-semibold">{money(p.value)}</td>
                <td className="whitespace-nowrap px-2 py-3 text-right">{p.weight_pct.toFixed(1)}%</td>
                <td className="whitespace-nowrap px-2 py-3 text-right">
                  {p.change_pct == null ? '—' : <Delta value={p.change_pct} />}
                  {p.day_change != null && <div><Delta kind="rs" value={p.day_change} className="text-xs" /></div>}
                </td>
                <td className="whitespace-nowrap px-2 py-3 text-right">
                  <Delta kind="rs" value={p.pl} />
                  {p.pl_pct != null && <div><Delta value={p.pl_pct} className="text-xs" /></div>}
                </td>
                <td className="px-2 py-3"><Trend symbol={p.symbol} series={series} width={96} /></td>
                <td className="py-3 pl-2 pr-5"><Why list={insights[p.symbol]} changePct={p.change_pct} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <ul aria-label="Your stocks" className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:hidden">
        {rows.map((p) => (
          <li key={p.symbol} className="rounded-card border border-border bg-surface p-4 shadow-card">
            <Name p={p} />
            <dl className="num mt-2 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
              <div><dt className="text-xs text-muted">Value</dt><dd className="font-semibold">{money(p.value)}</dd></div>
              <div className="text-right"><dt className="text-xs text-muted">Weight</dt><dd className="font-semibold">{p.weight_pct.toFixed(1)}%</dd></div>
              <div><dt className="text-xs text-muted">Today</dt><dd>{p.change_pct == null ? '—' : <Delta value={p.change_pct} />}</dd></div>
              <div className="text-right"><dt className="text-xs text-muted">Profit / loss</dt><dd><Delta kind="rs" value={p.pl} /></dd></div>
            </dl>
            <div className="mt-3"><Trend symbol={p.symbol} series={series} /></div>
            <div className="mt-3 border-t border-border pt-3">
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Why it moved</p>
              <Why list={insights[p.symbol]} changePct={p.change_pct} />
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}
