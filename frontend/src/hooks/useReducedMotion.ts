import { useEffect, useState } from 'react'
import { useAppSettings } from '@/hooks/useAppSettings'

const QUERY = '(prefers-reduced-motion: reduce)'
const deviceWantsLess = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(QUERY).matches

/**
 * Follow the OS in device mode. Explicit settings and individual switches also
 * control animations outside Motion, including SVG, canvas and ECharts.
 */
export function useReducedMotion(group?: 'tickers' | 'transitions'): boolean {
  const { settings } = useAppSettings()
  const [device, setDevice] = useState(deviceWantsLess)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(QUERY)
    const onChange = () => setDevice(mq.matches)
    mq.addEventListener?.('change', onChange)
    return () => mq.removeEventListener?.('change', onChange)
  }, [])
  return (settings.motion === 'device' && device) || settings.motion === 'reduced' || settings.motion === 'off' || !!(group && !settings[group])
}
