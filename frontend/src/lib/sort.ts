import type { Position } from '@/lib/api'

export type SortKey = 'value' | 'weight_pct' | 'change_pct' | 'pl'
export type SortDir = 'asc' | 'desc'

export const SORT_LABELS: Record<SortKey, string> = {
  value: 'Value',
  weight_pct: 'Weight',
  change_pct: 'Today',
  pl: 'Profit / loss',
}

/** Sort the table. A missing number (a stock with no price change yet) always goes last, whichever way you sort. */
export function sortPositions(positions: Position[], key: SortKey, dir: SortDir): Position[] {
  const sign = dir === 'asc' ? 1 : -1
  return [...positions].sort((a, b) => {
    const x = a[key]
    const y = b[key]
    if (x == null && y == null) return a.symbol.localeCompare(b.symbol)
    if (x == null) return 1
    if (y == null) return -1
    return x === y ? a.symbol.localeCompare(b.symbol) : sign * (x - y)
  })
}
