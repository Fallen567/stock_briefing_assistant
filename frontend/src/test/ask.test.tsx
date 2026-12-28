import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AskProvider, useAsk } from '@/components/ask/AskProvider'
import { AskSheet } from '@/components/ask/AskSheet'
import { BriefingProvider, useBriefing } from '@/components/briefing/BriefingProvider'
import { ToastProvider } from '@/components/Toast'
import { ApiError, askQuestion, type AskReply } from '@/lib/api'
import { setLearning } from '@/lib/learning'
import { FakeEngine, makeBriefing, voice } from './fakeSpeech'
import { FakeMic, makeVoiceDeps } from './fakeVoice'

vi.mock('@/lib/api', async (original) => ({ ...(await original<typeof import('@/lib/api')>()), askQuestion: vi.fn() }))
const ask = vi.mocked(askQuestion)

const reply = (over: Partial<AskReply> = {}): AskReply => ({
  intent: 'stock',
  sentences: [
    { id: 's1', key: 'a', text: 'Lucky Cement Limited (LUCK) last traded at Rs 429.00, −0.24% today.', speech: 'Lucky Cement Limited (LUCK) last traded at 429.00 rupees, minus 0.24 percent today.' },
    { id: 's2', key: 'b', text: 'The market is closed.', speech: 'The market is closed.' },
  ],
  link: { to: '/stock/LUCK', label: 'Open LUCK details' },
  follow_ups: [{ label: 'Anything unusual today?', q: 'anything unusual today' }],
  symbol: 'LUCK',
  candidates: [],
  items: [],
  data: null,
  disclaimer: 'Information only, not investment advice.',
  ...over,
})

function Probe() {
  const { pathname } = useLocation()
  const { openAsk } = useAsk()
  const { player, state } = useBriefing()
  return (
    <>
      <span data-testid="path">{pathname}</span>
      <span data-testid="briefing">{state.status}</span>
      <button onClick={openAsk}>open ask</button>
      <button onClick={() => player.play()}>start briefing</button>
    </>
  )
}

function mount(options: { engine?: FakeEngine; voiceOptions?: Parameters<typeof makeVoiceDeps>[0] } = {}) {
  const engine = options.engine ?? new FakeEngine()
  const fake = makeVoiceDeps(options.voiceOptions)
  const view = render(
    <MemoryRouter>
      <ToastProvider>
        <BriefingProvider engine={engine} fetchBriefing={() => Promise.resolve(makeBriefing())} watchdogMs={3000} voiceWaitMs={500}>
          <AskProvider>
            <Probe />
            <AskSheet voiceDeps={fake.deps} />
          </AskProvider>
        </BriefingProvider>
      </ToastProvider>
    </MemoryRouter>,
  )
  return { engine, fake, view }
}

async function openSheet() {
  const user = userEvent.setup()
  return { user, dialog: async () => { await user.click(screen.getByRole('button', { name: 'open ask' })); return screen.getByRole('dialog', { name: 'Ask' }) } }
}

beforeEach(() => {
  ask.mockReset()
  localStorage.clear()
})
afterEach(() => vi.restoreAllMocks())

describe('Ask sheet: typing', () => {
  it('opens with the typing box focused, suggestions and a plain note about the speech service', async () => {
    mount()
    const { dialog } = await openSheet()
    const d = await dialog()
    expect(screen.getByLabelText('Type your question')).toHaveFocus()
    expect(within(d).getByRole('button', { name: 'How is my portfolio doing?' })).toBeVisible()
    expect(screen.getByTestId('speech-privacy')).toHaveTextContent(/may send what you say to its maker.s servers/)
    expect(within(d).getByText('Information only, not investment advice.')).toBeVisible()
  })

  it('asks the backend, shows the answer and reads it aloud, one sentence at a time', async () => {
    ask.mockResolvedValue(reply())
    const { engine } = mount()
    const { user, dialog } = await openSheet()
    await dialog()
    await user.type(screen.getByLabelText('Type your question'), 'how is lucky cement doing')
    await user.click(screen.getByRole('button', { name: 'Ask' }))
    expect(ask).toHaveBeenCalledWith({ q: 'how is lucky cement doing', symbol: undefined, context_symbol: undefined }, expect.any(AbortSignal))
    const answer = await screen.findByRole('region', { name: 'Answer' })
    expect(answer).toHaveTextContent('Lucky Cement Limited (LUCK) last traded at Rs 429.00, −0.24% today.')
    expect(screen.getByTestId('heard')).toHaveTextContent('You asked: “how is lucky cement doing”')
    expect(engine.texts).toEqual(['Lucky Cement Limited (LUCK) last traded at 429.00 rupees, minus 0.24 percent today.']) // the SPOKEN form
    act(() => engine.start())
    act(() => engine.end())
    expect(engine.texts).toHaveLength(2)
    expect(within(answer).getByRole('link', { name: /Open LUCK details/ })).toHaveAttribute('href', '/stock/LUCK')
  })

  it('a suggestion chip asks straight away', async () => {
    ask.mockResolvedValue(reply({ intent: 'portfolio', link: null }))
    mount()
    const { user, dialog } = await openSheet()
    await dialog()
    await user.click(screen.getByRole('button', { name: 'Recent notices' }))
    expect(ask.mock.calls[0][0].q).toBe('recent notices')
    expect(await screen.findByRole('region', { name: 'Answer' })).toBeVisible()
  })

  it('follow-up chips ask the next question', async () => {
    ask.mockResolvedValue(reply())
    mount()
    const { user, dialog } = await openSheet()
    await dialog()
    await user.type(screen.getByLabelText('Type your question'), 'luck{Enter}')
    await screen.findByRole('region', { name: 'Answer' })
    await user.click(screen.getByRole('button', { name: 'Anything unusual today?' }))
    expect(ask.mock.calls[1][0].q).toBe('anything unusual today')
  })

  it('shows a loading state while waiting', async () => {
    ask.mockReturnValue(new Promise(() => undefined))
    mount()
    const { user, dialog } = await openSheet()
    await dialog()
    await user.type(screen.getByLabelText('Type your question'), 'market{Enter}')
    expect(screen.getByTestId('ask-loading')).toHaveTextContent('Looking that up')
  })

  it('says what went wrong and offers to try again', async () => {
    ask.mockRejectedValueOnce(new ApiError('Could not reach the data service. Check that it is running, then try again.'))
    ask.mockResolvedValueOnce(reply())
    mount()
    const { user, dialog } = await openSheet()
    await dialog()
    await user.type(screen.getByLabelText('Type your question'), 'market{Enter}')
    const alert = await screen.findByTestId('ask-error')
    expect(alert).toHaveTextContent('Could not reach the data service')
    await user.click(within(alert).getByRole('button', { name: /Try again/ }))
    expect(await screen.findByRole('region', { name: 'Answer' })).toBeVisible()
    expect(ask).toHaveBeenCalledTimes(2)
  })

  it('never guesses between close matches: it lists them, and a pick is sent as the chosen symbol', async () => {
    ask.mockResolvedValueOnce(
      reply({
        intent: 'ambiguous',
        symbol: null,
        link: null,
        follow_ups: [],
        sentences: [{ id: 's1', key: 'x', text: 'More than one company fits that, so I’m not going to pick one for you. Which did you mean?', speech: 'More than one company fits that.' }],
        candidates: [
          { symbol: 'LUCK', name: 'Lucky Cement Limited', sector: 'Cement' },
          { symbol: 'LCI', name: 'Lucky Core Industries Limited', sector: 'Chemical' },
        ],
      }),
    )
    ask.mockResolvedValueOnce(reply())
    mount()
    const { user, dialog } = await openSheet()
    await dialog()
    await user.type(screen.getByLabelText('Type your question'), 'lucky{Enter}')
    const list = await screen.findByRole('list', { name: 'Companies that fit' })
    expect(within(list).getAllByRole('button')).toHaveLength(2)
    await user.click(within(list).getByRole('button', { name: /LCI/ }))
    expect(ask.mock.calls[1][0]).toMatchObject({ symbol: 'LCI' })
  })

  it('passes the stock page in view as context', async () => {
    ask.mockResolvedValue(reply())
    function Page() {
      const { setContextSymbol } = useAsk()
      return <button onClick={() => setContextSymbol('OGDC')}>focus ogdc</button>
    }
    const engine = new FakeEngine()
    const fake = makeVoiceDeps()
    render(
      <MemoryRouter>
        <ToastProvider>
          <BriefingProvider engine={engine} fetchBriefing={() => Promise.resolve(makeBriefing())}>
            <AskProvider>
              <Probe />
              <Page />
              <AskSheet voiceDeps={fake.deps} />
            </AskProvider>
          </BriefingProvider>
        </ToastProvider>
      </MemoryRouter>,
    )
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'focus ogdc' }))
    await user.click(screen.getByRole('button', { name: 'open ask' }))
    expect(screen.getByRole('button', { name: 'How is OGDC doing?' })).toBeVisible() // the first suggestion is about this stock
    await user.type(screen.getByLabelText('Type your question'), 'tell me about this one{Enter}')
    expect(ask.mock.calls[0][0]).toMatchObject({ context_symbol: 'OGDC' })
  })

  it('ignores an answer that arrives after a newer question', async () => {
    let first!: (r: AskReply) => void
    ask.mockReturnValueOnce(new Promise<AskReply>((r) => (first = r)))
    ask.mockResolvedValueOnce(reply({ sentences: [{ id: 's1', key: 'n', text: 'The newer answer.', speech: 'The newer answer.' }] }))
    const { engine } = mount()
    const { user, dialog } = await openSheet()
    await dialog()
    const box = screen.getByLabelText('Type your question')
    await user.type(box, 'first question{Enter}')
    await user.clear(box)
    await user.type(box, 'second question{Enter}')
    expect(await screen.findByText('The newer answer.')).toBeVisible()
    await act(async () => first(reply({ sentences: [{ id: 's1', key: 'o', text: 'The stale answer.', speech: 'The stale answer.' }] })))
    expect(screen.queryByText('The stale answer.')).toBeNull()
    expect(engine.texts).toEqual(['The newer answer.'])
  })

  it('ignores an answer that arrives after the sheet was closed', async () => {
    let late!: (r: AskReply) => void
    ask.mockReturnValueOnce(new Promise<AskReply>((r) => (late = r)))
    const { engine } = mount()
    const { user, dialog } = await openSheet()
    await dialog()
    await user.type(screen.getByLabelText('Type your question'), 'market{Enter}')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    await act(async () => late(reply()))
    expect(engine.texts).toEqual([]) // nothing is read out to an empty screen
  })

  it('moves around by command without asking the backend', async () => {
    mount()
    const { user, dialog } = await openSheet()
    await dialog()
    await user.type(screen.getByLabelText('Type your question'), 'open portfolio{Enter}')
    expect(ask).not.toHaveBeenCalled()
    expect(screen.getByTestId('path')).toHaveTextContent('/portfolio')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('follows a navigate answer from the backend ("open lucky cement")', async () => {
    ask.mockResolvedValue(reply({ intent: 'navigate', link: { to: '/stock/LUCK', label: 'Open LUCK details' } }))
    mount()
    const { user, dialog } = await openSheet()
    await dialog()
    await user.type(screen.getByLabelText('Type your question'), 'open lucky cement{Enter}')
    await act(async () => {})
    expect(screen.getByTestId('path')).toHaveTextContent('/stock/LUCK')
  })

  it('the question length is capped', async () => {
    mount()
    const { dialog } = await openSheet()
    await dialog()
    expect(screen.getByLabelText('Type your question')).toHaveAttribute('maxlength', '200')
  })
})

describe('Ask sheet: spoken answers', () => {
  it('can be muted, the choice is remembered, and the text is still shown', async () => {
    ask.mockResolvedValue(reply())
    const { engine } = mount()
    const { user, dialog } = await openSheet()
    await dialog()
    const sw = screen.getByRole('switch', { name: /Spoken answers/ })
    expect(sw).toHaveAttribute('aria-checked', 'true')
    await user.click(sw)
    expect(sw).toHaveAttribute('aria-checked', 'false')
    expect(localStorage.getItem('ask.speak')).toBe('off')
    await user.type(screen.getByLabelText('Type your question'), 'market{Enter}')
    expect(await screen.findByRole('region', { name: 'Answer' })).toBeVisible()
    expect(engine.texts).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Read aloud' })) // on request it still reads
    expect(engine.texts).toHaveLength(1)
  })

  it('starts muted next time if it was muted', async () => {
    localStorage.setItem('ask.speak', 'off')
    mount()
    const { dialog } = await openSheet()
    await dialog()
    expect(screen.getByRole('switch', { name: /Spoken answers/ })).toHaveAttribute('aria-checked', 'false')
  })

  it('pauses a playing briefing while the answer is read, and the two voices never overlap', async () => {
    ask.mockResolvedValue(reply())
    const { engine } = mount({ engine: new FakeEngine([voice('Test Voice', 'en-GB')]) })
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'start briefing' }))
    await act(async () => {})
    act(() => engine.start())
    expect(screen.getByTestId('briefing')).toHaveTextContent('playing')
    await user.click(screen.getByRole('button', { name: 'open ask' }))
    await user.type(screen.getByLabelText('Type your question'), 'luck{Enter}')
    await screen.findByRole('region', { name: 'Answer' })
    expect(screen.getByTestId('briefing')).toHaveTextContent('paused')
    expect(screen.getByText(/briefing was paused for this answer/i)).toBeVisible()
    expect(engine.overlaps).toBe(0)
  })

  it('shows the text only, with a note, when the browser has no voices', async () => {
    ask.mockResolvedValue(reply())
    mount({ engine: new FakeEngine([]) })
    const { user, dialog } = await openSheet()
    await dialog()
    await user.type(screen.getByLabelText('Type your question'), 'luck{Enter}')
    await screen.findByRole('region', { name: 'Answer' })
    expect(screen.getByText(/no speech voices/i)).toBeVisible()
  })
})

describe('Ask sheet: the microphone', () => {
  it('never starts by itself', async () => {
    const { fake } = mount()
    const { dialog } = await openSheet()
    await dialog()
    await act(async () => {})
    expect(fake.mic.opened).toBe(0)
    expect(screen.getByRole('button', { name: 'Speak a question' })).toBeVisible()
  })

  it('listens with a live ring, shows "Heard", sends the same question as typing, and lets Edit fix it', async () => {
    ask.mockResolvedValue(reply())
    const { fake } = mount()
    const { user, dialog } = await openSheet()
    await dialog()
    await user.click(screen.getByRole('button', { name: 'Speak a question' }))
    await act(async () => {})
    act(() => fake.rec.begin())
    expect(screen.getByRole('button', { name: 'Stop listening' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText(/Listening/)).toBeVisible()
    expect(screen.getByTestId('mic-ring')).toHaveAttribute('data-metering', 'true')
    act(() => fake.rec.hear('how is lucky'))
    expect(screen.getByText('how is lucky')).toBeVisible()
    act(() => fake.rec.hear('How is Lucky Cement doing', true))
    expect(await screen.findByRole('region', { name: 'Answer' })).toBeVisible()
    expect(ask.mock.calls[0][0].q).toBe('How is Lucky Cement doing')
    expect(screen.getByTestId('heard')).toHaveTextContent('Heard: “How is Lucky Cement doing”')
    expect(fake.mic.released).toBe(true)
    await user.click(screen.getByRole('button', { name: /Edit/ }))
    expect(screen.getByLabelText('Type your question')).toHaveValue('How is Lucky Cement doing')
    expect(screen.getByLabelText('Type your question')).toHaveFocus()
  })

  it('explains a denied microphone and keeps typing available', async () => {
    ask.mockResolvedValue(reply())
    mount({ voiceOptions: { mic: new FakeMic({ name: 'NotAllowedError' }) } })
    const { user, dialog } = await openSheet()
    await dialog()
    await user.click(screen.getByRole('button', { name: 'Speak a question' }))
    await act(async () => {})
    const alert = await screen.findByTestId('voice-error')
    expect(alert).toHaveTextContent(/blocked for this site/)
    expect(alert).toHaveTextContent(/You can still type/)
    await user.type(screen.getByLabelText('Type your question'), 'market{Enter}')
    expect(await screen.findByRole('region', { name: 'Answer' })).toBeVisible()
  })

  it('says so, and stays usable by typing, in a browser without speech recognition', async () => {
    ask.mockResolvedValue(reply())
    mount({ voiceOptions: { unsupported: true } })
    const { user, dialog } = await openSheet()
    await dialog()
    const mic = screen.getByRole('button', { name: 'Voice input unavailable' })
    expect(mic).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByText(/isn.t available in this browser/)).toBeVisible()
    await user.click(mic)
    await act(async () => {})
    await user.type(screen.getByLabelText('Type your question'), 'market{Enter}')
    expect(await screen.findByRole('region', { name: 'Answer' })).toBeVisible()
  })

  it('reports no network and no speech in words', async () => {
    mount({ voiceOptions: { online: false } })
    const { user, dialog } = await openSheet()
    await dialog()
    await user.click(screen.getByRole('button', { name: 'Speak a question' }))
    expect(await screen.findByTestId('voice-error')).toHaveTextContent(/internet connection/)
  })

  it('releases the microphone when the sheet is closed', async () => {
    const { fake } = mount()
    const { user, dialog } = await openSheet()
    await dialog()
    await user.click(screen.getByRole('button', { name: 'Speak a question' }))
    await act(async () => {})
    act(() => fake.rec.begin())
    expect(fake.mic.released).toBe(false)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(fake.mic.released).toBe(true)
    expect(fake.rec.aborted).toBe(1)
  })

  it('releases the microphone when the page is left (unmount)', async () => {
    const { fake, view } = mount()
    const { user, dialog } = await openSheet()
    await dialog()
    await user.click(screen.getByRole('button', { name: 'Speak a question' }))
    await act(async () => {})
    act(() => fake.rec.begin())
    view.unmount()
    expect(fake.mic.released).toBe(true)
  })

  it('stops a playing briefing before listening, so the microphone does not hear it', async () => {
    const { engine, fake } = mount()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'start briefing' }))
    await act(async () => {})
    act(() => engine.start())
    await user.click(screen.getByRole('button', { name: 'open ask' }))
    await user.click(screen.getByRole('button', { name: 'Speak a question' }))
    await act(async () => {})
    expect(screen.getByTestId('briefing')).toHaveTextContent('paused')
    expect(fake.rec.started).toBe(1)
  })

  it('starting the microphone stops a chart sound, and a spoken answer stops one too (one sound at a time)', async () => {
    ask.mockResolvedValue(reply())
    const ctx = { currentTime: 0, destination: {}, closed: false, createOscillator: () => ({ type: 'sine', frequency: { setValueAtTime() {} }, connect() {}, disconnect() {}, start() {}, stop() {}, onended: null }), createGain: () => ({ gain: { setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} }), close: async () => { ctx.closed = true } }
    const { fake } = mount()
    const { buildTrend, sonifier: sound } = await import('@/lib/sonify')
    const spec = buildTrend([1, 2, 3])!
    ;(window as unknown as { AudioContext: unknown }).AudioContext = function () { return ctx }
    sound.play(spec, 'chart')
    expect(sound.getState().status).toBe('playing')
    const { user, dialog } = await openSheet()
    await dialog()
    await user.click(screen.getByRole('button', { name: 'Speak a question' }))
    await act(async () => {})
    expect(sound.getState().status).toBe('idle')
    expect(ctx.closed).toBe(true)
    act(() => fake.rec.begin())
    // a spoken answer takes the voice: start a sound again, then ask by typing
    ctx.closed = false
    sound.play(spec, 'chart')
    expect(sound.getState().status).toBe('playing')
    act(() => fake.rec.hear('How is Lucky Cement doing', true))
    await screen.findByRole('region', { name: 'Answer' })
    await act(async () => {})
    expect(sound.getState().status).toBe('idle') // the spoken answer took over
    expect(ctx.closed).toBe(true)
    delete (window as unknown as { AudioContext?: unknown }).AudioContext
    sound.stop()
  })
})

describe('Ask sheet: personalized suggestions', () => {
  const firstChip = (d: HTMLElement) => within(within(d).getByRole('list')).getAllByRole('button')[0]

  it('moves a question asked three times to the top, and a reset restores the default order', async () => {
    ask.mockResolvedValue(reply({ intent: 'unusual', symbol: null, link: null }))
    setLearning(true)
    mount()
    const { user, dialog } = await openSheet()
    for (let i = 0; i < 3; i++) {
      const d = await dialog()
      expect(within(d).getByText('Try asking')).toBeVisible() // not learned yet
      await user.click(within(d).getByRole('button', { name: 'Anything unusual today?' }))
      await screen.findByRole('region', { name: 'Answer' })
      await user.keyboard('{Escape}')
    }
    let d = await dialog()
    expect(within(d).getByText('Frequently asked first')).toBeVisible()
    expect(firstChip(d)).toHaveTextContent('Anything unusual today?')
    await user.keyboard('{Escape}')

    act(() => void setLearning(true)) // Settings → Reset learned preferences
    d = await dialog()
    expect(within(d).getByText('Try asking')).toBeVisible()
    expect(firstChip(d)).toHaveTextContent('How is my portfolio doing?')
  })
})
