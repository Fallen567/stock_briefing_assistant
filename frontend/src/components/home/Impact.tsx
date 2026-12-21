import { ChevronDown, ArrowUpRight } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAppSettings } from '@/hooks/useAppSettings'
import type { Overview, RecentPattern } from '@/lib/api'
import type { AppSettings } from '@/lib/appSettings'
import { Delta } from '@/components/Delta'
import { formatDay, formatRs } from '@/lib/format'

type ImpactData = NonNullable<Overview['impact']>
type Depth = AppSettings['depth']

function History({ pattern: p, depth }: { pattern?: RecentPattern | null; depth: Depth }) {
  if (!p) return <p className="text-muted">Waiting for consecutive closing prices before comparing recent sessions.</p>
  const beginner = depth === 'Beginner'
  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:gap-x-8">
        <div>
          <p className="mb-1 text-xs text-muted">Price over {p.short} trading days</p>
          <Delta value={p.short_pct} />
        </div>
        {p.long_pct != null && (
          <div>
            <p className="mb-1 text-xs text-muted">Price over {p.long} trading days</p>
            <Delta value={p.long_pct} />
          </div>
        )}
        {!beginner && p.peak_pct != null && (
          <div>
            <p className="mb-1 text-xs text-muted">From {p.long}-day closing high</p>
            <Delta value={p.peak_pct} />
          </div>
        )}
        {!beginner && p.up != null && (
          <div>
            <p className="mb-1 text-xs text-muted">Days the price rose</p>
            <span className="num font-semibold">{p.up} of {p.long}</span>
          </div>
        )}
      </div>
      <p className="mt-3 text-xs leading-relaxed text-muted">
        {formatDay(p.start)} – {formatDay(p.end)} · Completed sessions before the latest quote.
        {beginner && ' These changes compare share prices, so they can differ from what you earned.'}
        {p.long_pct == null && ' Longer comparisons need more consecutive closes.'}
      </p>
      {!beginner && p.long_pct != null && <p className="mt-3">{p.explanation}</p>}
      {depth === 'Advanced' && p.long_pct != null && (
        <div className="mt-3 space-y-2 border-t border-border pt-3 text-xs leading-relaxed text-muted">
          {p.recent_sd != null && p.prior_sd != null && (
            <p>Daily volatility over the latest {p.long} sessions was <strong className="text-foreground">{p.recent_sd.toFixed(2)}%</strong>,
              compared with <strong className="text-foreground">{p.prior_sd.toFixed(2)}%</strong> over the preceding {p.long}.</p>
          )}
          <p>Volatility measures how widely daily percentage changes vary. Each unusual move is measured against
            the standard deviation of the preceding {p.baseline} daily changes. Your sensitivity cutoff is {p.threshold}×.</p>
        </div>
      )}
    </>
  )
}

function Amount({ value }: { value: number }) {
  return (
    <span className={'num font-semibold ' + (value > 0 ? 'text-gain' : value < 0 ? 'text-loss' : 'text-muted')}>
      <span aria-hidden="true">{value > 0 ? '▲ ' : value < 0 ? '▼ ' : ''}</span>
      {formatRs(value, { signed: true, compact: false })}
    </span>
  )
}

type Summary = NonNullable<Overview['advanced']>

function AdvancedSummary({ stats }: { stats: Summary }) {
  const mover = (item: Summary['rise']) => {
    if (!stats.moves_complete) return 'Missing daily changes'
    if (!item) return 'None'
    return <>{item.symbols.join(', ')} <Delta value={item.move} /></>
  }
  const rows = [
    ['Unrealized gain / loss', <><Delta value={stats.pl} kind="rs" />{stats.pl_pct != null && <Delta value={stats.pl_pct} />}</>, 'Current value minus purchase cost.'],
    ['Largest sector share', <>{stats.sector_pct.toFixed(1)}%</>, stats.sectors.join(' / ')],
    ['Effective holdings', <>{stats.effective.toFixed(1)} of {stats.count}</>, 'Equivalent number of equally weighted stocks.'],
    ['Daily volatility', stats.swing == null ? 'Awaiting history' : stats.swing.toFixed(2) + '%',
      stats.swing == null ? `Needs ${stats.minimum} daily changes shared by all stocks.` : `Spread of ${stats.days} daily changes using current shares.`],
    ['Largest daily rise', mover(stats.rise), ''],
    ['Largest daily fall', mover(stats.fall), ''],
  ] as const
  return (
    <dl aria-label="Advanced portfolio statistics" className="my-4 grid gap-2 min-[375px]:grid-cols-2 lg:grid-cols-3">
      {rows.map(([label, value, note]) => (
        <div key={label} className="min-w-0 rounded-xl border border-border bg-surface-muted p-3 [overflow-wrap:anywhere] min-[375px]:max-lg:first:col-span-2 min-[375px]:max-lg:[&:nth-child(4)]:col-span-2 lg:p-4">
          <dt className="text-xs font-medium text-muted">{label}</dt>
          <dd className="mt-1 flex flex-wrap items-center gap-x-2 font-semibold tabular-nums">{value}</dd>
          {note && <dd className="mt-1 text-xs text-muted">{note}</dd>}
        </div>
      ))}
    </dl>
  )
}

export function Impact({ data, advanced }: { data: ImpactData; advanced?: Overview['advanced'] }) {
  const { settings: { depth, art }, set } = useAppSettings()
  const [sector, group] = useState(false)
  const [all, expand] = useState(false)
  const simple = depth === 'Beginner'
  const limit = simple ? 1 : data.preview
  const end = all ? undefined : limit
  const count = sector ? data.sectors.length : data.stocks.length
  return (
    <section aria-label="Daily impact" className="mt-5 border-t border-border pt-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold">
          {art === 'expressive' && <span aria-hidden="true" className="mr-2 font-mono text-accent">~/^</span>}
          What moved your portfolio?
        </h3>
        <div role="group" aria-label="Impact detail" className="flex flex-wrap rounded-xl border border-border bg-background p-1">
          {(['Beginner', 'Standard', 'Advanced'] as const).map(d => (
            <button key={d} aria-pressed={depth === d} onClick={() => { set({ depth: d }); expand(false) }}
              className="min-h-11 rounded-lg px-2 text-xs font-semibold text-muted transition-colors hover:text-foreground aria-pressed:bg-accent aria-pressed:text-accent-foreground sm:px-4">
              {d}
            </button>
          ))}
        </div>
      </div>
      {depth === 'Advanced' && advanced && <AdvancedSummary stats={advanced} />}
      {data.partial && <p className="mt-2 font-medium">Partial results. Some prices or daily changes are missing.</p>}
      {!count ? <p>Waiting for daily changes.</p> : <>
        <div className="my-2 flex flex-wrap items-center justify-between gap-x-3">
          <p className="max-w-prose text-muted">
            {sector ? 'Gains and losses are combined within each sector.' :
              simple ? 'The largest change comes first. A small price change can matter when you own many shares.' :
              depth === 'Standard' ? 'Ranked by gain or loss in rupees. Open a stock to compare recent prices.' :
              'Daily contribution = shares × price change since the previous close. Weight uses current market value.'}
          </p>
          <button className="min-h-11 font-semibold text-accent hover:underline" onClick={() => { group(!sector); expand(false) }}>
            {sector ? 'Group by stock' : 'Group by sector'}
          </button>
        </div>
        <ul className="divide-y divide-border rounded-xl border border-border">
          {sector ? data.sectors.slice(0, end).map(r => (
            <li key={r.label} className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 px-4 py-2">
              <span className="font-medium">{r.label}</span><Amount value={r.amount} />
            </li>
          )) : data.stocks.slice(0, end).map(r => (
            <li key={r.label}>
              <details className="group rounded-xl open:bg-background">
                <summary className="flex min-h-14 scroll-mt-28 scroll-mb-48 cursor-pointer list-none flex-wrap items-center justify-between gap-x-3 rounded-xl px-3 py-2 transition-colors hover:bg-accent/5 sm:px-4">
                  <span className="flex items-center gap-2">
                    <ChevronDown aria-hidden="true" size={16} className="text-muted transition-transform group-open:rotate-180" />
                    <span className="font-semibold">{r.label}</span>
                    <span className="sr-only"> recent prices</span>
                  </span>
                  {depth === 'Advanced' && <span className="order-last flex w-full flex-wrap items-center gap-x-3 pl-6 text-xs text-muted sm:order-none sm:w-auto sm:pl-0">
                    {r.shares.toLocaleString('en-PK')} shares · {r.weight.toFixed(2)}% weight {r.move != null && <Delta value={r.move} />}
                  </span>}
                  <Amount value={r.amount} />
                </summary>
                <div className="px-4 pb-1 pt-2 sm:pl-10">
                  <History pattern={r.pattern} depth={depth} />
                  <Link className="mt-1 inline-flex min-h-11 items-center gap-1 font-semibold text-accent hover:underline" to={'/stock/' + r.label}>
                    Explore {r.label} <ArrowUpRight aria-hidden="true" size={16} />
                  </Link>
                </div>
              </details>
            </li>
          ))}
        </ul>
        {count > limit && <button aria-expanded={all} className="min-h-11 font-medium text-accent" onClick={() => expand(!all)}>
          {all ? 'Show fewer' : sector ? 'Show all sectors' : 'Show all stocks'}
        </button>}
      </>}
    </section>
  )
}
