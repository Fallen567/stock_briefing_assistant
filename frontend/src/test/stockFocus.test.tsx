/** Stock focus: opt-in memory of the last ten stock-page visits; a stock opened 3+ times is listed on Home. */
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, useEffect, useState } from 'react'
import { Link, MemoryRouter, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FrequentStocks } from '@/components/home/FrequentStocks'
import { getStock, type StockView } from '@/lib/api'
import { frequentStocks, readStockVisits, recordStockVisit, setStockFocus } from '@/lib/learning'

vi.mock('@/lib/api', async (original) => ({ ...(await original<typeof import('@/lib/api')>()), getStock: vi.fn() }))
const stock = vi.mocked(getStock)

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  stock.mockReset()
  stock.mockImplementation((sym: string) => Promise.resolve({ symbol: sym, quote: { change_pct: sym === 'OGDC' ? 1.25 : -0.5 } } as unknown as StockView))
})
afterEach(() => void setStockFocus(false))

describe('the visit history', () => {
  it('records nothing without its own opt-in, and turning it off forgets every symbol', () => {
    recordStockVisit('OGDC', 'k1')
    expect(readStockVisits()).toBeNull()
    setStockFocus(true)
    recordStockVisit('ogdc', 'k2')
    expect(readStockVisits()).toEqual(['OGDC'])
    setStockFocus(false)
    expect(readStockVisits()).toBeNull()
    expect(localStorage.getItem('personalization.stocks.v1')).toBeNull()
  })

  it('counts each navigation once: no duplicates, no direct loads, no junk symbols', () => {
    setStockFocus(true)
    recordStockVisit('OGDC', 'a')
    recordStockVisit('OGDC', 'a') // re-render or refresh: same navigation entry
    recordStockVisit('OGDC', 'default') // opened straight from the address bar
    recordStockVisit('<script>', 'b')
    expect(readStockVisits()).toEqual(['OGDC'])
  })

  it('keeps the last ten visits; a stock qualifies at three, most visits first, at most three', () => {
    setStockFocus(true)
    'HBL HBL OGDC OGDC OGDC LUCK LUCK LUCK MEBL MEBL MEBL HBL'.split(' ').forEach((s, i) => recordStockVisit(s, `n${i}`))
    expect(readStockVisits()).toHaveLength(10) // the first two HBL visits fell off
    expect(frequentStocks(readStockVisits()!)).toEqual([
      { symbol: 'MEBL', count: 3 }, { symbol: 'LUCK', count: 3 }, { symbol: 'OGDC', count: 3 },
    ])
    expect(frequentStocks(['OGDC', 'OGDC', 'HBL'])).toEqual([])
  })
})

/** Records exactly as StockDetail does: one effect keyed on the symbol and the navigation entry. */
function StockPage() {
  const { symbol = '' } = useParams()
  const navKey = useLocation().key
  const [, rerender] = useState(0)
  useEffect(() => recordStockVisit(symbol, navKey), [symbol, navKey])
  return (
    <>
      <Link to="/">Home</Link>
      <button onClick={() => rerender((n) => n + 1)}>rerender</button>
    </>
  )
}

describe('the Home demo: open OGDC from Home three times', () => {
  it('appears under "Frequently viewed stocks" with its move and a link, and re-renders do not count', async () => {
    setStockFocus(true)
    const user = userEvent.setup()
    render(
      <StrictMode>
        <MemoryRouter>
          <Routes>
            <Route path="/" element={<><Link to="/stock/OGDC">Explore OGDC</Link><FrequentStocks /></>} />
            <Route path="/stock/:symbol" element={<StockPage />} />
          </Routes>
        </MemoryRouter>
      </StrictMode>,
    )
    for (let i = 0; i < 2; i++) {
      await user.click(screen.getByRole('link', { name: 'Explore OGDC' }))
      await user.click(screen.getByRole('button', { name: 'rerender' }))
      await user.click(screen.getByRole('link', { name: 'Home' }))
    }
    expect(readStockVisits()).toEqual(['OGDC', 'OGDC'])
    expect(screen.queryByTestId('frequent-stocks')).toBeNull() // hidden until three visits

    await user.click(screen.getByRole('link', { name: 'Explore OGDC' }))
    await user.click(screen.getByRole('link', { name: 'Home' }))
    const section = await screen.findByTestId('frequent-stocks')
    expect(within(section).getByRole('heading', { name: 'Frequently viewed stocks' })).toBeVisible()
    expect(section).toHaveTextContent('Not a recommendation')
    const link = within(section).getByRole('link', { name: /OGDC/ })
    expect(link).toHaveAttribute('href', '/stock/OGDC')
    expect(link).toHaveTextContent('opened 3 times')
    await waitFor(() => expect(link).toHaveTextContent('+1.25%'))
    expect(link.querySelector('svg')).not.toBeNull() // the ▲ arrow, so the move is not shown by colour alone
  })
})
