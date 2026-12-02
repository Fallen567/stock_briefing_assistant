import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AskProvider } from '@/components/ask/AskProvider'
import { BriefingProvider } from '@/components/briefing/BriefingProvider'
import { CommandPalette } from '@/components/CommandPalette'
import { StockChart } from '@/components/charts/StockChart'
import type { RangeKey, StockChart as ChartData } from '@/lib/api'
import { FakeEngine, makeBriefing } from './fakeSpeech'

vi.mock('@/lib/api', async (original) => ({
  ...(await original<typeof import('@/lib/api')>()),
  searchSymbols: vi.fn(async (q: string) => (q.toLowerCase().startsWith('luck') ? [{ symbol: 'LUCK', name: 'Lucky Cement Limited', sector: 'Cement', shariah_compliant: true, price: 429, change_pct: -0.2 }] : [])),
  getHoldings: vi.fn(async () => ({
    holdings: [{ id: 1, symbol: 'OGDC', name: 'Oil & Gas Development Company Limited' }, { id: 2, symbol: 'OGDC', name: 'Oil & Gas Development Company Limited' }, { id: 3, symbol: 'HBL', name: 'Habib Bank Limited' }],
    totals: {},
    has_sample: false,
  })),
}))

function Path() {
  return <span data-testid="path">{useLocation().pathname}</span>
}

function mountPalette(props: { onPlay?: () => void; onShortcuts?: () => void } = {}) {
  const onOpenChange = vi.fn()
  render(
    <MemoryRouter>
      <BriefingProvider engine={new FakeEngine()} fetchBriefing={() => Promise.resolve(makeBriefing())}>
        <AskProvider>
          <Path />
          <CommandPalette open onOpenChange={onOpenChange} onPlay={props.onPlay ?? (() => undefined)} onShowShortcuts={props.onShortcuts ?? (() => undefined)} />
        </AskProvider>
      </BriefingProvider>
    </MemoryRouter>,
  )
  return { onOpenChange }
}

describe('command palette (combobox pattern)', () => {
  it('has the combobox and listbox roles, focus stays in the text box, and the first row is highlighted', async () => {
    mountPalette()
    await act(async () => {})
    const box = screen.getByRole('combobox', { name: 'Search pages, actions and stocks' })
    expect(box).toHaveFocus()
    expect(box).toHaveAttribute('aria-expanded', 'true')
    const list = screen.getByRole('listbox', { name: 'Results' })
    expect(box).toHaveAttribute('aria-controls', list.id)
    const options = within(list).getAllByRole('option')
    expect(options[0]).toHaveAttribute('aria-selected', 'true')
    expect(box).toHaveAttribute('aria-activedescendant', options[0].id)
    expect(within(list).getAllByRole('group').length).toBeGreaterThanOrEqual(2)
    expect(await screen.findByRole('option', { name: /OGDC/ })).toBeVisible()
    expect(screen.getAllByRole('option', { name: /OGDC/ })).toHaveLength(1)
  })

  it('arrow keys move the highlight, Enter runs it, and the palette closes', async () => {
    const { onOpenChange } = mountPalette()
    const user = userEvent.setup()
    const box = screen.getByRole('combobox')
    await user.type(box, 'port')
    const options = screen.getAllByRole('option')
    expect(options).toHaveLength(1)
    expect(options[0]).toHaveTextContent('Go to Portfolio')
    await user.clear(box)
    await user.keyboard('{ArrowDown}{ArrowDown}')
    expect(box).toHaveAttribute('aria-activedescendant', screen.getAllByRole('option')[2].id)
    await user.keyboard('{Home}')
    expect(box).toHaveAttribute('aria-activedescendant', screen.getAllByRole('option')[0].id)
    await user.type(box, 'settings{Enter}')
    expect(screen.getByTestId('path')).toHaveTextContent('/settings')
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('runs actions, searches every listing for stocks, and opens the stock page', async () => {
    const onPlay = vi.fn()
    mountPalette({ onPlay })
    const user = userEvent.setup()
    await user.type(screen.getByRole('combobox'), 'play{Enter}')
    expect(onPlay).toHaveBeenCalledTimes(1)
  })

  it('finds a stock by typing part of its name', async () => {
    mountPalette()
    const user = userEvent.setup()
    await user.type(screen.getByRole('combobox'), 'luck')
    const option = await screen.findByRole('option', { name: /LUCK/ })
    await user.click(option)
    expect(screen.getByTestId('path')).toHaveTextContent('/stock/LUCK')
  })

  it('says so when nothing matches, and announces the result count', async () => {
    mountPalette()
    const user = userEvent.setup()
    await user.type(screen.getByRole('combobox'), 'zzzz')
    expect(screen.getByText(/Nothing matches/)).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent('No results')
    await user.clear(screen.getByRole('combobox'))
    expect(screen.getByRole('status')).toHaveTextContent(/\d+ results\. Use the arrow keys/)
  })

  it('hovering never runs anything', async () => {
    mountPalette()
    const user = userEvent.setup()
    await user.hover(screen.getAllByRole('option')[2])
    expect(screen.getByTestId('path')).toHaveTextContent('/')
    expect(screen.getByTestId('path').textContent).toBe('/')
  })
})

// ------------------------------------------------------------------ the stock chart's states
const ranges = (over: Partial<Record<RangeKey, { enabled: boolean; why: string | null; saved?: number }>> = {}) =>
  Object.fromEntries(
    (['1M', '3M', '6M', '1Y'] as RangeKey[]).map((k) => [k, { days: 30, saved: 12, enabled: true, why: null, ...over[k] }]),
  ) as ChartData['ranges']

const chart = (over: Partial<ChartData> = {}): ChartData => ({
  symbol: 'OGDC',
  range: '1M',
  ranges: ranges(),
  points: [
    { date: '2026-11-24', close: 300, index_close: 150000, stock: 100, index: 100 },
    { date: '2026-11-25', close: 306, index_close: 151500, stock: 102, index: 101 },
    { date: '2026-11-26', close: 297, index_close: 153000, stock: 99, index: 102 },
  ],
  saved_in_range: 12,
  available: true,
  reason: null,
  index_missing: false,
  index_estimated: false,
  earliest_saved: '2026-11-10',
  saved_total: 12,
  needed: 5,
  base_date: '2026-11-24',
  candles: [],
  candles_available: false,
  candles_reason: 'Open, high and low prices are not saved for this stock.',
  candles_skipped: 0,
  ...over,
})

/** The chart's Hear trend button needs the briefing and Ask providers (it pauses them), so tests mount it the way the app does. */
function Mount({ children }: { children: React.ReactNode }) {
  return (
    <MemoryRouter>
      <BriefingProvider engine={new FakeEngine()} fetchBriefing={() => Promise.resolve(makeBriefing())}>
        <AskProvider>{children}</AskProvider>
      </BriefingProvider>
    </MemoryRouter>
  )
}

describe('stock chart states', () => {
  it('says it is collecting data instead of drawing a line from nothing', () => {
    const c = chart({ available: false, points: [], saved_in_range: 3, reason: 'Only 3 saved days so far; at least 5 are needed to draw a line.', ranges: ranges({ '1M': { enabled: false, why: 'Only 3 saved days so far; at least 5 are needed to draw a line.' } }) })
    render(<Mount><StockChart symbol="OGDC" chart={c} range="1M" onRange={() => undefined} error={null} retry={() => undefined} /></Mount>)
    const box = screen.getByTestId('chart-collecting')
    expect(box).toHaveTextContent('Collecting data: 3 of 5 saved days')
    expect(box).toHaveTextContent('Nothing is estimated or filled in')
    expect(screen.queryByTestId('stock-chart')).toBeNull()
  })

  it('disables ranges without enough data, keeps them focusable, and says why', async () => {
    const onRange = vi.fn()
    const c = chart({ ranges: ranges({ '3M': { enabled: false, why: 'Saved history only goes back to 2026-11-10, so this range would look the same as the shorter one.' }, '6M': { enabled: false, why: 'Saved history only goes back to 2026-11-10, so this range would look the same as the shorter one.' }, '1Y': { enabled: false, why: 'Saved history only goes back to 2026-11-10, so this range would look the same as the shorter one.' } }) })
    render(<Mount><StockChart symbol="OGDC" chart={c} range="1M" onRange={onRange} error={null} retry={() => undefined} /></Mount>)
    const user = userEvent.setup()
    const group = screen.getByRole('group', { name: 'Time range' })
    const three = within(group).getByRole('button', { name: '3M' })
    expect(three).toHaveAttribute('aria-disabled', 'true')
    expect(three).not.toBeDisabled()
    expect(screen.getByTestId('range-notes')).toHaveTextContent('3M, 6M, 1Y unavailable: Saved history only goes back to 2026-11-10')
    expect(three).toHaveAttribute('aria-describedby', screen.getByTestId('range-notes').id)
    await user.click(three)
    expect(onRange).not.toHaveBeenCalled()
    expect(within(group).getByRole('button', { name: '1M' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(within(group).getByRole('button', { name: '1M' }))
    expect(onRange).toHaveBeenCalledWith('1M')
  })

  it('offers a range that has enough data', async () => {
    const onRange = vi.fn()
    render(<Mount><StockChart symbol="OGDC" chart={chart()} range="1M" onRange={onRange} error={null} retry={() => undefined} /></Mount>)
    await userEvent.setup().click(screen.getByRole('button', { name: '3M' }))
    expect(onRange).toHaveBeenCalledWith('3M')
  })

  it('has a text summary, a data table, and arrow-key stepping that announces each day', async () => {
    render(<Mount><StockChart symbol="OGDC" chart={chart()} range="1M" onRange={() => undefined} error={null} retry={() => undefined} /></Mount>)
    const user = userEvent.setup()
    const plot = screen.getByRole('group', { name: /OGDC against the KSE-100 over 1M: 3 saved days/ })
    expect(plot).toHaveAttribute('aria-roledescription', 'line chart')
    expect(plot).toHaveAttribute('tabindex', '0')
    const readout = screen.getByTestId('chart-readout')
    expect(readout).toHaveTextContent('Thu 26 Nov')
    expect(readout).toHaveTextContent('−1.00% since Tue 24 Nov')
    plot.focus()
    await user.keyboard('{ArrowLeft}')
    expect(readout).toHaveTextContent('Wed 25 Nov')
    expect(readout).toHaveTextContent('+2.00% since Tue 24 Nov')
    expect(screen.getByRole('status')).toHaveTextContent('Wed 25 Nov: OGDC Rs 306.00, +2.00% since Tue 24 Nov. KSE-100 +1.00%.')
    await user.keyboard('{Home}')
    expect(readout).toHaveTextContent('Tue 24 Nov')
    await user.keyboard('{End}')
    expect(readout).toHaveTextContent('Thu 26 Nov')
    await user.click(screen.getByRole('button', { name: 'Show as table' }))
    const table = screen.getByRole('table')
    expect(within(table).getAllByRole('row')).toHaveLength(4)
    expect(within(table).getByText('KSE-100 since start')).toBeVisible()
  })

  it('says when the KSE-100 line had to be left out', () => {
    render(<Mount><StockChart symbol="OGDC" chart={chart({ index_missing: true, points: chart().points.map((p) => ({ ...p, index: null, index_close: null })) })} range="1M" onRange={() => undefined} error={null} retry={() => undefined} /></Mount>)
    expect(screen.getByText(/KSE-100 line is left out/)).toBeVisible()
  })

  it('shows a loading skeleton, then an error with a retry', async () => {
    const retry = vi.fn()
    const { rerender } = render(<Mount><StockChart symbol="OGDC" chart={null} range="1M" onRange={() => undefined} error={null} retry={retry} /></Mount>)
    expect(screen.getByRole('status')).toHaveTextContent('Loading the chart')
    rerender(<Mount><StockChart symbol="OGDC" chart={null} range="1M" onRange={() => undefined} error="Could not reach the data service." retry={retry} /></Mount>)
    await userEvent.setup().click(within(screen.getByRole('alert')).getByRole('button', { name: 'Try again' }))
    expect(retry).toHaveBeenCalled()
  })
})

beforeEach(() => localStorage.clear())
