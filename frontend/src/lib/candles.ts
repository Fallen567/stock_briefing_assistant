import type { Candle } from '@/lib/api'
import { formatDay, formatPercent, formatRs } from '@/lib/format'

/** Wording for the candlestick chart (kept out of the component so it can be tested). */
export const rs = (v: number) => formatRs(v, { compact: false })

/** Change from the day's open to its close, in percent. A candle's direction is this number's sign. */
export const candleMove = (c: Candle) => (c.open ? (100 * (c.close - c.open)) / c.open : 0)

export function describeCandle(symbol: string, c: Candle): string {
  const mv = candleMove(c)
  const arrow = mv > 0.005 ? '▲' : mv < -0.005 ? '▼' : '•'
  return `${formatDay(c.date)}: ${symbol} opened ${rs(c.open)}, high ${rs(c.high)}, low ${rs(c.low)}, closed ${rs(c.close)} (${arrow} ${formatPercent(mv)} from the open).`
}

export function summarizeCandles(symbol: string, candles: Candle[], range: string): string {
  const first = candles[0]
  const last = candles[candles.length - 1]
  const hi = candles.reduce((a, c) => (c.high > a.high ? c : a))
  const lo = candles.reduce((a, c) => (c.low < a.low ? c : a))
  return (
    `${symbol} candlestick chart over ${range}: ${candles.length} days with saved open, high, low and close prices, ${formatDay(first.date)} to ${formatDay(last.date)}. ` +
    `The first close was ${rs(first.close)} and the last ${rs(last.close)}. The highest price was ${rs(hi.high)} on ${formatDay(hi.date)} and the lowest ${rs(lo.low)} on ${formatDay(lo.date)}.`
  )
}

