import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BriefingPanel } from '@/components/briefing/BriefingPanel'
import { BriefingProvider, useBriefing } from '@/components/briefing/BriefingProvider'
import { DEFAULT_SETTINGS, INTRO_KEY, introSeen, loadSettings, markIntroSeen, saveSettings } from '@/lib/briefingSettings'
import { karaokeRange } from '@/lib/karaoke'
import { chooseVoice, sortVoices } from '@/lib/speech'
import { FakeEngine, makeBriefing, voice } from './fakeSpeech'

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('voices', () => {
  const list = [
    voice('Alex', 'en-US'),
    voice('Microsoft Zira', 'en-GB'),
    voice('Microsoft Asad Online (Natural)', 'en-PK'),
    voice('Neerja Online (Natural)', 'en-IN'),
    voice('Hindi', 'hi-IN'),
    voice('Salma', 'ur-PK'),
  ]
  it('puts natural en-PK first, then en-IN, then en-GB, then other English, then other languages', () => {
    expect(sortVoices(list).map((v) => v.name)).toEqual([
      'Microsoft Asad Online (Natural)',
      'Neerja Online (Natural)',
      'Microsoft Zira',
      'Alex',
      'Hindi',
      'Salma',
    ])
  })
  it('keeps the saved voice while it exists, and falls back to the best one when it does not', () => {
    expect(chooseVoice(list, 'Alex')?.name).toBe('Alex')
    expect(chooseVoice(list, 'Removed Voice')?.name).toBe('Microsoft Asad Online (Natural)')
    expect(chooseVoice([], null)).toBeNull()
  })
  it('uses the browser default when nothing is English', () => {
    const only = [voice('Hindi', 'hi-IN'), voice('Urdu', 'ur-PK', { isDefault: true })]
    expect(chooseVoice(only, null)?.name).toBe('Urdu')
  })
})

describe('karaoke', () => {
  it('finds the word at a character position', () => {
    const t = 'Your portfolio is up today'
    expect(karaokeRange(t, t, 5)).toEqual([5, 14])
    expect(karaokeRange(t, t, 0)).toEqual([0, 4])
    expect(karaokeRange(t, t, 999)).toEqual([21, 26])
  })
  it('scales the position when the spoken text is longer than the written text', () => {
    const [from, to] = karaokeRange('KSE-100 rose', 'K S E 100 rose', 10) ?? [0, 0]
    expect('KSE-100 rose'.slice(from, to)).toBe('rose')
  })
  it('gives nothing without a boundary event', () => {
    expect(karaokeRange('Hello', 'Hello', null)).toBeNull()
  })
})

describe('saved settings', () => {
  it('round-trips, and ignores damaged values', () => {
    saveSettings({ voiceURI: 'v', rate: 1.25, length: 'short' })
    expect(loadSettings()).toEqual({ voiceURI: 'v', rate: 1.25, length: 'short' })
    localStorage.setItem('briefing.settings', JSON.stringify({ voiceURI: 7, rate: 9, length: 'huge' }))
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
    localStorage.setItem('briefing.settings', '{not json')
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
  })

  it('does not crash when the browser blocks storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
    expect(() => saveSettings({ voiceURI: null, rate: 1.5, length: 'detailed' })).not.toThrow()
    expect(() => markIntroSeen()).not.toThrow()
    expect(introSeen()).toBe(true) // remembered for this visit even though storage failed
    expect(localStorage.getItem).toBeDefined()
    vi.restoreAllMocks()
    localStorage.removeItem(INTRO_KEY)
  })
})

function Harness({ engine, watchdogMs = 3000 }: { engine: FakeEngine; watchdogMs?: number }) {
  return (
    <BriefingProvider engine={engine} fetchBriefing={() => Promise.resolve(makeBriefing())} watchdogMs={watchdogMs} voiceWaitMs={500}>
      <Starter />
      <BriefingPanel />
    </BriefingProvider>
  )
}
function Starter() {
  const { player } = useBriefing()
  return <button onClick={() => player.play()}>start</button>
}

async function open(engine: FakeEngine) {
  const user = userEvent.setup()
  render(<Harness engine={engine} />)
  await user.click(screen.getByRole('button', { name: 'start' }))
  await act(async () => {})
  return user
}

describe('the player panel', () => {
  it('is hidden until the user starts it', () => {
    render(<Harness engine={new FakeEngine()} />)
    expect(screen.queryByRole('region', { name: 'Audio briefing' })).toBeNull()
  })

  it('has labelled, keyboard-reachable controls and honest status', async () => {
    const engine = new FakeEngine()
    await open(engine)
    const panel = screen.getByRole('region', { name: 'Audio briefing' })
    expect(within(panel).getByRole('status')).toHaveTextContent('Starting…')
    act(() => engine.start())
    expect(within(panel).getByRole('status')).toHaveTextContent('Playing')
    for (const name of ['Previous section', 'Pause', 'Next section', 'Replay from the start', 'Stop and close']) {
      expect(within(panel).getByRole('button', { name })).toBeEnabled()
    }
    expect(within(panel).getByRole('combobox', { name: 'Speaking speed' })).toHaveValue('1')
    expect(panel.querySelector('[data-speaking="true"]')).not.toBeNull()
  })

  it('the speaking bars are still when paused, and the transcript never uses a live region', async () => {
    const engine = new FakeEngine()
    const user = await open(engine)
    act(() => engine.start())
    await user.click(screen.getByRole('button', { name: 'Pause' }))
    const panel = screen.getByRole('region', { name: 'Audio briefing' })
    expect(panel.querySelector('[data-speaking="true"]')).toBeNull()
    expect(within(panel).getByRole('status')).toHaveTextContent('Paused')
    await user.click(within(panel).getByRole('button', { name: 'Transcript' }))
    expect(panel.querySelectorAll('[aria-live]')).toHaveLength(0)
    expect(panel.querySelectorAll('[role="status"]')).toHaveLength(1) // only the state line, never every sentence
  })

  it('shows the transcript by section; clicking a sentence plays from there, with the current one marked', async () => {
    const engine = new FakeEngine()
    const user = await open(engine)
    act(() => engine.start())
    await user.click(screen.getByRole('button', { name: 'Transcript' }))
    const transcript = screen.getByTestId('transcript')
    expect(within(transcript).getAllByRole('heading').map((h) => h.textContent)).toEqual(['The market', 'Your portfolio', 'Needs attention'])
    const first = within(transcript).getByRole('button', { name: /The KSE-100 rose today/ })
    expect(first).toHaveAttribute('aria-current', 'true')
    await user.click(within(transcript).getByRole('button', { name: /OGDC is 26%/ }))
    await act(async () => {})
    expect(engine.last.text).toBe('OGDC is 26 percent of your portfolio.')
    expect(within(transcript).getByRole('button', { name: /OGDC is 26%/ })).toHaveAttribute('aria-current', 'true')
  })

  it('highlights the current word when the browser reports word boundaries', async () => {
    const engine = new FakeEngine()
    const user = await open(engine)
    act(() => engine.start())
    await user.click(screen.getByRole('button', { name: 'Transcript' }))
    act(() => engine.boundary(4)) // "The K S E ..." -> the spoken character 4 maps near "KSE-100"
    expect(screen.getByTestId('transcript').querySelector('mark')).not.toBeNull()
  })

  it('with no voices it explains, keeps the transcript open and never shows "Playing"', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const engine = new FakeEngine([])
    render(<Harness engine={engine} />)
    await act(async () => {
      screen.getByRole('button', { name: 'start' }).click()
      await vi.advanceTimersByTimeAsync(700)
    })
    const panel = screen.getByRole('region', { name: 'Audio briefing' })
    expect(within(panel).getByRole('alert')).toHaveTextContent(/No speech voices were found/)
    expect(within(panel).getByRole('status')).toHaveTextContent('Can’t play')
    expect(within(panel).queryByText(/Playing/)).toBeNull()
    expect(screen.getByTestId('transcript')).toHaveTextContent('Information only, not investment advice.')
    vi.useRealTimers()
  })

  it('Esc hides the transcript first, then stops and closes the player', async () => {
    const engine = new FakeEngine()
    const user = await open(engine)
    act(() => engine.start())
    await user.click(screen.getByRole('button', { name: 'Transcript' }))
    await user.keyboard('{Escape}')
    expect(screen.queryByTestId('transcript')).toBeNull()
    expect(screen.getByRole('region', { name: 'Audio briefing' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('region', { name: 'Audio briefing' })).toBeNull()
    expect(engine.last.cancelled).toBe(true)
  })

  it('the speed control changes the speaking rate and is remembered', async () => {
    const engine = new FakeEngine()
    const user = await open(engine)
    act(() => engine.start())
    await user.selectOptions(screen.getByRole('combobox', { name: 'Speaking speed' }), '1.5')
    await act(async () => {})
    expect(engine.last.rate).toBe(1.5)
    expect(loadSettings().rate).toBe(1.5)
  })
})
