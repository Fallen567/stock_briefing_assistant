import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it } from 'vitest'
import { Backdrop } from '@/components/Backdrop'
import { BackgroundPicker } from '@/components/BackgroundPicker'
import { RequireWelcome } from '@/components/RequireWelcome'
import { getAppSettings, reloadAppSettings, SETTINGS_KEY } from '@/lib/appSettings'
import { INTRO_KEY } from '@/lib/briefingSettings'
import { cleanName, greeting, markWelcomePassed } from '@/lib/profile'

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  reloadAppSettings()
})

function Where() {
  const { pathname, state } = useLocation() as { pathname: string; state: { from?: string } | null }
  return <span data-testid="where">{pathname}{state?.from ? ` from ${state.from}` : ''}</span>
}
function app(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/welcome" element={<Where />} />
        <Route path="*" element={<RequireWelcome><Where /></RequireWelcome>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('the front door', () => {
  it('a first visit goes to the landing page and remembers where it was going', () => {
    app('/stock/LUCK')
    expect(screen.getByTestId('where')).toHaveTextContent('/welcome from /stock/LUCK')
  })

  it('someone who has set the app up goes straight to the dashboard (no forced detour)', () => {
    localStorage.setItem(INTRO_KEY, '1')
    app('/')
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/)
  })

  it('after Get started in this tab, the dashboard opens even before setup is finished', () => {
    markWelcomePassed()
    app('/portfolio')
    expect(screen.getByTestId('where')).toHaveTextContent('/portfolio')
  })
})

describe('Make it yours', () => {
  it('a name is kept as plain letters only, never markup', () => {
    expect(cleanName('  Aimen  ')).toBe('Aimen')
    expect(cleanName('<b>Amna</b>')).toBe('bAmnab')
    expect(cleanName('Umm e Aimen')).toBe('Umm e Aimen')
    expect(cleanName('حماد')).toBe('حماد')
    expect(cleanName('x'.repeat(60))).toHaveLength(40)
  })

  it('greets by the time of day in Karachi (UTC+5)', () => {
    expect(greeting(new Date('2026-12-09T03:00:00Z'))).toBe('Good morning') // 08:00 PKT
    expect(greeting(new Date('2026-12-09T09:00:00Z'))).toBe('Good afternoon') // 14:00 PKT
    expect(greeting(new Date('2026-12-09T15:00:00Z'))).toBe('Good evening') // 20:00 PKT
  })
})

describe('backgrounds', () => {
  it('picking one applies it at once and shows which is chosen', async () => {
    render(<BackgroundPicker />)
    await userEvent.click(screen.getByTestId('bg-ocean'))
    expect(getAppSettings().background).toBe('ocean')
    expect(screen.getByTestId('bg-ocean')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('bg-none')).toHaveAttribute('aria-pressed', 'false')
  })

  it('plain draws nothing; a colour field sits behind everything and catches no clicks', () => {
    const { container, rerender } = render(<Backdrop />)
    expect(container).toBeEmptyDOMElement()
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ background: 'dusk' }))
    reloadAppSettings()
    rerender(<Backdrop />)
    const layer = screen.getByTestId('backdrop')
    expect(layer).toHaveAttribute('aria-hidden', 'true')
    expect(layer).toHaveClass('pointer-events-none', '-z-10')
    expect(layer.querySelector('.backdrop-dusk')).not.toBeNull()
  })

  it('an animated scene gets a dimming layer, so the page never competes with the picture', () => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ background: 'scene-sea' }))
    reloadAppSettings()
    render(<Backdrop />)
    expect(screen.getByTestId('backdrop').querySelector('.backdrop-dim')).not.toBeNull()
  })
})
