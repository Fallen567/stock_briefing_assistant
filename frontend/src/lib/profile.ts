/**
 * "Make it yours" (PLAN phase A): the name used in the greeting, kept in this browser only. There is no account and
 * no password: the app runs on the user's own computer with one portfolio, so a login would protect nothing and add a
 * step at every visit. "Has this person set the app up?" is the existing first-run flag (introSeen).
 */
import { useSyncExternalStore } from 'react'
import { readStored, writeStored } from '@/lib/briefingSettings'

const NAME_KEY = 'profile.name'
export const MAX_NAME = 40
const listeners = new Set<() => void>()

/** Letters, spaces and a few name characters only, trimmed: the name is shown back as text, never as HTML. */
export const cleanName = (raw: string) => raw.replace(/[^\p{L}\p{M}' .-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME)

export const getName = (): string => cleanName(readStored(NAME_KEY) ?? '')
export function setName(raw: string): void {
  writeStored(NAME_KEY, cleanName(raw))
  listeners.forEach((l) => l())
}
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
export const useProfileName = () => useSyncExternalStore(subscribe, getName)

/** "Good morning" / "Good afternoon" / "Good evening" by the clock in Karachi (UTC+5, no daylight saving). */
export function greeting(now: Date = new Date()): string {
  const h = (now.getUTCHours() + 5) % 24
  return h >= 5 && h < 12 ? 'Good morning' : h >= 12 && h < 17 ? 'Good afternoon' : 'Good evening'
}

/** The landing page has been passed in this tab (Get started or Open dashboard), so the dashboard may open. */
const PASSED = 'welcome.passed'
export function markWelcomePassed(): void {
  try {
    sessionStorage.setItem(PASSED, '1')
  } catch {
    passedInMemory = true
  }
}
let passedInMemory = false
export function welcomePassed(): boolean {
  try {
    return sessionStorage.getItem(PASSED) === '1' || passedInMemory
  } catch {
    return passedInMemory
  }
}
