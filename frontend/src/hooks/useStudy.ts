import { useSyncExternalStore } from 'react'
import { activeSession, getStudySnapshot, subscribeStudy } from '@/lib/study'

/** The study store as React state: the data, whether storage really persists, and the running session (or null). */
export function useStudy() {
  const { data, persistent } = useSyncExternalStore(subscribeStudy, getStudySnapshot)
  return { data, persistent, session: activeSession(data) }
}
