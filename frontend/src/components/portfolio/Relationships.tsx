import { CorrelationHeatmap } from '@/components/charts/CorrelationHeatmap'
import { InfoPopover } from '@/components/charts/InfoPopover'
import { RiskReturnScatter } from '@/components/charts/RiskReturnScatter'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useResource } from '@/hooks/useResource'
import { getRelations } from '@/lib/api'
import { Link } from 'react-router-dom'

/** Honest "not yet" state: how far along we are, in words and as a bar. Draws no number below the minimum. */
export function Collecting({ have, need, what, children }: { have: number; need: number; what: string; children: React.ReactNode }) {
  const share = Math.min(100, Math.round((100 * have) / need))
  return (
    <div className="rounded-xl border border-dashed border-border p-5" data-testid="collecting">
      <p className="font-semibold">
        Collecting data: <span className="num">{have} of {need}</span> {what}
      </p>
      <div
        role="progressbar"
        aria-label={`${have} of ${need} ${what}`}
        aria-valuemin={0}
        aria-valuemax={need}
        aria-valuenow={Math.min(have, need)}
        className="mt-3 h-2 w-full max-w-sm overflow-hidden rounded-full bg-surface-muted"
      >
        <div className="h-full rounded-full bg-chart-bar" style={{ width: `${share}%`, background: 'var(--chart-bar)' }} />
      </div>
      <p className="mt-3 max-w-prose text-sm text-muted">{children}</p>
    </div>
  )
}

const WHY_WAIT =
  'These charts use only saved closing prices, read in the background from PSX’s daily market summary file for each trading day. Nothing is estimated or filled in, so there is nothing to draw until enough days are saved. It fills in by itself.'

/** The "Relationships" view of the Portfolio page: correlation heatmap and risk/return scatter. */
export function Relationships() {
  const rel = useResource(getRelations)
  if (!rel.data) {
    return rel.error ? (
      <Card role="alert" className="border-error">
        <h2 className="font-semibold">The relationship charts didn&rsquo;t load</h2>
        <p className="mt-1 text-sm text-muted">{rel.error}</p>
        <Button className="mt-3" onClick={rel.retry}>Try again</Button>
      </Card>
    ) : (
      <div className="grid gap-4" role="status">
        <span className="sr-only">Loading the relationship charts</span>
        <Skeleton className="h-96 rounded-card" />
        <Skeleton className="h-96 rounded-card" />
      </div>
    )
  }
  const { heatmap: h, scatter: s, explain } = rel.data
  return (
    <div className="grid min-w-0 gap-4">
      <Card aria-labelledby="heat-title" className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2">
          <CardTitle id="heat-title">Which stocks move together</CardTitle>
          <InfoPopover>{explain.correlation}</InfoPopover>
        </div>
        <p className="mt-2 max-w-prose text-sm text-muted">
          Each cell compares two of your stocks over their saved daily changes: +1 means they rose and fell on the same days, 0 means no pattern,
          −1 means they usually went opposite ways.
        </p>
        <div className="mt-4">
          {h.state === 'need_two' ? (
            <p className="rounded-xl border border-dashed border-border p-5 text-sm text-muted" data-testid="need-two">
              A comparison needs at least two stocks. <Link to="/holdings" className="font-semibold text-foreground underline underline-offset-2">Add another holding</Link> and it appears here.
            </p>
          ) : h.state === 'collecting' ? (
            <Collecting have={h.best_n} need={h.min_required} what="paired daily changes saved">
              {WHY_WAIT}
            </Collecting>
          ) : (
            <>
              <CorrelationHeatmap heat={h} />
              {h.state === 'partial' && (
                <p className="mt-3 text-sm text-muted">
                  {h.pairs_ready} of {h.pairs_total} pairs have enough saved days. The hatched cells show how many they have so far.
                </p>
              )}
              {h.summary && <p className="mt-3 max-w-prose text-sm" data-testid="heat-summary">{h.summary}</p>}
            </>
          )}
        </div>
      </Card>

      <Card aria-labelledby="scatter-title" className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2">
          <CardTitle id="scatter-title">Swing and change, side by side</CardTitle>
          <InfoPopover>{explain.volatility}</InfoPopover>
        </div>
        <p className="mt-2 max-w-prose text-sm text-muted">
          Across: how much a stock usually moves in one day (its typical daily swing). Up: how much it changed over the same saved days. This only
          describes the past period. It is not a rating or a forecast.
        </p>
        <div className="mt-4">
          {s.state === 'empty' ? (
            <p className="rounded-xl border border-dashed border-border p-5 text-sm text-muted">
              Add holdings to see them here. <Link to="/holdings" className="font-semibold text-foreground underline underline-offset-2">Go to Holdings</Link>
            </p>
          ) : s.state === 'collecting' ? (
            <Collecting have={s.best_n} need={s.min_required} what="daily changes saved">
              {WHY_WAIT}
            </Collecting>
          ) : (
            <>
              <RiskReturnScatter s={s} />
              {s.summary && <p className="mt-3 max-w-prose text-sm" data-testid="scatter-summary">{s.summary}</p>}
              <p className="mt-2 max-w-prose text-xs text-muted">{explain.period}</p>
              {s.pending.length > 0 && (
                <p className="mt-2 text-sm text-muted" data-testid="scatter-pending">
                  Still collecting: {s.pending.map((p) => `${p.symbol} (${p.n} of ${s.min_required})`).join(', ')}. They appear when {s.min_required} daily changes are saved.
                </p>
              )}
            </>
          )}
        </div>
      </Card>
    </div>
  )
}
