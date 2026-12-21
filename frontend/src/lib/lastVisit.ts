/**
 * "Since your last visit". The browser only REMEMBERS what the backend said on an earlier day; the
 * difference itself is worked out by the backend (/api/overview/since), like every other number.
 */
import { readStored, writeStored } from '@/lib/briefingSettings'

export interface Visit {
  date: string // calendar day of the visit, "YYYY-MM-DD" (Karachi)
  value: number
  cost: number
  positionKey?: string
}

export interface VisitStore {
  today?: Visit // the latest snapshot, from the most recent day we looked
  before?: Visit // the snapshot from an earlier day: what "since your last visit" compares with
}

const KEY = 'lastVisit'

/** Same day: refresh today's snapshot. New day: today's snapshot becomes the "before" one. */
export function recordVisit(store: VisitStore, now: Visit): VisitStore {
  if (!store.today) return { today: now }
  if (store.today.date === now.date) return { ...store, today: now }
  return { before: store.today, today: now }
}

/** Nothing to compare with on a first visit, or until a second day. */
export function baselineFor(store: VisitStore): Visit | null {
  return store.before ?? null
}

export function loadStore(): VisitStore {
  try {
    const raw = JSON.parse(readStored(KEY) ?? '{}') as VisitStore
    const ok = (v?: Visit) => v && typeof v.date === 'string' && Number.isFinite(v.value) && Number.isFinite(v.cost)
    return { today: ok(raw.today) ? raw.today : undefined, before: ok(raw.before) ? raw.before : undefined }
  } catch {
    return {}
  }
}

export function saveStore(store: VisitStore): void {
  writeStored(KEY, JSON.stringify(store))
}
