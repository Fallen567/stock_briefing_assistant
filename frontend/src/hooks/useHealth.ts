import { useEffect, useState } from 'react'
import { getHealth, type Health } from '@/lib/api'

const POLL_MS = 60_000

export type HealthState =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; health: Health }

/** Data freshness for the status bar; re-checked every minute. `retry` forces an immediate re-check. */
export function useHealth() {
  const [state, setState] = useState<HealthState>({ phase: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const ctrl = new AbortController()
    const check = () =>
      getHealth(ctrl.signal)
        .then((health) => setState({ phase: 'ready', health }))
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') return
          // keep showing the last good data if a later refresh fails
          setState((prev) => (prev.phase === 'ready' ? prev : { phase: 'error', message: err instanceof Error ? err.message : 'Unknown error' }))
        })
    void check()
    const id = window.setInterval(() => void check(), POLL_MS)
    return () => {
      ctrl.abort()
      window.clearInterval(id)
    }
  }, [attempt])

  return { state, retry: () => setAttempt((n) => n + 1) }
}
