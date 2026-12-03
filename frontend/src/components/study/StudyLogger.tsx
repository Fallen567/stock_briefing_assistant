import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { describeClick, routePattern, SHORTCUT_KEYS } from '@/lib/studyEvents'
import { activeSession, logStudyEvent } from '@/lib/study'

/**
 * Feeds the study log while a session runs; renders nothing. With no running session every handler returns at once, so
 * nothing is recorded when study mode is off.
 */
export function StudyLogger() {
  const { pathname, search } = useLocation()
  const last = useRef('')
  const pointer = useRef('')

  useEffect(() => {
    const route = routePattern(pathname, search)
    if (route === last.current) return
    last.current = route // remembered even while no session runs, so the first page of a session is not mistaken for a repeat
    if (!activeSession()) return
    logStudyEvent('page_view', route, '')
  }, [pathname, search])

  useEffect(() => {
    const onPointer = (e: PointerEvent) => void (pointer.current = e.pointerType)
    const onClick = (e: MouseEvent) => {
      if (!activeSession()) return
      const d = describeClick(e.target as Element | null, e.detail, pointer.current)
      // Written after the click has finished: saving the log re-renders the page at once, and a re-render in the middle
      // of a click on a controlled radio button or checkbox would undo the click.
      if (d) window.setTimeout(() => logStudyEvent('click', d.target, d.modality), 0)
    }
    const onKey = (e: KeyboardEvent) => {
      if (!activeSession() || e.repeat || e.altKey) return
      const t = e.target
      const typing = t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))
      const later = (target: string) => void window.setTimeout(() => logStudyEvent('shortcut', target, 'keyboard'), 0)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') return later('key-ctrl-k')
      if (e.ctrlKey || e.metaKey || typing || document.querySelector('[role="dialog"]')) return
      if (SHORTCUT_KEYS.has(e.key.toLowerCase())) later(`key-${e.key === '/' ? 'slash' : e.key === '?' ? 'help' : e.key.toLowerCase()}`)
    }
    document.addEventListener('pointerdown', onPointer, true)
    document.addEventListener('click', onClick, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onPointer, true)
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [])

  return null
}
