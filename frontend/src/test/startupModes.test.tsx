import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, type ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it } from 'vitest'
import { AskProvider, useAsk } from '@/components/ask/AskProvider'
import { AskSheet } from '@/components/ask/AskSheet'
import { BriefingProvider } from '@/components/briefing/BriefingProvider'
import { GestureProvider, useGestures } from '@/components/gestures/GestureProvider'
import { ToastProvider } from '@/components/Toast'
import { gesturesOnStart, parseSettings, reloadAppSettings, SETTINGS_KEY, voiceFirst, type InputMode } from '@/lib/appSettings'
import { heroForTime } from '@/lib/ascii/magic/catalog'
import type { FrameSource } from '@/lib/gestures/camera'
import { FakeEngine, makeBriefing } from './fakeSpeech'
import { makeVoiceDeps } from './fakeVoice'

/** A camera that counts how often it was started and stopped (how many are live = starts - stops). */
class CountingSource implements FrameSource {
  static starts = 0
  static stops = 0
  readonly stream = null
  async start() {
    CountingSource.starts += 1
  }
  stop() {
    CountingSource.stops += 1
  }
}

function useMode(mode: InputMode) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify({ inputMode: mode }))
  reloadAppSettings()
}

function Status() {
  const { status, stop } = useGestures()
  return (
    <>
      <span data-testid="camera">{status}</span>
      <button onClick={stop}>stop camera</button>
    </>
  )
}
function OpenAsk() {
  const { openAsk } = useAsk()
  return <button onClick={openAsk}>open ask</button>
}

function Mount({ children, voice }: { children?: ReactNode; voice?: ReturnType<typeof makeVoiceDeps> }) {
  return (
    <MemoryRouter>
      <ToastProvider>
        <BriefingProvider engine={new FakeEngine()} fetchBriefing={() => Promise.resolve(makeBriefing())}>
          <AskProvider>
            <GestureProvider source={() => new CountingSource()}>
              <Status />
              <OpenAsk />
              {voice && <AskSheet voiceDeps={voice.deps} />}
              {children}
            </GestureProvider>
          </AskProvider>
        </BriefingProvider>
      </ToastProvider>
    </MemoryRouter>
  )
}

const setVisibility = (v: 'hidden' | 'visible') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v })
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
  localStorage.clear()
  reloadAppSettings()
  CountingSource.starts = 0
  CountingSource.stops = 0
  setVisibility('visible')
})

describe('start-up modes (settings)', () => {
  it('keeps only known values, so an old or hand-edited setting never breaks the app', () => {
    expect(parseSettings(JSON.stringify({ art: 'loud', inputMode: 'telepathy', artLook: 'emoji' }))).toMatchObject({ art: 'calm', inputMode: 'standard', artLook: 'original' })
    expect(parseSettings(JSON.stringify({ art: 'expressive', inputMode: 'handsfree', artLook: 'dots' }))).toMatchObject({ art: 'expressive', inputMode: 'handsfree', artLook: 'dots' })
  })

  it('maps each mode to what starts by itself', () => {
    expect([voiceFirst('standard'), voiceFirst('voice'), voiceFirst('gestures'), voiceFirst('handsfree')]).toEqual([false, true, false, true])
    expect([gesturesOnStart('standard'), gesturesOnStart('voice'), gesturesOnStart('gestures'), gesturesOnStart('handsfree')]).toEqual([false, false, true, true])
  })
})

describe('camera start-up mode', () => {
  it('standard mode: the camera never starts by itself', async () => {
    render(<Mount />)
    await act(async () => {})
    expect(CountingSource.starts).toBe(0)
    expect(screen.getByTestId('camera')).toHaveTextContent('off')
  })

  it('gestures mode: the camera starts when the app opens, exactly once even with React StrictMode', async () => {
    useMode('gestures')
    render(
      <StrictMode>
        <Mount />
      </StrictMode>,
    )
    await act(async () => {})
    expect(CountingSource.starts - CountingSource.stops).toBe(1)
    expect(screen.getByTestId('camera')).toHaveTextContent('on')
  })

  it('a hidden tab lets go of the camera and takes it back on return; after Stop it stays off', async () => {
    useMode('handsfree')
    render(<Mount />)
    await act(async () => {})
    act(() => setVisibility('hidden'))
    expect(CountingSource.starts - CountingSource.stops).toBe(0)
    await act(async () => setVisibility('visible'))
    expect(CountingSource.starts - CountingSource.stops).toBe(1)
    await userEvent.click(screen.getByRole('button', { name: 'stop camera' }))
    act(() => setVisibility('hidden'))
    await act(async () => setVisibility('visible'))
    expect(CountingSource.starts - CountingSource.stops).toBe(0)
    expect(screen.getByTestId('camera')).toHaveTextContent('off')
  })
})

describe('voice start-up mode', () => {
  it('voice mode: Ask starts listening as soon as it opens, and says why', async () => {
    useMode('voice')
    const voice = makeVoiceDeps()
    render(<Mount voice={voice} />)
    await userEvent.click(screen.getByRole('button', { name: 'open ask' }))
    await act(async () => {})
    expect(voice.rec.started).toBe(1)
    expect(screen.getByTestId('voice-first-note')).toHaveTextContent('start-up mode is voice')
  })

  it('typing stops the listening (the person chose the keyboard)', async () => {
    useMode('handsfree')
    const voice = makeVoiceDeps()
    render(<Mount voice={voice} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'open ask' }))
    await act(async () => {})
    act(() => voice.rec.begin())
    await user.type(screen.getByLabelText('Type your question'), 'h')
    expect(voice.rec.aborted).toBeGreaterThan(0)
  })

  it('standard mode: Ask opens with the typing box and the microphone stays closed', async () => {
    const voice = makeVoiceDeps()
    render(<Mount voice={voice} />)
    await userEvent.click(screen.getByRole('button', { name: 'open ask' }))
    await act(async () => {})
    expect(voice.made.every((r) => r.started === 0)).toBe(true)
    expect(screen.queryByTestId('voice-first-note')).toBeNull()
  })
})

describe('Home banner follows the trading day (Karachi time, UTC+5)', () => {
  it('sunrise before the open, PSX while the market is open, northern lights after the close and at weekends', () => {
    // Monday 7 December 2026
    expect(heroForTime(new Date('2026-12-07T03:00:00Z'))).toBe('mountain-sunrise') // 08:00 PKT
    expect(heroForTime(new Date('2026-12-07T06:00:00Z'))).toBe('psx-constellation') // 11:00 PKT
    expect(heroForTime(new Date('2026-12-07T12:00:00Z'))).toBe('northern-lights') // 17:00 PKT
    expect(heroForTime(new Date('2026-12-05T06:00:00Z'))).toBe('northern-lights') // Saturday
  })
})
