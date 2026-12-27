import { useSyncExternalStore } from 'react'
import { greeting } from './profile'

const key = 'personalization.v1'
export const topics = ['portfolio', 'market', 'unusual', 'notices', 'sectors', 'vs_market']
export const categories = {
  price_limit_hit: 'Daily price limits', near_52w_extreme: 'Annual highs and lows',
  volume_spike: 'Trading volume', recent_notice: 'PSX notices', unusual_move: 'Unusual moves',
  unusual_portfolio_day: 'Portfolio moves', streak: 'Consecutive moves', correlation: 'Correlation',
}
const allowed = {
  topic: topics, input: ['typed', 'voice', 'chip'], insight: Object.keys(categories),
  time: ['morning', 'afternoon', 'evening'], duration: ['early', 'complete'],
}
type Field = keyof typeof allowed
type Profile = Partial<Record<Field, string[]>>
const listeners = new Set<() => void>()
function subscribe(fn: () => void) {
  listeners.add(fn)
  window.addEventListener('storage', fn)
  return () => { listeners.delete(fn); window.removeEventListener('storage', fn) }
}
function snapshot() {
  try { return localStorage.getItem(key) } catch { return null }
}
function parse(raw: string | null): Profile | null {
  if (!raw) return null
  try {
    const data = JSON.parse(raw)
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null
    const result: Profile = {}
    for (const field of Object.keys(allowed) as Field[]) {
      if (Array.isArray(data[field])) result[field] = data[field].slice(-10).filter((v: string) => allowed[field].includes(v))
    }
    return result
  } catch { return null }
}
function save(profile: Profile | null) {
  try {
    if (profile) localStorage.setItem(key, JSON.stringify(profile))
    else localStorage.removeItem(key)
    listeners.forEach(fn => fn())
    return true
  } catch { return false }
}
export const setLearning = (enabled: boolean) => save(enabled ? {} : null)
export const readLearning = () => parse(snapshot())
export const useLearning = () => parse(useSyncExternalStore(subscribe, snapshot))
export const period = () => greeting().split(' ')[1]
export function learn(field: Field, value: string) {
  const profile = readLearning()
  if (!profile || !allowed[field].includes(value)) return
  profile[field] = [...(profile[field] ?? []), value].slice(-10)
  save(profile)
}
// Require three observations and a strict majority in the latest ten events.
export function preference(values: string[] = []) {
  return values.find(v => values.filter(x => x === v).length >= Math.max(3, Math.floor(values.length / 2) + 1))
}
/** How many of the remembered events are `value` (shown next to a learned preference in Settings). */
export const countOf = (values: string[] = [], value?: string) => values.filter(v => v === value).length

// ---- Stock focus: which stock pages are opened often. A SEPARATE opt-in, because it stores stock symbols.
// Only the symbols of the last ten intentional visits are kept, in this browser. No prices, holdings or amounts.
const stockKey = 'personalization.stocks.v1'
const seenKey = 'personalization.stocks.seen' // navigation entries already counted (this tab only)
const SYMBOL = /^[A-Z0-9][A-Z0-9.-]{0,11}$/
const seenInMemory = new Set<string>() // same guard when sessionStorage is blocked
export const STOCK_VISITS_KEPT = 10
export const STOCK_MIN_VISITS = 3
function stockSnapshot() {
  try { return localStorage.getItem(stockKey) } catch { return null }
}
function parseStocks(raw: string | null): string[] | null {
  if (!raw) return null
  try {
    const data = JSON.parse(raw)
    return Array.isArray(data?.visits) ? data.visits.filter((s: unknown) => typeof s === 'string' && SYMBOL.test(s)).slice(-STOCK_VISITS_KEPT) : null
  } catch { return null }
}
function saveStocks(visits: string[] | null) {
  try {
    if (visits) localStorage.setItem(stockKey, JSON.stringify({ visits }))
    else localStorage.removeItem(stockKey)
    listeners.forEach(fn => fn())
    return true
  } catch { return false }
}
/** On: start an empty history. Off: forget every remembered symbol. */
export const setStockFocus = (enabled: boolean) => saveStocks(enabled ? [] : null)
export const readStockVisits = () => parseStocks(stockSnapshot())
/** null while Stock focus is off. */
export const useStockVisits = () => parseStocks(useSyncExternalStore(subscribe, stockSnapshot))

/**
 * Count one visit to a stock page. `navKey` is the router's location.key: every click on a link makes a new one,
 * while a refresh, a re-render or React running an effect twice keeps the same key, so those are not counted.
 * "default" is the key of a page loaded straight from the address bar (or refreshed before any navigation).
 */
export function recordStockVisit(symbol: string, navKey: string) {
  const visits = readStockVisits()
  const sym = symbol.toUpperCase()
  if (!visits || !SYMBOL.test(sym) || !navKey || navKey === 'default') return
  let seen: string[] = []
  try { seen = JSON.parse(sessionStorage.getItem(seenKey) ?? '[]') } catch { /* storage blocked: the memory set below still guards */ }
  if (!Array.isArray(seen)) seen = []
  if (seenInMemory.has(navKey) || seen.includes(navKey)) return
  seenInMemory.add(navKey)
  try { sessionStorage.setItem(seenKey, JSON.stringify([...seen, navKey].slice(-50))) } catch { /* ignore */ }
  saveStocks([...visits, sym].slice(-STOCK_VISITS_KEPT))
}

/** Stocks opened at least three times in the last ten visits: most visits first, then the most recent. Up to three. */
export function frequentStocks(visits: string[] = [], limit = 3) {
  const counts = new Map<string, { symbol: string; count: number; last: number }>()
  visits.forEach((symbol, i) => counts.set(symbol, { symbol, count: (counts.get(symbol)?.count ?? 0) + 1, last: i }))
  return [...counts.values()]
    .filter(s => s.count >= STOCK_MIN_VISITS)
    .sort((a, b) => b.count - a.count || b.last - a.last)
    .slice(0, limit)
    .map(({ symbol, count }) => ({ symbol, count }))
}
export function personalize<T extends { category: string; severity: string; score: number }>(items: T[], favorite?: string) {
  // Never displace a higher-scored alert or change which items the server selected.
  return items.slice().sort((a, b) => a.severity === b.severity && a.score === b.score
    ? Number(b.category === favorite) - Number(a.category === favorite) : 0)
}
