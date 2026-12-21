import { Link } from 'react-router-dom'
import { Delta } from '@/components/Delta'
import { formatPoints } from '@/lib/format'
import type { MarketMovers, Mover } from '@/lib/market'

function List({ title, rows, by, id }: { title: string; rows: Mover[]; by: 'pct' | 'points'; id: string }) {
  return (
    <section aria-labelledby={id} className="min-w-0">
      <h3 id={id} className="mb-2 text-sm font-semibold">
        {title}
      </h3>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">None today.</p>
      ) : (
        <ol className="divide-y divide-border">
          {rows.map((r, i) => (
            <li key={r.symbol} className="flex items-center gap-3 py-2">
              <span className="num w-4 shrink-0 text-xs text-muted" aria-hidden="true">
                {i + 1}
              </span>
              <Link to={`/stock/${r.symbol}`} className="flex min-h-11 min-w-0 flex-1 flex-col justify-center underline-offset-2 hover:underline">
                <span className="font-semibold">{r.symbol}</span>
                <span className="truncate text-xs text-muted">{r.name}</span>
              </Link>
              <span className="text-right text-sm">
                {by === 'pct' ? <Delta value={r.change_pct} /> : (
                  <span className={`num font-semibold ${r.index_points >= 0 ? 'text-gain' : 'text-loss'}`}>
                    {r.index_points >= 0 ? '▲' : '▼'} {formatPoints(r.index_points)}
                  </span>
                )}
                <span className="block text-xs text-muted">{by === 'pct' ? `${formatPoints(r.index_points)} on the index` : <Delta value={r.change_pct} className="text-xs font-normal" />}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

/**
 * The KSE-100 stocks that moved most today, two ways: by their own % move, and by how many index points they added or
 * took away (a big company moving a little can matter more to the index than a small one moving a lot). Facts only:
 * a big move today says nothing about tomorrow.
 */
export function Movers({ movers }: { movers: MarketMovers }) {
  return (
    <div className="grid gap-6 md:grid-cols-2" data-testid="movers">
      <List id="mv-risers" title="Rose most (%)" rows={movers.risers} by="pct" />
      <List id="mv-fallers" title="Fell most (%)" rows={movers.fallers} by="pct" />
      <List id="mv-up" title="Pushed the index up most (points)" rows={movers.pushed_up} by="points" />
      <List id="mv-down" title="Pulled the index down most (points)" rows={movers.pulled_down} by="points" />
    </div>
  )
}
