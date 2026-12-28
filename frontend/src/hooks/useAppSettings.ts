import { useCallback, useSyncExternalStore } from 'react'
import { getAppSettings, resetAppSettings, subscribeAppSettings, updateAppSettings, type AppSettings } from '@/lib/appSettings'

/** The current app settings, plus a setter. Re-renders when any setting changes. */
export function useAppSettings() {
  const settings = useSyncExternalStore(subscribeAppSettings, getAppSettings)
  const set = useCallback((patch: Partial<AppSettings>) => updateAppSettings(patch), [])
  return { settings, set, reset: resetAppSettings }
}

export function useAmbientArt() {
  const { settings: s } = useAppSettings()
  return s.art !== 'off' && s.ambient && s.accents && s.motion !== 'off'
}
