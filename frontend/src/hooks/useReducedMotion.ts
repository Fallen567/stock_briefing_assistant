import { useEffect, useState } from 'react'
import { useAppSettings } from '@/hooks/useAppSettings'

const QUERY = '(prefers-reduced-motion: reduce)'
const deviceWantsLess = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(QUERY).matches

/**
 * True when animation should be off: the device asks for reduced motion OR the user chose "Reduce motion" in
 * Settings. (motion/react's own hook only knows about the device, so the app uses this one everywhere.)
 */
export function useReducedMotion(): boolean {
  const { settings } = useAppSettings()
  const [device, setDevice] = useState(deviceWantsLess)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(QUERY)
    const onChange = () => setDevice(mq.matches)
    mq.addEventListener?.('change', onChange)
    return () => mq.removeEventListener?.('change', onChange)
  }, [])
  return device || settings.motion === 'reduced'
}
