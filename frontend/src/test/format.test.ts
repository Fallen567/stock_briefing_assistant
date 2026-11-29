import { describe, expect, it } from 'vitest'
import { formatDate, formatPercent, formatRs, formatUtcAsPkt, todayPkt, trendOf } from '@/lib/format'
import { parseAmount, validateLot } from '@/lib/lotForm'
import { dataStamp } from '@/lib/status'

describe('number formatting', () => {
  it('always shows the sign of a change', () => {
    expect(formatPercent(1.8)).toBe('+1.80%')
    expect(formatPercent(-0.4)).toBe('−0.40%')
    expect(formatPercent(0.001)).toBe('0.00%')
  })
  it('formats rupees, shortening only large amounts', () => {
    expect(formatRs(312.55)).toBe('Rs 312.55')
    expect(formatRs(-3200, { signed: true })).toBe('−Rs 3,200.00')
    expect(formatRs(1_240_000)).toBe('Rs 1.24M')
    expect(formatRs(1_240_000, { compact: false })).toBe('Rs 1,240,000.00')
  })
  it('treats tiny movements as unchanged', () => {
    expect(trendOf(0.001)).toBe('flat')
    expect(trendOf(-1)).toBe('down')
  })
})

describe('dates', () => {
  it('uses Karachi time', () => {
    expect(formatUtcAsPkt('2026-11-27T11:30:00Z')).toBe('Fri 27 Nov, 16:30 PKT')
    expect(todayPkt(new Date('2026-11-27T20:00:00Z'))).toBe('2026-11-28') // already tomorrow in Karachi
    expect(formatDate('2025-01-05')).toBe('5 Jan 2025')
  })

  const health = (market_open: boolean, latest: string | null) => ({
    market_open,
    last_session_end: '2026-11-27T11:30:00Z',
    quotes: { count: 1, latest_fetched_at: latest, age_seconds: 0, latest_market_time: null },
  })
  it('calls prices read after the close "closing prices"', () => {
    expect(dataStamp(health(false, '2026-11-29T08:00:00Z'))).toBe('Closing prices, Fri 27 Nov')
  })
  it('shows the read time when the data is older than the last close, or the market is open', () => {
    expect(dataStamp(health(false, '2026-11-27T09:00:00Z'))).toBe('Data as of Fri 27 Nov, 14:00 PKT')
    expect(dataStamp(health(true, '2026-11-30T06:00:00Z'))).toBe('Data as of Mon 30 Nov, 11:00 PKT')
    expect(dataStamp(health(false, null))).toBeNull()
  })
})

describe('holding form rules', () => {
  const good = { symbol: 'OGDC', shares: '1,000', price: '250.5', date: '2025-06-01' }
  it('accepts a good purchase', () => {
    expect(validateLot(good, '2026-11-29').lot).toEqual({ symbol: 'OGDC', shares: 1000, buy_price: 250.5, buy_date: '2025-06-01' })
  })
  it('reports every problem at once', () => {
    const { errors, lot } = validateLot({ symbol: '', shares: '1.5', price: '-2', date: '2027-01-01' }, '2026-11-29')
    expect(lot).toBeNull()
    expect(Object.keys(errors).sort()).toEqual(['buy_date', 'buy_price', 'shares', 'symbol'])
  })
  it('rejects things that only look like numbers', () => {
    for (const text of ['', 'abc', '1e5', 'Infinity', '-5']) expect(parseAmount(text)).toBeNull()
  })
})
