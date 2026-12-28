import { fireEvent, render, screen, cleanup } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { ComfortControls } from '@/components/Comfort'
import { getAppSettings, parseSettings, reloadAppSettings, resetAppSettings, updateAppSettings } from '@/lib/appSettings'

afterEach(() => {
  cleanup()
  resetAppSettings()
})

it('migrates previous settings and rejects unknown motion values', () => {
  expect(parseSettings(JSON.stringify({ motion: 'reduced', depth: 'Advanced' }))).toMatchObject({
    motion: 'reduced', depth: 'Advanced', chrome: 'rich', transitions: true, reviewVoice: false,
  })
  expect(parseSettings(JSON.stringify({ motion: 'unknown' })).motion).toBe('device')
})

it('changes only visual preferences and restores custom switches on undo', () => {
  updateAppSettings({ motion: 'full', tickers: false, depth: 'Advanced', sensitivity: 'high', reviewVoice: true })
  const original = getAppSettings()
  render(<ComfortControls />)
  fireEvent.click(screen.getByRole('button', { name: 'Reset to HCI grounded defaults' }))
  expect(getAppSettings()).toMatchObject({ motion: 'off', chrome: 'compact', depth: 'Advanced', sensitivity: 'high', reviewVoice: true })
  fireEvent.click(screen.getByRole('button', { name: 'Undo preset' }))
  cleanup()
  reloadAppSettings()
  expect(getAppSettings()).toEqual(original)
})
