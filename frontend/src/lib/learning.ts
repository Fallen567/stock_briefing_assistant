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
export function personalize<T extends { category: string; severity: string; score: number }>(items: T[], favorite?: string) {
  // Never displace a higher-scored alert or change which items the server selected.
  return items.slice().sort((a, b) => a.severity === b.severity && a.score === b.score
    ? Number(b.category === favorite) - Number(a.category === favorite) : 0)
}
