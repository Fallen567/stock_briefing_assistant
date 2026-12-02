import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, errorMessage, HOLDINGS_CHANGED } from '@/lib/api'
import { getAppSettings, subscribeAppSettings } from '@/lib/appSettings'

const POLL_MS = 60_000

/**
 * Loads something from the backend and keeps it fresh (every minute, and right after the user changes
 * holdings). While it reloads the PREVIOUS data stays on screen (no skeleton flash, no layout jump);
 * `refreshing` lets the screen dim it slightly after a user-made change.
 * `load` must keep the same identity between renders (a module-level function or useCallback).
 */
export function useResource<T>(load: () => Promise<T>) {
  const [state, setState] = useState<{ data: T | null; error: string | null; errorCode?: string; refreshing: boolean }>({
    data: null,
    error: null,
    refreshing: false,
  })
  const latest = useRef(0) // ignore answers that arrive after a newer request

  const fetchNow = useCallback(() => {
    const mine = ++latest.current
    load()
      .then((data) => {
        if (mine === latest.current) setState({ data, error: null, refreshing: false })
      })
      .catch((err: unknown) => {
        if (mine === latest.current) setState((s) => ({ data: s.data, error: errorMessage(err), errorCode: err instanceof ApiError ? err.code : undefined, refreshing: false }))
      })
  }, [load])

  useEffect(() => {
    fetchNow()
    const onChange = () => {
      setState((s) => (s.data ? { ...s, refreshing: true } : s)) // the user changed something: dim, don't blank
      fetchNow()
    }
    window.addEventListener(HOLDINGS_CHANGED, onChange)
    // The needs-attention sensitivity changes what the backend answers, so every screen asks again (briefing and Ask
    // read the same setting when they next run).
    let level = getAppSettings().sensitivity
    const unsubscribe = subscribeAppSettings(() => {
      if (getAppSettings().sensitivity !== level) {
        level = getAppSettings().sensitivity
        onChange()
      }
    })
    const id = window.setInterval(fetchNow, POLL_MS)
    return () => {
      window.removeEventListener(HOLDINGS_CHANGED, onChange)
      unsubscribe()
      window.clearInterval(id)
    }
  }, [fetchNow])

  return { ...state, retry: fetchNow }
}
