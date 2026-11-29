import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Delta } from '@/components/Delta'
import { LotDialog } from '@/components/holdings/LotDialog'
import { ToastProvider } from '@/components/Toast'

describe('Delta', () => {
  it('never relies on colour: sign, arrow and spoken words', () => {
    const { container } = render(<Delta value={-1.8} />)
    expect(screen.getByText('−1.80%')).toBeInTheDocument()
    expect(screen.getByText('down 1.80 percent')).toHaveClass('sr-only')
    expect(container.querySelector('svg')).toHaveClass('lucide-arrow-down')
  })
})

/** A stand-in for our own backend (test fixture only; the app itself uses real data). */
function fakeBackend() {
  const calls: { url: string; method: string; body: unknown }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body as string) : null })
      const data = url.includes('/api/symbols')
        ? { results: [{ symbol: 'LUCK', name: 'Lucky Cement Limited', sector: 'Cement', shariah_compliant: true, price: 400, change_pct: 1 }] }
        : { id: 1 }
      return new Response(JSON.stringify(data), { status: 200 })
    }),
  )
  return calls
}

const open = () =>
  render(
    <ToastProvider>
      <LotDialog open onOpenChange={() => {}} lot={null} isFirst />
    </ToastProvider>,
  )

describe('Add holding form', () => {
  it('will not submit an empty form, and says how to fix each field', async () => {
    const calls = fakeBackend()
    const user = userEvent.setup()
    open()
    await user.click(screen.getByRole('button', { name: 'Add holding' }))
    expect(screen.getByText('Pick a company from the search list.')).toBeInTheDocument()
    expect(screen.getByText('Enter a whole number of shares, more than 0.')).toBeInTheDocument()
    expect(screen.getByLabelText('Company')).toHaveFocus()
    expect(calls).toHaveLength(0)
  })

  it('finds a company by name with the keyboard and saves the purchase', async () => {
    const calls = fakeBackend()
    const user = userEvent.setup()
    open()
    await user.type(screen.getByRole('combobox', { name: 'Company' }), 'lucky')
    await screen.findByRole('option', { name: /LUCK/ })
    await user.keyboard('{Enter}')
    expect(screen.getByRole('combobox')).toHaveValue('LUCK · Lucky Cement Limited')
    await user.type(screen.getByLabelText('Number of shares'), '25')
    await user.type(screen.getByLabelText('Buy date'), '2025-06-01')
    await user.type(screen.getByLabelText('Buy price per share (Rs)'), '350')
    await user.click(screen.getByRole('button', { name: 'Add holding' }))
    await waitFor(() => expect(screen.getByText(/Your first holding is in: 25 LUCK shares/)).toBeInTheDocument())
    expect(calls.at(-1)).toMatchObject({ method: 'POST', body: { symbol: 'LUCK', shares: 25, buy_price: 350, buy_date: '2025-06-01' } })
  })
})
