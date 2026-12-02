import { useCallback, useEffect, useState } from 'react'
import { readStored, writeStored } from '@/lib/briefingSettings'

const KEY = 'shortcuts'
const SEQUENCE_MS = 1500

/** Single-key shortcuts must be possible to switch off (WCAG 2.1.4), e.g. for voice-control users. */
export function useShortcutPref() {
  const [enabled, setEnabled] = useState(() => readStored(KEY) !== 'off')
  const set = useCallback((on: boolean) => {
    writeStored(KEY, on ? 'on' : 'off')
    setEnabled(on)
  }, [])
  return { enabled, set }
}

const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))

/**
 * Shneiderman: shortcuts for frequent users. `bindings` maps a key ("b", "?") or a two-key
 * sequence ("g h") to an action. Ignored while typing, in dialogs, or with Ctrl/Alt/Cmd held.
 */
export function useShortcuts(bindings: Record<string, () => void>, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    let prefix = ''
    let timer: number | undefined
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return
      if (e.key === 'Shift' || document.querySelector('[role="dialog"]')) return
      const key = e.key.toLowerCase()
      const combo = prefix ? `${prefix} ${key}` : key
      prefix = ''
      window.clearTimeout(timer)
      const action = bindings[combo]
      if (action) {
        e.preventDefault()
        action()
      } else if (Object.keys(bindings).some((b) => b.startsWith(`${key} `))) {
        prefix = key
        timer = window.setTimeout(() => (prefix = ''), SEQUENCE_MS)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.clearTimeout(timer)
    }
  }, [bindings, enabled])
}
