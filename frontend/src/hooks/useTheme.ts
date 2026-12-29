import { useCallback, useEffect, useState } from 'react'
import { readStored, writeStored } from '@/lib/briefingSettings'

export type ThemePref = 'light' | 'dark' | 'system'

const KEY = 'theme'
const prefersDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches

function apply(pref: ThemePref) {
  const dark = pref === 'dark' || (pref === 'system' && prefersDark())
  document.documentElement.classList.toggle('dark', dark)
}

/** Light / dark / follow-the-device, remembered between visits (Gilbert: give control, consider situation). */
export function useTheme() {
  const [pref, setPref] = useState<ThemePref>(() => {
    const v = readStored(KEY) // safe when storage is blocked
    return v === 'light' || v === 'dark' ? v : 'system'
  })

  const [deviceDark, setDeviceDark] = useState(prefersDark)
  useEffect(() => {
    apply(pref)
    if (pref !== 'system') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => {
      setDeviceDark(mq.matches)
      apply('system')
    }
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [pref])

  const set = useCallback((next: ThemePref) => {
    writeStored(KEY, next)
    if (next === 'system') setDeviceDark(prefersDark())
    setPref(next)
  }, [])

  return { pref, set, dark: pref === 'dark' || (pref === 'system' && deviceDark) }
}
