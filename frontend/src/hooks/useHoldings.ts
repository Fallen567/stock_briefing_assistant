import { useCallback, useEffect, useRef, useState } from 'react'
import { errorMessage, getHoldings, HOLDINGS_CHANGED, type Portfolio } from '@/lib/api'

const POLL_MS = 60_000
const WAITING_POLL_MS = 4_000 // a new holding is still waiting for its first price

/** The portfolio, kept fresh: reloads after any change, and once a minute. */
export function useHoldings() {
  const [state, setState] = useState<{ data: Portfolio | null; error: string | null }>({ data: null, error: null })
  const latest = useRef(0) // ignore answers that arrive after a newer request or a local change

  const refresh = useCallback(() => {
    const mine = ++latest.current
    getHoldings()
      .then((data) => {
        if (mine === latest.current) setState({ data, error: null })
      })
      .catch((err: unknown) => {
        if (mine === latest.current) setState((s) => ({ data: s.data, error: errorMessage(err) }))
      })
  }, [])

  const waiting = (state.data?.totals.missing_quotes ?? 0) > 0
  useEffect(() => {
    refresh()
    window.addEventListener(HOLDINGS_CHANGED, refresh)
    return () => window.removeEventListener(HOLDINGS_CHANGED, refresh)
  }, [refresh])
  useEffect(() => {
    const id = window.setInterval(refresh, waiting ? WAITING_POLL_MS : POLL_MS)
    return () => window.clearInterval(id)
  }, [refresh, waiting])

  /** Optimistic UI: take a row off the screen at once, before the server confirms. */
  const hide = useCallback((id: number) => {
    latest.current++
    setState((s) => (s.data ? { ...s, data: { ...s.data, holdings: s.data.holdings.filter((l) => l.id !== id) } } : s))
  }, [])

  return { ...state, refresh, hide }
}
