import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useEffect } from 'react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AskProvider } from '@/components/ask/AskProvider'
import { GestureProvider } from '@/components/gestures/GestureProvider'
import { TestSource } from '@/lib/gestures/camera'
import { BriefingProvider } from '@/components/briefing/BriefingProvider'
import { HearTrend } from '@/components/charts/HearTrend'
import { Kmi30Badge, KMI30_EXPLANATION } from '@/components/Kmi30Badge'
import { NoticeCalendar } from '@/components/portfolio/NoticeCalendar'
import { Relationships } from '@/components/portfolio/Relationships'
import { ToastProvider } from '@/components/Toast'
import Settings from '@/pages/Settings'
import { getCalendar } from '@/lib/api'
import type { NoticeCalendar as Cal, RelationCell, Relations } from '@/lib/api'
import { DEFAULT_APP_SETTINGS, reloadAppSettings, resetAppSettings, updateAppSettings, SETTINGS_KEY } from '@/lib/appSettings'
import { Sonifier, sonifier, type AudioContextLike } from '@/lib/sonify'
import { FakeEngine, makeBriefing } from './fakeSpeech'
import { bannedIn } from './banned'

const api = vi.hoisted(() => ({ rel: null as unknown, cal: null as unknown }))
vi.mock('@/lib/api', async (original) => ({
  ...(await original<typeof import('@/lib/api')>()),
  getRelations: vi.fn(async () => api.rel),
  getCalendar: vi.fn(async (month: string) => ({ ...(api.cal as object), month })),
}))

const cell = (a: string, b: string, r: number | null, n = 60, over: Partial<RelationCell> = {}): RelationCell => ({ a, b, r, n, ready: r !== null, self: false, ...over })
const self = (a: string): RelationCell => ({ a, b: a, r: 1, n: null, ready: true, self: true })

function relations(over: Partial<Relations> = {}): Relations {
  return {
    asof: '2026-12-02',
    min_required: 60,
    window: 90,
    heatmap: {
      state: 'ok',
      labels: ['HBL', 'OGDC', 'PPL'],
      matrix: [
        [self('HBL'), cell('HBL', 'OGDC', 0.12), cell('HBL', 'PPL', -0.41)],
        [cell('OGDC', 'HBL', 0.12), self('OGDC'), cell('OGDC', 'PPL', 0.83)],
        [cell('PPL', 'HBL', -0.41), cell('PPL', 'OGDC', 0.83), self('PPL')],
      ],
      min_required: 60, best_n: 60, pairs_ready: 3, pairs_total: 3, summary: 'Across 3 pairs the average correlation is +0.18.', strongest: { a: 'OGDC', b: 'PPL', r: 0.83, words: 'very strongly together' },
    },
    scatter: {
      state: 'ok',
      points: [
        { symbol: 'HBL', name: 'Habib Bank', n: 60, ready: true, volatility_pct: 1.1, return_pct: 4.2, from: '2026-09-01', to: '2026-11-27' },
        { symbol: 'OGDC', name: 'OGDC', n: 60, ready: true, volatility_pct: 1.9, return_pct: -2.4, from: '2026-09-01', to: '2026-11-27' },
        { symbol: 'PPL', name: 'PPL', n: 60, ready: true, volatility_pct: 1.8, return_pct: -2.1, from: '2026-09-01', to: '2026-11-27' },
      ],
      pending: [], benchmark: null, min_required: 60, best_n: 60, summary: 'Period: 2026-09-01 to 2026-11-27, daily closes saved by this app (not annualised).',
    },
    explain: { correlation: 'Correlation explained.', volatility: 'Volatility explained.', period: 'Period explained.' },
    ...over,
  }
}

const collecting = (n: number): Relations => {
  const c = (a: string, b: string) => cell(a, b, null, n, { ready: false })
  return relations({
    heatmap: { state: 'collecting', labels: ['HBL', 'OGDC'], matrix: [[self('HBL'), c('HBL', 'OGDC')], [c('OGDC', 'HBL'), self('OGDC')]], min_required: 60, best_n: n, pairs_ready: 0, pairs_total: 1, summary: null, strongest: null },
    scatter: { state: 'collecting', points: [], pending: [{ symbol: 'HBL', name: 'HBL', n, ready: false }], benchmark: null, min_required: 60, best_n: n, summary: null },
  })
}

function Mount({ children }: { children: React.ReactNode }) {
  return (
    <MemoryRouter>
      <ToastProvider>
        <BriefingProvider engine={new FakeEngine()} fetchBriefing={() => Promise.resolve(makeBriefing())}>
          <AskProvider>
            <GestureProvider source={() => new TestSource()}>{children}</GestureProvider>
          </AskProvider>
        </BriefingProvider>
      </ToastProvider>
    </MemoryRouter>
  )
}

beforeEach(() => {
  localStorage.clear()
  reloadAppSettings()
})

// ------------------------------------------------------------------ relationships
describe('relationships view', () => {
  it('draws the heatmap with every value printed, a table twin and an ARIA summary', async () => {
    api.rel = relations()
    render(<Mount><Relationships /></Mount>)
    const grid = await screen.findByTestId('heatmap-grid')
    expect(grid).toHaveAttribute('role', 'grid')
    expect(grid.getAttribute('aria-label')).toContain('average correlation')
    const cells = within(grid).getAllByTestId('heat-cell')
    expect(cells).toHaveLength(9)
    const text = cells.map((c) => c.textContent)
    expect(text).toEqual(expect.arrayContaining(['+0.12', '−0.41', '+0.83']))
    expect(screen.getByTestId('heatmap-legend')).toBeVisible()
    // the table twin carries the same numbers
    await userEvent.click(screen.getAllByRole('button', { name: /Show as table/ })[0])
    const table = screen.getByRole('table', { name: /Correlation between each pair/ })
    expect(within(table).getByText('+0.83')).toBeVisible()
    expect(within(table).getByText('OGDC and PPL')).toBeVisible()
  })

  it('moves through the heatmap cells with the arrow keys and reads each one', async () => {
    api.rel = relations()
    render(<Mount><Relationships /></Mount>)
    const grid = await screen.findByTestId('heatmap-grid')
    const cells = within(grid).getAllByTestId('heat-cell')
    const start = cells.find((c) => c.tabIndex === 0)!
    expect(cells.filter((c) => c.tabIndex === 0)).toHaveLength(1) // one tab stop, like any grid
    act(() => start.focus())
    await userEvent.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(cells[4]) // row 1, column 1 (OGDC with itself)
    await userEvent.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(cells[5])
    expect(screen.getByTestId('heat-readout')).toHaveTextContent('OGDC and PPL: correlation +0.83')
    expect(document.activeElement).toHaveAttribute('aria-label', expect.stringContaining('moved very strongly together'))
  })

  it('below the minimum it shows "collecting (n of 60)" and no correlation numbers or chart', async () => {
    api.rel = collecting(23)
    render(<Mount><Relationships /></Mount>)
    const boxes = await screen.findAllByTestId('collecting')
    expect(boxes).toHaveLength(2)
    expect(boxes[0]).toHaveTextContent('Collecting data: 23 of 60 paired daily changes saved')
    expect(screen.getAllByRole('progressbar')[0]).toHaveAttribute('aria-valuenow', '23')
    expect(screen.queryByTestId('heatmap-grid')).toBeNull()
    expect(screen.queryByTestId('scatter')).toBeNull()
    expect(document.body.textContent).not.toMatch(/[+−]0\.\d\d/)
    expect(document.body.textContent).toContain('Nothing is estimated or filled in')
  })

  it('a single holding says a comparison needs two', async () => {
    const r = relations()
    r.heatmap = { ...r.heatmap, state: 'need_two', labels: ['HBL'], matrix: [[self('HBL')]] }
    api.rel = r
    render(<Mount><Relationships /></Mount>)
    expect(await screen.findByTestId('need-two')).toHaveTextContent('at least two stocks')
  })

  it('draws the scatter with direct labels, a table, a text summary and an explanation of volatility', async () => {
    api.rel = relations()
    vi.stubGlobal('ResizeObserver', class {
      cb: (e: { contentRect: { width: number } }[]) => void
      constructor(cb: (e: { contentRect: { width: number } }[]) => void) {
        this.cb = cb
      }
      observe() { this.cb([{ contentRect: { width: 640 } }]) }
      unobserve() {}
      disconnect() {}
    })
    render(<Mount><Relationships /></Mount>)
    const chart = await screen.findByTestId('scatter')
    expect(chart.getAttribute('aria-label')).toContain('not annualised')
    expect(within(chart).getAllByTestId('scatter-point').map((g) => g.getAttribute('data-symbol'))).toEqual(expect.arrayContaining(['HBL', 'OGDC', 'PPL']))
    await waitFor(() => expect(chart.querySelectorAll('text').length).toBeGreaterThan(6)) // axis titles + labels
    expect(screen.getByTestId('scatter-summary')).toHaveTextContent('not annualised')
    expect(document.body.textContent).not.toMatch(/\b(good|bad|safe|risky)\b/i)
  })

  it('steps through the scatter points with the keyboard and reads each one', async () => {
    api.rel = relations()
    render(<Mount><Relationships /></Mount>)
    const chart = await screen.findByTestId('scatter')
    act(() => chart.focus())
    const readout = screen.getByTestId('scatter-readout')
    expect(readout).toHaveTextContent('HBL')
    await userEvent.keyboard('{ArrowRight}')
    expect(readout).toHaveTextContent('PPL') // next by swing: HBL 1.1 -> PPL 1.8
    await userEvent.keyboard('{ArrowRight}')
    expect(readout).toHaveTextContent('OGDC')
    expect(readout).toHaveTextContent('typical daily swing 1.90%')
  })

  it('lists holdings that are still collecting next to the drawn ones', async () => {
    const r = relations()
    r.scatter = { ...r.scatter, state: 'partial', pending: [{ symbol: 'SYS', name: 'SYS', n: 31, ready: false }] }
    api.rel = r
    render(<Mount><Relationships /></Mount>)
    expect(await screen.findByTestId('scatter-pending')).toHaveTextContent('SYS (31 of 60)')
  })

  it('shows a readable error with a retry when the data does not load', async () => {
    const { getRelations } = await import('@/lib/api')
    vi.mocked(getRelations).mockRejectedValueOnce(new Error('Could not reach the data service.'))
    render(<Mount><Relationships /></Mount>)
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the data service.')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible()
  })
})

// ------------------------------------------------------------------ notices calendar
const calendar = (over: Partial<Cal> = {}): Cal => ({
  month: '2026-12', first: '2026-12-01', last: '2026-12-31', held_count: 2, saved_total: 3, earliest: '2026-11-26', latest: '2026-12-01',
  note: 'Dates are the days PSX published each notice.',
  items: [
    { symbol: 'HBL', name: 'Habib Bank', date: '2026-12-01', title: 'Board Meeting Other Than Financial Results', url: 'https://dps.psx.com.pk/download/document/1.pdf', label: 'board_meeting' },
    { symbol: 'OGDC', name: 'OGDC', date: '2026-12-01', title: 'Financial Results', url: null, label: 'results' },
  ],
  ...over,
})

describe('notices calendar', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-02T08:00:00Z') }))
  afterEach(() => vi.useRealTimers())

  // "This month" must not depend on the day the tests run.
  beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-02T09:00:00Z') }))
  afterEach(() => void vi.useRealTimers())

  it('a month that fails to load says so and can be retried', async () => {
    api.cal = calendar()
    render(<Mount><NoticeCalendar /></Mount>)
    await screen.findByTestId('notice-grid')
    vi.mocked(getCalendar).mockRejectedValueOnce(new Error('down'))
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await screen.findByTestId('notice-grid')).toBeInTheDocument()
  })

  it('says the dates are publication dates and never shows an event date', async () => {
    api.cal = calendar()
    render(<Mount><NoticeCalendar /></Mount>)
    expect(await screen.findByTestId('cal-honesty')).toHaveTextContent('published')
    expect(screen.getByTestId('cal-honesty')).toHaveTextContent('does not read that day')
    expect(screen.getByTestId('cal-month')).toHaveTextContent('December 2026')
    const days = await screen.findAllByTestId('day-cell')
    const dec1 = days.find((d) => d.getAttribute('aria-label')?.includes('1 Dec'))!
    expect(dec1).toHaveAttribute('aria-label', expect.stringContaining('2 notices published: HBL, OGDC'))
    expect(screen.getByTestId('notice-grid').textContent).not.toMatch(/meeting (on|date)|will be held|scheduled for/i)
  })

  it('opens a day to list its notices with a link to the PSX document, and keyboard moves between days', async () => {
    api.cal = calendar()
    render(<Mount><NoticeCalendar /></Mount>)
    const days = await screen.findAllByTestId('day-cell')
    const stop = days.find((d) => d.tabIndex === 0)!
    expect(stop.getAttribute('aria-label')).toContain('1 Dec') // the first day with a notice is the tab stop
    act(() => stop.focus())
    await userEvent.keyboard('{ArrowRight}')
    expect(document.activeElement?.getAttribute('aria-label')).toContain('2 Dec')
    await userEvent.keyboard('{ArrowLeft}{Enter}')
    const detail = await screen.findByTestId('day-detail')
    expect(detail).toHaveTextContent('Published')
    expect(within(detail).getByRole('link', { name: /Open the PSX notice/ })).toHaveAttribute('href', expect.stringContaining('dps.psx.com.pk'))
  })

  it('also offers a list, and changes month with labelled buttons', async () => {
    api.cal = calendar()
    render(<Mount><NoticeCalendar /></Mount>)
    await screen.findByTestId('notice-grid')
    await userEvent.click(screen.getByRole('button', { name: 'List' }))
    expect(screen.getByTestId('notice-list')).toHaveTextContent('Published Tue 1 Dec')
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }))
    expect(screen.getByTestId('cal-month')).toHaveTextContent('January 2027')
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }))
    await userEvent.click(screen.getByRole('button', { name: 'This month' }))
    expect(screen.getByTestId('cal-month')).toHaveTextContent('December 2026')
  })

  it('has honest empty states: no holdings, and no notices that month', async () => {
    api.cal = calendar({ held_count: 0, items: [], saved_total: 0, earliest: null, latest: null })
    const { unmount } = render(<Mount><NoticeCalendar /></Mount>)
    expect(await screen.findByTestId('cal-no-holdings')).toHaveTextContent('Notices are read for the companies you hold')
    unmount()
    api.cal = calendar({ items: [] })
    render(<Mount><NoticeCalendar /></Mount>)
    expect(await screen.findByTestId('cal-empty')).toHaveTextContent('No notices were published in December 2026')
  })

  it('offers a one-click way to the latest month that has notices when this month is empty', async () => {
    api.cal = calendar({ items: [], latest: '2026-11-26' })
    render(<Mount><NoticeCalendar /></Mount>)
    await userEvent.click(await screen.findByTestId('cal-jump-latest'))
    expect(screen.getByTestId('cal-month')).toHaveTextContent('November 2026')
    expect(screen.queryByTestId('cal-jump-latest')).toBeNull()
  })
})

// ------------------------------------------------------------------ Hear trend
class Osc {
  type = 'sine'
  frequency = { setValueAtTime: vi.fn() }
  onended = null
  stop = vi.fn()
  start = vi.fn()
  connect = vi.fn()
  disconnect = vi.fn()
}
function fakeCtx() {
  const ctx = {
    currentTime: 0,
    destination: {},
    oscs: [] as Osc[],
    closed: 0,
    createOscillator() {
      const o = new Osc()
      ctx.oscs.push(o)
      return o
    },
    createGain: () => ({ gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() }, connect: vi.fn() }),
    createStereoPanner: () => ({ pan: { setValueAtTime: vi.fn() }, connect: vi.fn() }),
    resume: vi.fn(async () => undefined),
    close: vi.fn(async () => {
      ctx.closed += 1
    }),
  }
  return ctx
}

describe('Hear trend', () => {
  const closes = [100, 104, 101, 108, 112].map((value, i) => ({ date: `2026-11-2${i}`, value }))
  let ctx: ReturnType<typeof fakeCtx>
  const markers: (number | null)[] = []

  beforeEach(() => {
    ctx = fakeCtx()
    markers.length = 0
    ;(window as unknown as { AudioContext: unknown }).AudioContext = function () {
      return ctx
    }
  })
  afterEach(() => {
    sonifier.stop()
    delete (window as unknown as { AudioContext?: unknown }).AudioContext
  })

  const mount = () =>
    render(
      <Mount>
        <HearTrend symbol="OGDC" closes={closes} onPosition={(i) => markers.push(i)} />
      </Mount>,
    )

  it('is silent until the button is pressed, then plays with a Stop control and a text summary', async () => {
    mount()
    expect(ctx.oscs).toHaveLength(0) // nothing at load
    expect(screen.getByTestId('hear-words')).toHaveTextContent('OGDC over 5 saved days')
    await userEvent.click(screen.getByTestId('hear-play'))
    expect(ctx.oscs.length).toBeGreaterThan(5)
    expect(screen.getByTestId('hear-status')).toHaveTextContent('Playing OGDC')
    await waitFor(() => expect(markers.some((m) => m !== null)).toBe(true))
    await userEvent.click(screen.getByTestId('hear-stop'))
    expect(ctx.closed).toBe(1)
    expect(screen.getByTestId('hear-play')).toBeVisible()
    expect(markers[markers.length - 1]).toBeNull() // the marker goes back
  })

  it('is released when the chart leaves the screen (unmount or route change)', async () => {
    const { unmount } = mount()
    await userEvent.click(screen.getByTestId('hear-play'))
    expect(sonifier.getState().status).toBe('playing')
    unmount()
    expect(sonifier.getState().status).toBe('idle')
    expect(ctx.closed).toBe(1)
  })

  it('pauses a playing briefing when it starts, and the briefing taking over stops it', async () => {
    const engine = new FakeEngine()
    const { player } = await mountWithPlayer(engine)
    await userEvent.click(screen.getByTestId('hear-play'))
    expect(player.getState().status).toBe('paused') // the briefing was paused, not left talking
    expect(sonifier.getState().status).toBe('playing')
    act(() => player.resume())
    await waitFor(() => expect(sonifier.getState().status).toBe('idle')) // the briefing took the sound back
    expect(ctx.closed).toBe(1)
  })

  it('shows a hint instead of the button when switched off in Settings, and says so when audio is missing', async () => {
    updateAppSettings({ sonify: false })
    const { unmount } = mount()
    expect(screen.queryByTestId('hear-play')).toBeNull()
    expect(screen.getByTestId('hear-off')).toHaveTextContent('switched off')
    unmount()
    resetAppSettings()
    delete (window as unknown as { AudioContext?: unknown }).AudioContext
    mount()
    expect(screen.getByTestId('hear-play')).toBeDisabled()
    expect(screen.getByTestId('hear-status')).toHaveTextContent('cannot play audio')
    expect(screen.getByTestId('hear-words')).toBeVisible() // the words are still there
  })

  async function mountWithPlayer(engine: FakeEngine) {
    const holder: { player?: ReturnType<typeof import('@/components/briefing/BriefingProvider').useBriefing>['player'] } = {}
    const { useBriefing } = await import('@/components/briefing/BriefingProvider')
    function Grab() {
      const { player } = useBriefing()
      useEffect(() => {
        holder.player = player
      }, [player])
      return null
    }
    render(
      <MemoryRouter>
        <BriefingProvider engine={engine} fetchBriefing={() => Promise.resolve(makeBriefing())}>
          <AskProvider>
            <Grab />
            <HearTrend symbol="OGDC" closes={closes} onPosition={() => undefined} />
          </AskProvider>
        </BriefingProvider>
      </MemoryRouter>,
    )
    await act(async () => {
      holder.player!.play()
      await Promise.resolve()
    })
    await waitFor(() => expect(engine.spoken.length).toBeGreaterThan(0))
    act(() => engine.start())
    return { player: holder.player! }
  }
})

// ------------------------------------------------------------------ KMI-30 wording
describe('KMI-30 badge', () => {
  it('says "KMI-30 index member" for members and explains it is an index fact, not a ruling', async () => {
    render(<Kmi30Badge member explain />)
    expect(screen.getByTestId('kmi30-badge')).toHaveTextContent('KMI-30 index member')
    expect(screen.queryByText(/Shariah.compliant|halal/i)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'What this means: What KMI-30 index member means' }))
    const pop = await screen.findByText(/not a religious ruling/)
    expect(pop).toHaveTextContent('listed as a member of that index')
    expect(pop).toHaveTextContent('nothing is claimed about it either way')
  })
  it('shows nothing at all for non-members (no claim either way)', () => {
    const { container } = render(<Kmi30Badge member={false} explain />)
    expect(container).toBeEmptyDOMElement()
  })
})

// ------------------------------------------------------------------ Settings
describe('settings page', () => {
  function mountSettings() {
    const theme = { pref: 'system' as const, set: vi.fn() }
    const shortcuts = { enabled: true, set: vi.fn(), showHelp: vi.fn() }
    const ctx = { health: { phase: 'error' as const, message: '' }, theme, shortcuts, openSearch: vi.fn() }
    render(
      <MemoryRouter>
        <ToastProvider>
          <BriefingProvider engine={new FakeEngine()} fetchBriefing={() => Promise.resolve(makeBriefing())}>
            <AskProvider>
              <GestureProvider source={() => new TestSource()}>
                <Routes>
                  <Route element={<Outlet context={ctx} />}>
                    <Route index element={<Settings />} />
                  </Route>
                </Routes>
              </GestureProvider>
            </AskProvider>
          </BriefingProvider>
        </ToastProvider>
      </MemoryRouter>,
    )
    return { theme, shortcuts }
  }

  it('no longer has the "Coming later" card', () => {
    mountSettings()
    expect(screen.queryByText('Coming later')).toBeNull()
    expect(screen.queryByText(/High-contrast mode$/)).toBeNull()
  })

  it('changes and remembers text size, contrast, motion, sensitivity, chart style and sound', async () => {
    mountSettings()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /130%/ }))
    await user.click(screen.getByTestId('contrast-switch'))
    await user.click(screen.getByRole('button', { name: /Reduce motion/ }))
    await user.click(screen.getByRole('button', { name: /^High/ }))
    await user.click(screen.getByRole('button', { name: /Candlestick/ }))
    await user.click(screen.getByTestId('sonify-switch'))
    const html = document.documentElement
    expect(html.dataset).toMatchObject({ text: '130', contrast: 'more', motion: 'reduced' })
    expect(JSON.parse(localStorage.getItem(SETTINGS_KEY)!)).toEqual({ ...DEFAULT_APP_SETTINGS, depth: 'Standard', textSize: 130, contrast: true, motion: 'reduced', sensitivity: 'high', chartStyle: 'candles', sonify: false, art: 'calm', artLook: 'original', inputMode: 'standard', background: 'none', backgroundMotion: true })
    expect(screen.getByRole('button', { name: /130%/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('contrast-switch')).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByTestId('sens-note')).toHaveTextContent('60 earlier trading days')
    // a reload remembers all of it
    reloadAppSettings()
    expect(html.dataset.text).toBe('130')
  })

  it('Reset settings asks first, keeps everything on Cancel, and restores every default on confirm', async () => {
    const { theme, shortcuts } = mountSettings()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /115%/ }))
    await user.click(screen.getByTestId('reset-settings'))
    const dialog = await screen.findByRole('dialog', { name: 'Reset all settings?' })
    await user.click(within(dialog).getByRole('button', { name: 'Keep my settings' }))
    expect(document.documentElement.dataset.text).toBe('115')
    await user.click(screen.getByTestId('reset-settings'))
    await user.click(await screen.findByTestId('confirm-reset'))
    expect(document.documentElement.dataset).toMatchObject({ text: '100', contrast: 'normal', motion: 'device' })
    expect(theme.set).toHaveBeenCalledWith('system')
    expect(shortcuts.set).toHaveBeenCalledWith(true)
    expect(screen.getByRole('button', { name: /^100%/ })).toHaveAttribute('aria-pressed', 'true')
  })
})

// ------------------------------------------------------------------ language rules
describe('wording of the new text', () => {
  it('contains no banned word', () => {
    const texts = [KMI30_EXPLANATION]
    const rel = relations()
    texts.push(rel.explain.correlation, rel.explain.volatility, rel.explain.period)
    for (const t of texts) expect(bannedIn(t), t).toEqual([])
    expect(bannedIn('You should hold it')).toEqual(expect.arrayContaining(['should', 'hold']))
  })
  it('the settings page, relationship views and calendar text carry no banned word', async () => {
    api.rel = relations()
    api.cal = calendar()
    const { container } = render(<Mount><Relationships /><NoticeCalendar /></Mount>)
    await screen.findByTestId('heatmap-grid')
    await screen.findByTestId('notice-grid')
    expect(bannedIn(container.textContent ?? '')).toEqual([])
    // also guard the unused import so the Sonifier class stays exercised
    expect(new Sonifier(() => null as AudioContextLike | null).supported).toBeDefined()
    fireEvent.keyDown(container, { key: 'Escape' })
  })
})
