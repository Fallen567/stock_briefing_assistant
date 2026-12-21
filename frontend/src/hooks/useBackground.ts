import { useEffect, useState } from 'react'
import { useAppSettings } from '@/hooks/useAppSettings'
import { useReducedMotion } from '@/hooks/useReducedMotion'

export const GRADIENTS = ['dawn', 'ocean', 'forest', 'dusk'] as const

/** Phones and small windows hold every background still: motion behind content costs battery and attention there. */
function useWide() {
  const [wide, setWide] = useState(() => typeof matchMedia === 'undefined' || matchMedia('(min-width: 768px)').matches)
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return
    const mq = matchMedia('(min-width: 768px)')
    const on = () => setWide(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return wide
}

/** Does the chosen background move right now? (Used by the sidebar's Pause button.) */
export function useBackgroundMoving(): boolean {
  const { settings } = useAppSettings()
  const reduced = useReducedMotion()
  const wide = useWide()
  const animatable = settings.background !== 'none' && settings.background !== 'photo'
  return animatable && settings.backgroundMotion && !reduced && wide
}

