import { useCallback, useEffect, useState } from 'react'
import type { Mode } from '@/lib/chart'

const readMode = (): Mode => (document.documentElement.classList.contains('dark') ? 'dark' : 'light')

/** Which colour set the charts should use: follows the `dark` class the theme hook puts on <html>. */
export function useMode(): Mode {
  const [mode, setMode] = useState<Mode>(readMode)
  useEffect(() => {
    const observer = new MutationObserver(() => setMode(readMode()))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])
  return mode
}

/** The width of an element, kept up to date (charts are drawn at the size they are given). */
export function useWidth<T extends HTMLElement>() {
  const [width, setWidth] = useState(0)
  // A callback ref, because the element often appears later than the component (once data has loaded).
  const ref = useCallback((el: T | null) => {
    if (!el) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return { ref, width }
}
