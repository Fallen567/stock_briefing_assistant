/** Checks for the add/edit form (Norman: constraints). The backend checks the same rules again. */
import type { LotInput } from '@/lib/api'

export interface LotDraft {
  symbol: string
  shares: string
  price: string
  date: string
}

export type LotField = 'symbol' | 'shares' | 'buy_price' | 'buy_date'
export type LotErrors = Partial<Record<LotField, string>>

/** "1,250.5" -> 1250.5. Anything that isn't a plain non-negative number -> null. */
export function parseAmount(text: string): number | null {
  const clean = text.replace(/,/g, '').trim()
  return /^(\d+(\.\d*)?|\.\d+)$/.test(clean) ? Number(clean) : null
}

export function validateLot(draft: LotDraft, today: string): { errors: LotErrors; lot: LotInput | null } {
  const errors: LotErrors = {}
  const shares = parseAmount(draft.shares)
  const price = parseAmount(draft.price)
  if (!draft.symbol) errors.symbol = 'Pick a company from the search list.'
  if (shares === null || shares <= 0 || !Number.isInteger(shares)) errors.shares = 'Enter a whole number of shares, more than 0.'
  if (price === null || price <= 0) errors.buy_price = 'Enter the price you paid per share, more than Rs\u00a00.'
  if (!draft.date) errors.buy_date = 'Choose the date you bought the shares.'
  else if (draft.date > today) errors.buy_date = 'Buy date can’t be in the future.'
  else if (draft.date < '1990-01-01') errors.buy_date = 'Use a date from 1990 onwards.'
  const ok = Object.keys(errors).length === 0
  return { errors, lot: ok ? { symbol: draft.symbol, shares: shares!, buy_price: price!, buy_date: draft.date } : null }
}
