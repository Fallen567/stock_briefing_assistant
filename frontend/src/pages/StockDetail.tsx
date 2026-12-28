import { ArrowLeft, CalendarClock, ExternalLink, LineChart, Newspaper, Plus, Search, SearchX, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { useAppContext } from '@/components/AppShell'
import { useAskContext } from '@/components/ask/AskProvider'
import { AttributionBar } from '@/components/charts/AttributionBar'
import { InfoPopover } from '@/components/charts/InfoPopover'
import { StockChart } from '@/components/charts/StockChart'
import { Delta } from '@/components/Delta'
import { EmptyState } from '@/components/EmptyState'
import { Stagger, StaggerItem } from '@/components/Stagger'
import { Kmi30Badge } from '@/components/Kmi30Badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useResource } from '@/hooks/useResource'
import { recordStockVisit } from '@/lib/learning'
import { getStock, getStockChart, type Fundamental, type RangeKey, type StockView } from '@/lib/api'
import { formatDay, formatPercent, formatRs, formatUtcAsPkt } from '@/lib/format'
import { formatBigRs } from '@/lib/stockChart'
import { safeHttpUrl } from '@/lib/url'

const NOTICE_LABELS: Record<string, string> = { results: 'Results', board_meeting: 'Board meeting', dividend: 'Dividend', other: 'Notice' }
const HIDDEN_INSIGHTS = new Set(['insufficient_history', 'move_attribution'])

/** One key number in plain language: value, unit, and an (i) that explains the term in everyday words. */
function metric(f: Fundamental): string | null {
  const v = f.value
  if (v == null) return null
  switch (f.key) {
    case 'pe':
      return `${v.toFixed(1)} times earnings`
    case 'eps':
      return `${formatRs(v, { compact: false })} per share`
    case 'market_cap':
      return formatBigRs(v)
    case 'free_float_pct':
      return `${v.toFixed(1)}% of shares`
    case 'wk52_low':
    case 'wk52_high':
      return formatRs(v, { compact: false })
    case 'dividend_yield':
      return `${v.toFixed(2)}% a year`
    case 'avg_volume_30d':
      return `${v.toLocaleString('en-PK')} shares a day`
    case 'year_change_pct':
      return formatPercent(v)
    default:
      return String(v)
  }
}

function Metrics({ stock }: { stock: StockView }) {
  const byKey = Object.fromEntries(stock.fundamentals.map((f) => [f.key, f]))
  const low = byKey.wk52_low
  const high = byKey.wk52_high
  const rows: { key: string; label: string; value: string | null; explain: string }[] = stock.fundamentals
    .filter((f) => f.key !== 'wk52_low' && f.key !== 'wk52_high')
    .map((f) => ({ key: f.key, label: f.label, value: metric(f), explain: f.explain }))
  if (low && high) {
    rows.splice(4, 0, {
      key: 'wk52',
      label: '52-week range',
      value: low.value != null && high.value != null ? `${formatRs(low.value, { compact: false })} to ${formatRs(high.value, { compact: false })}` : null,
      explain: low.explain,
    })
  }
  return (
    <dl className="grid gap-x-8 lg:grid-cols-2" data-testid="metrics">
      {rows.map((r) => (
        <div key={r.key} className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 border-b border-border">
          <dt className="flex flex-wrap items-center text-sm text-muted">
            {r.label}
            <InfoPopover label="What's this?" ariaLabel={`About ${r.label}`} className="ml-1">
              <p className="font-semibold">{r.label}</p>
              <p>{r.explain}</p>
            </InfoPopover>
          </dt>
          <dd className="num ml-auto text-right text-sm font-semibold">
            {r.value ?? <span className="font-medium text-muted">Not available</span>}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function Header({ stock }: { stock: StockView }) {
  const q = stock.quote
  return (
    <Card aria-labelledby="stock-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-full">
          <div className="flex flex-wrap items-center gap-2">
            <h1 id="stock-title" tabIndex={-1} className="num outline-none text-3xl font-bold tracking-tight sm:text-4xl">{stock.symbol}</h1>
            {stock.sector && <Badge>{stock.sector}</Badge>}
            {stock.in_kse100 && <Badge>KSE-100 member</Badge>}
            <Kmi30Badge member={stock.shariah_compliant} explain />
          </div>
          {stock.name && <p className="mt-1 text-sm text-muted">{stock.name}</p>}
        </div>
        <div>
          <p className="num text-3xl font-bold tracking-tight" data-testid="stock-price">{formatRs(q.price, { compact: false })}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-3">
            {q.change_pct != null && <Delta value={q.change_pct} />}
            {q.change != null && <Delta kind="rs" value={q.change} />}
            <span className="text-xs text-muted">since the previous close</span>
          </p>
        </div>
      </div>
      <p className="num mt-3 text-xs text-muted">Prices last checked {formatUtcAsPkt(q.fetched_at)}. Saved from the PSX data portal.</p>
    </Card>
  )
}

function Loading() {
  return (
    <div className="grid gap-4" role="status">
      <span className="sr-only">Loading this stock</span>
      <Skeleton className="h-36 rounded-card" />
      <Skeleton className="h-[430px] rounded-card" />
      <Skeleton className="h-40 rounded-card" />
      <Skeleton className="h-64 rounded-card" />
    </div>
  )
}

export default function StockDetail() {
  const { symbol = '' } = useParams()
  const sym = symbol.toUpperCase()
  const { openSearch } = useAppContext()
  const [range, setRange] = useState<RangeKey>('1M')
  const loadStock = useCallback((): ReturnType<typeof getStock> => getStock(sym), [sym])
  const loadChart = useCallback(() => getStockChart(sym, range), [sym, range])
  const stock = useResource(loadStock)
  const chart = useResource(loadChart)
  useAskContext(stock.data ? sym : null) // "tell me about this one" means this stock while its page is open

  useEffect(() => {
    document.title = `${sym} · PSX Briefing`
  }, [sym])

  // Stock focus (opt-in): one visit per navigation entry, so refreshes and re-renders are not counted.
  const navKey = useLocation().key
  useEffect(() => recordStockVisit(sym, navKey), [sym, navKey])

  const back = (
    <Button asChild variant="ghost" className="-ml-3 mb-2">
      <Link to="/portfolio">
        <ArrowLeft aria-hidden="true" size={18} /> Back to portfolio
      </Link>
    </Button>
  )

  if (!stock.data) {
    const code = stock.errorCode
    return (
      <>
        {back}
        {/* Every final state has a page heading (screen reader headings list, route focus); the loading state is brief and has none. */}
        {stock.error && <h1 tabIndex={-1} className="sr-only">{`Stock ${sym.slice(0, 12)}`}</h1>}
        {!stock.error ? (
          <Loading />
        ) : code === 'unknown_symbol' ? (
          <Card>
            <EmptyState
              icon={SearchX}
              title={`We don't have a stock called ${sym.slice(0, 12)}`}
              action={
                <Button variant="primary" size="lg" onClick={openSearch}>
                  <Search aria-hidden="true" size={18} /> Search for a company
                </Button>
              }
            >
              {stock.error} Symbols are the short codes PSX uses, such as OGDC or HBL.
            </EmptyState>
          </Card>
        ) : code === 'no_price' ? (
          <Card>
            <EmptyState icon={LineChart} title={`${sym} has no saved price yet`}>
              {stock.error} Prices are fetched in the background, so it can appear after the next update. Until then there is nothing to show
              about it, and nothing is estimated.
            </EmptyState>
          </Card>
        ) : (
          <Card role="alert">
            <h2 className="font-semibold">This stock could not be loaded</h2>
            <p className="mt-1 text-sm text-muted">{stock.error}</p>
            <Button className="mt-3" onClick={stock.retry}>
              Try again
            </Button>
          </Card>
        )}
      </>
    )
  }

  const s = stock.data
  const att = s.attribution
  const notes = s.insights.filter((i) => !HIDDEN_INSIGHTS.has(i.category))
  const offNote = s.insights.find((i) => i.category === 'insufficient_history')
  const pos = s.position

  return (
    <>
      {back}
      <Stagger className="grid gap-4">
        <StaggerItem>
          <Header stock={s} />
          <nav className="jump-links" aria-label="Company sections">
            <a href="#chart-title">Price history</a><a href="#num-title">Key numbers</a>
            <a href="#notice-title">Announcements</a><a href="#news-title">News</a>
          </nav>
        </StaggerItem>

        <StaggerItem>
          <Card aria-labelledby="chart-title">
            <CardTitle id="chart-title">Price against the KSE-100</CardTitle>
            <p className="mt-1 text-sm text-muted">Both lines start at 100 on the first day shown, so the gap between them is who did better since then.</p>
            <div className="mt-4">
              <StockChart symbol={s.symbol} chart={chart.data} range={range} onRange={setRange} error={chart.error} retry={chart.retry} />
            </div>
          </Card>
        </StaggerItem>

        <StaggerItem>
          <Card aria-labelledby="pos-title">
            <CardTitle id="pos-title">Your position</CardTitle>
            {pos ? (
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="position">
                <div><p className="text-xs text-muted">Shares</p><p className="num font-semibold">{pos.shares.toLocaleString('en-PK')}</p></div>
                <div><p className="text-xs text-muted">Worth now</p><p className="num font-semibold">{formatRs(pos.value, { compact: false })}</p></div>
                <div><p className="text-xs text-muted">Share of your portfolio</p><p className="num font-semibold">{pos.weight_pct.toFixed(0)}%</p></div>
                <div>
                  <p className="text-xs text-muted">Compared with what you paid</p>
                  <p>{pos.pl_pct != null ? <Delta value={pos.pl_pct} /> : '—'}</p>
                </div>
              </div>
            ) : (
              <div className="mt-3 flex flex-wrap items-center gap-3" data-testid="not-held">
                <p className="text-sm text-muted">{s.symbol} is not one of your holdings, so there is nothing about your own money here.</p>
                <Button asChild>
                  <Link to="/holdings" state={{ add: true }}>
                    <Plus aria-hidden="true" size={18} /> Add to holdings
                  </Link>
                </Button>
              </div>
            )}
          </Card>
        </StaggerItem>

        {att && (
          <StaggerItem>
            <Card aria-labelledby="why-title">
              <CardTitle id="why-title">Why it moved</CardTitle>
              <p className="mt-2 text-sm">
                {s.symbol} moved <Delta value={att.stock_pct} className="mx-0.5" /> since the previous close. Here is how much of that goes with the
                market, its sector and the company itself.
              </p>
              <AttributionBar className="mt-4" parts={{ market: att.market_pct, sector: att.sector_pct, company: att.specific_pct }} />
              <InfoPopover className="-ml-2.5 mt-2">
                <p>{att.how_we_know}</p>
              </InfoPopover>
            </Card>
          </StaggerItem>
        )}

        <StaggerItem>
          <Card aria-labelledby="num-title">
            <CardTitle id="num-title">Key numbers, in plain words</CardTitle>
            <div className="mt-3">
              <Metrics stock={s} />
            </div>
          </Card>
        </StaggerItem>

        <StaggerItem>
          <Card aria-labelledby="stand-title">
            <CardTitle id="stand-title">What stands out</CardTitle>
            {notes.length > 0 ? (
              <ul className="mt-3 divide-y divide-border">
                {notes.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-x-2 gap-y-0 py-2 first:pt-0">
                    <span className="min-w-0 flex-1 basis-64 text-sm">{i.text}</span>
                    <InfoPopover ariaLabel={i.category.replace(/_/g, ' ')}>
                      <p>{i.how_we_know}</p>
                    </InfoPopover>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="mt-3">
                <EmptyState icon={ShieldCheck} art="calm" title="Nothing stands out right now">
                  None of the running checks found a price limit, a 52-week extreme, a volume spike or a recent notice for {s.symbol}.
                </EmptyState>
              </div>
            )}
            {offNote && <p className="mt-3 text-xs text-muted">{offNote.text}</p>}
          </Card>
        </StaggerItem>

        <StaggerItem>
          <Card aria-labelledby="notice-title">
            <CardTitle id="notice-title">Announcements from PSX</CardTitle>
            {s.announcements.length > 0 ? (
              <ul className="mt-3 divide-y divide-border" data-testid="announcements">
                {s.announcements.map((a) => {
                  const href = safeHttpUrl(a.url)
                  return (
                    <li key={`${a.date}-${a.title}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 first:pt-0">
                      <Badge className="shrink-0">{NOTICE_LABELS[a.label] ?? 'Notice'}</Badge>
                      <span className="min-w-0 flex-1 basis-56 text-sm">{a.title}</span>
                      <span className="num text-xs text-muted">{formatDay(a.date)}</span>
                      {href ? (
                        <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold underline-offset-2 hover:bg-surface-muted hover:underline">
                          Open notice <ExternalLink aria-hidden="true" size={16} />
                          <span className="sr-only">(PSX document, opens in a new tab)</span>
                        </a>
                      ) : (
                        <span className="inline-flex min-h-11 items-center px-2.5 text-xs text-muted" data-testid="no-notice-link">No PSX link</span>
                      )}
                    </li>
                  )
                })}
              </ul>
            ) : (
              <div className="mt-3">
                <EmptyState icon={CalendarClock} art="calendar" title="No announcements saved yet">
                  PSX notices for {s.symbol} are read in the background for companies you hold. None is saved for this one.
                </EmptyState>
              </div>
            )}
            <p className="mt-3 text-xs text-muted">PSX shows the day a notice was published, not the date of the event it announces.</p>
          </Card>
        </StaggerItem>

        <StaggerItem>
          <Card aria-labelledby="news-title">
            <CardTitle id="news-title">News that names {s.symbol}</CardTitle>
            {s.news.length > 0 ? (
              <ul className="mt-3 divide-y divide-border" data-testid="news">
                {s.news.map((n) => (
                  <li key={n.url}>
                    <a href={safeHttpUrl(n.url) ?? undefined} target="_blank" rel="noopener noreferrer" className="group flex min-h-11 items-start gap-3 py-3">
                      <ExternalLink aria-hidden="true" size={16} className="mt-1 shrink-0 text-muted" />
                      <span>
                        <span className="text-sm font-medium underline-offset-2 group-hover:underline">{n.title}</span>
                        <span className="num mt-0.5 block text-xs text-muted">{n.source} · {formatDay(n.date)}</span>
                        <span className="sr-only">(opens in a new tab)</span>
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="mt-3">
                <EmptyState icon={Newspaper} art="newspaper" title="No linked headlines yet">
                  Headlines come from Business Recorder, Dawn and ProPakistani, read in the background. None of the saved ones names {s.symbol}.
                </EmptyState>
              </div>
            )}
            <p className="mt-3 text-xs text-muted">
              A headline is listed when it contains this ticker in capitals or the company&rsquo;s full name. It is possibly related to the price, not an explanation of it.
            </p>
          </Card>
        </StaggerItem>
      </Stagger>
    </>
  )
}
