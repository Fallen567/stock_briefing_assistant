/** Number and time formatting. Currency is PKR ("Rs"), timezone Asia/Karachi. */

const MINUS = '−' // a real minus sign, easier to see than a hyphen

export type Trend = 'up' | 'down' | 'flat'

export function trendOf(value: number, epsilon = 0.005): Trend {
  if (value > epsilon) return 'up'
  if (value < -epsilon) return 'down'
  return 'flat'
}

/** "+1.8%" / "−0.4%" / "0.0%": the sign is always explicit so colour is never the only cue. */
export function formatPercent(value: number, digits = 2): string {
  const t = trendOf(value, 0.5 * 10 ** -digits)
  const body = Math.abs(value).toFixed(digits)
  return `${t === 'up' ? '+' : t === 'down' ? MINUS : ''}${body}%`
}

/** "Rs 1.24M" / "Rs 312.55": large numbers shortened to reduce reading effort (Miller's law). */
export function formatRs(value: number, opts: { signed?: boolean; compact?: boolean } = {}): string {
  const { signed = false, compact = true } = opts
  const abs = Math.abs(value)
  let body: string
  if (compact && abs >= 1e9) body = `${(abs / 1e9).toFixed(2)}B`
  else if (compact && abs >= 1e6) body = `${(abs / 1e6).toFixed(2)}M`
  else if (compact && abs >= 1e5) body = `${(abs / 1e3).toFixed(0)}K`
  else body = abs.toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const sign = value < 0 ? MINUS : signed && value > 0 ? '+' : ''
  return `${sign}Rs ${body}`
}

const PKT = 'Asia/Karachi'

const pktDay = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: PKT })
const pktTime = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: PKT })

/** Server timestamps are UTC ("...Z"); show them in Karachi time. */
export function formatUtcAsPkt(utcIso: string): string {
  const d = new Date(utcIso)
  if (Number.isNaN(d.getTime())) return utcIso
  return `${pktDay.format(d)}, ${pktTime.format(d)} PKT`
}

/** "Fri 27 Nov" in Karachi, from a UTC timestamp. */
export function formatUtcAsPktDay(utcIso: string): string {
  const d = new Date(utcIso)
  return Number.isNaN(d.getTime()) ? utcIso : pktDay.format(d)
}

/** A calendar date such as a buy date: "2025-11-29" -> "29 Nov 2025" (no timezone shifting). */
export function formatDate(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return isoDate
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(d)
}

/** Today's date in Karachi as "YYYY-MM-DD" (the latest allowed buy date). */
export function todayPkt(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: PKT }).format(now)
}

export const formatShares = (n: number) => n.toLocaleString('en-PK')

/** "+0.31 pts": a gap between two percentages, in percentage points. */
export function formatPoints(value: number): string {
  const t = trendOf(value)
  return `${t === 'up' ? '+' : t === 'down' ? MINUS : ''}${Math.abs(value).toFixed(2)} pts`
}

/** "Fri 27 Nov" from a calendar date such as a saved-close date. */
export function formatDay(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return isoDate
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(d)
}

/** "Latest day" names its trading day unless it is today, so old prices never pass for today's. */
export function latestDayLabel(sessionDate?: string | null): string {
  if (!sessionDate) return 'Latest day'
  return sessionDate === todayPkt() ? 'Latest day (today)' : `Latest day, ${formatDay(sessionDate)}`
}
