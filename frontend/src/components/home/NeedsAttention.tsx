import { learn, preference, personalize, readLearning } from '@/lib/learning'
import { ArrowRight, ChevronDown, ShieldCheck } from 'lucide-react'
import { LayoutGroup, motion } from 'motion/react'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { AttributionBar } from '@/components/charts/AttributionBar'
import { InfoPopover } from '@/components/charts/InfoPopover'
import { EmptyState } from '@/components/EmptyState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { AttentionItem, Overview } from '@/lib/api'
import type { Parts } from '@/lib/chart'
import { DURATION, EASE } from '@/lib/motion'
import { cn } from '@/lib/utils'

/** Plain names for every check (labels only; what each found comes from the backend). */
const CHECK_NAMES: Record<string, string> = {
  price_limit_hit: 'A stock at its daily price limit',
  near_52w_extreme: 'Close to a 52-week high or low',
  volume_spike: 'Unusually heavy trading',
  recent_notice: 'Recent PSX notices',
  valuation_context: 'P/E compared with similar companies',
  dividend_context: 'Dividend compared with similar companies',
  move_attribution: 'Why each stock moved',
  unusual_move: 'Unusual move for a stock',
  streak: 'Several up or down days in a row',
  trend: 'The market’s recent trend',
  volatility: 'How jumpy the market has been',
  beta: 'How closely a stock follows the market',
  correlation: 'Stocks that move together',
  unusual_portfolio_day: 'An unusual day for the whole portfolio',
}

const numberOrNull = (v: unknown) => (typeof v === 'number' ? v : null)

function partsOf(facts: Record<string, unknown>): Parts | null {
  const market = numberOrNull(facts.market_pct)
  const company = numberOrNull(facts.specific_pct)
  if (market == null || company == null) return null
  return { market, sector: numberOrNull(facts.sector_pct), company }
}

function AttentionCard({ item }: { item: AttentionItem }) {
  const [open, setOpen] = useState(false)
  const reduced = useReducedMotion()
  const move = item.also.find((a) => a.category === 'move_attribution')
  const parts = move ? partsOf(move.facts) : null
  const others = item.also.filter((a) => a !== move)

  return (
    <motion.li
      layout={reduced ? false : 'position'}
      transition={{ duration: DURATION.base, ease: EASE }}
      className="overflow-hidden rounded-xl border border-border bg-surface-muted"
      data-testid="attention-card"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          if (!open) learn('insight', item.category)
          setOpen(!open)
        }}
        className="flex min-h-14 w-full cursor-pointer items-center gap-3 px-4 py-3 text-left"
      >
        <Badge className="shrink-0 bg-warning-bg font-bold">{item.subject}</Badge>
        <span className="flex-1 text-sm font-medium">{item.text}</span>
        <ChevronDown aria-hidden="true" size={20} className={cn('shrink-0 text-muted transition-transform duration-200', open && 'rotate-180')} />
        <span className="sr-only">{open ? 'Hide details' : 'Show why'}</span>
      </button>
      {open && (
        <motion.div
          initial={reduced ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: DURATION.base, ease: EASE }}
          className="space-y-3 border-t border-border px-4 pb-3 pt-3"
        >
          {parts && move && (
            <div>
              <p className="mb-2 text-sm">{move.text}</p>
              <AttributionBar parts={parts} />
            </div>
          )}
          {others.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {others.map((o) => (
                <li key={o.id}>{o.text}</li>
              ))}
            </ul>
          )}
          <div className="-ml-2.5 flex flex-wrap items-center gap-x-1">
            <InfoPopover>
              <p>{item.how_we_know}</p>
              {move && <p>{move.how_we_know}</p>}
            </InfoPopover>
            <Link
              to={`/stock/${item.subject}`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-foreground underline-offset-2 hover:bg-surface hover:underline"
            >
              Open {item.subject} details <ArrowRight aria-hidden="true" size={16} />
            </Link>
          </div>
        </motion.div>
      )}
    </motion.li>
  )
}

export function NeedsAttention({ overview }: { overview: Overview | null }) {
  const [favorite] = useState(() => preference(readLearning()?.insight))
  const attention = overview?.needs_attention
  return (
    <Card aria-labelledby="attention-title">
      <CardTitle id="attention-title">Needs attention</CardTitle>
      <div className="mt-4">
        {!overview ? (
          <div className="grid gap-3" role="status">
            <span className="sr-only">Checking your stocks</span>
            <Skeleton className="h-14 rounded-xl" />
            <Skeleton className="h-14 rounded-xl" />
          </div>
        ) : !overview.has_holdings ? (
          <EmptyState icon={ShieldCheck} art="emptyBox" title="Nothing to review yet">
            Once you add holdings, only <em>unusual</em> moves show up here, at most three.
          </EmptyState>
        ) : attention && attention.items.length > 0 ? (
          <LayoutGroup>
            <ul className="grid gap-3">
              {personalize(attention.items, favorite).map((item) => (
                <AttentionCard key={item.id} item={item} />
              ))}
            </ul>
          </LayoutGroup>
        ) : (
          <EmptyState icon={ShieldCheck} art="calm" title={attention?.message ?? 'Nothing unusual today.'}>
            <p>{attention?.coverage.note}</p>
            {/* Recognition over recall: say what "nothing unusual" is based on, or what is still waiting. */}
            {(attention?.coverage.checks_waiting_for_history.length ?? 0) > 0 ? (
              <InfoPopover label="Which checks are waiting" className="-ml-2.5 mt-1">
                <p className="font-semibold">These checks need more saved price history before they can run:</p>
                <ul className="list-disc pl-5">
                  {attention?.coverage.checks_waiting_for_history.map((c) => <li key={c}>{CHECK_NAMES[c] ?? c}</li>)}
                </ul>
              </InfoPopover>
            ) : (
              <InfoPopover label="Which checks ran" className="-ml-2.5 mt-1">
                <p className="font-semibold">Every check ran and found nothing unusual:</p>
                <ul className="list-disc pl-5">
                  {attention?.coverage.checks_run.map((c) => <li key={c}>{CHECK_NAMES[c] ?? c}</li>)}
                </ul>
              </InfoPopover>
            )}
          </EmptyState>
        )}
      </div>
      {overview?.has_holdings && (
        <Button asChild variant="ghost" size="lg" className="-mx-3 -mb-2 mt-3">
          <Link to="/portfolio">
            See why each stock moved <ArrowRight aria-hidden="true" size={20} />
          </Link>
        </Button>
      )}
    </Card>
  )
}
