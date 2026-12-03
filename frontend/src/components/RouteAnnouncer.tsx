import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'

/**
 * Tells people who cannot see the page that it changed (WCAG 2.4.2 page titled, 4.1.3 status messages).
 * A single-page app never reloads, so a screen reader would stay silent after a link is followed. After every
 * navigation (not the first load) this:
 *  1. waits for the new page's heading (lazy pages arrive a moment later) and moves keyboard focus to it, so the next
 *     Tab starts inside the new page and not back in the sidebar;
 *  2. says the new document title in a polite live region.
 * The title itself is set by each page (PageHeader / StockDetail).
 */
export function RouteAnnouncer() {
  const { pathname, search } = useLocation()
  // The page that was showing at the last run. The first load (and React's development double run of effects) is not a navigation.
  const shown = useRef(`${pathname}${search}`)
  const [message, setMessage] = useState('')

  useEffect(() => {
    const here = `${pathname}${search}`
    if (shown.current === here) return
    shown.current = here
    let done = false
    const finish = () => {
      if (done) return
      const h1 = document.querySelector<HTMLElement>('main h1')
      if (!h1) return
      done = true
      observer.disconnect()
      window.clearTimeout(giveUp)
      // Wait one more beat so the page's own title effect has run.
      window.setTimeout(() => {
        const active = document.activeElement
        // Never pull focus out of a dialog or the field someone is typing in.
        const inDialog = active instanceof HTMLElement && active.closest('[role="dialog"]')
        // ...nor from someone who has already started to use the new page.
        const alreadyInPage = active instanceof HTMLElement && active.id !== 'main' && !!active.closest('main')
        if (!inDialog && !alreadyInPage) h1.focus({ preventScroll: true })
        // Clear first so the same title announced twice in a row is still spoken.
        setMessage('')
        window.setTimeout(() => setMessage(document.title.replace(' · PSX Briefing', '')), 30)
      }, 60)
    }
    const observer = new MutationObserver(finish)
    observer.observe(document.getElementById('main') ?? document.body, { childList: true, subtree: true })
    const giveUp = window.setTimeout(() => {
      observer.disconnect()
      done = true
    }, 5000)
    finish()
    return () => {
      done = true
      observer.disconnect()
      window.clearTimeout(giveUp)
    }
  }, [pathname, search])

  return (
    <div role="status" aria-live="polite" aria-atomic="true" className="sr-only" data-testid="route-announcer">
      {message && `${message} page`}
    </div>
  )
}
