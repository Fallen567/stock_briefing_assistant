import { ArrowUpRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Delta } from '@/components/Delta'
import { getStock } from '@/lib/api'
import { frequentStocks, useStockVisits } from '@/lib/learning'

/**
 * Stock focus (opt-in, Settings → Personalization): the stocks this person opened at least three times in their
 * last ten stock-page visits, with each one's latest move and a link back to it. A shortcut to what they already
 * study, not a suggestion: the wording says so, and nothing here is ranked by performance.
 * Hidden until a stock qualifies. Prices come from the backend's saved data (SQLite), like the rest of Home.
 */
export function FrequentStocks() {
  const stocks = frequentStocks(useStockVisits() ?? [])
  const symbols = stocks.map((s) => s.symbol).join(',')
  const [moves, setMoves] = useState<Record<string, number | null>>({})

  useEffect(() => {
    if (!symbols) return
    const ctrl = new AbortController()
    void Promise.allSettled(symbols.split(',').map((sym) => getStock(sym, ctrl.signal))).then((results) => {
      if (ctrl.signal.aborted) return
      const next: Record<string, number | null> = {}
      results.forEach((r, i) => (next[symbols.split(',')[i]] = r.status === 'fulfilled' ? r.value.quote.change_pct : null))
      setMoves(next)
    })
    return () => ctrl.abort()
  }, [symbols])

  if (stocks.length === 0) return null
  return (
    <section aria-labelledby="frequent-stocks-title" className="mt-5 border-t border-border pt-4 text-sm" data-testid="frequent-stocks">
      <h3 id="frequent-stocks-title" className="text-base font-semibold">Frequently viewed stocks</h3>
      <p className="mt-1 max-w-prose text-muted">Stocks you opened often on this device, for quick access. Not a recommendation.</p>
      <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
        {stocks.map(({ symbol, count }) => (
          <li key={symbol}>
            <Link
              to={'/stock/' + symbol}
              className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 rounded-xl px-3 py-2 transition-colors hover:bg-accent/5 sm:px-4"
            >
              <span className="flex items-center gap-2">
                <span className="font-semibold text-accent">{symbol}</span>
                <span className="text-xs text-muted">opened {count} times</span>
              </span>
              <span className="flex items-center gap-2">
                {moves[symbol] != null ? <Delta value={moves[symbol] as number} /> : <span className="text-muted">{symbol in moves ? 'No change yet' : '…'}</span>}
                <ArrowUpRight aria-hidden="true" size={16} className="text-accent" />
                <span className="sr-only">Open {symbol}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
