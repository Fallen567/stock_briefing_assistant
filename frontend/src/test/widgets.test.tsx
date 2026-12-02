import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { AttributionBar } from '@/components/charts/AttributionBar'
import { InfoPopover } from '@/components/charts/InfoPopover'
import { Sparkline } from '@/components/charts/Sparkline'
import { formatRs } from '@/lib/format'

const days = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ date: `2026-11-${String(10 + i).padStart(2, '0')}`, value: 1000 + i * 10 }))

describe('Sparkline', () => {
  it('says so, instead of drawing a trend, when there are too few saved days', () => {
    render(<Sparkline points={days(3)} label="Portfolio value" format={formatRs} />)
    expect(screen.getByText('Trend appears after 5 trading days of saved prices (3 so far).')).toBeInTheDocument()
    expect(screen.queryByRole('img')).toBeNull()
  })

  it('uses short wording in table cells', () => {
    render(<Sparkline points={days(2)} label="OGDC" format={formatRs} compact />)
    expect(screen.getByText('Collecting (2 of 5)')).toBeInTheDocument()
  })

  it('draws a described line, and the same numbers are one button away', async () => {
    render(<Sparkline points={days(6)} label="Portfolio value" format={formatRs} width={240} />)
    expect(screen.getByRole('img')).toHaveAccessibleName(/Portfolio value: 6 saved days, from Rs 1,000.00 on Tue 10 Nov to Rs 1,050.00 on Sun 15 Nov/)
    await userEvent.click(screen.getByRole('button', { name: 'Show values' }))
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(screen.getAllByRole('row')).toHaveLength(7) // header + 6 days
  })
})

describe('AttributionBar', () => {
  it('names every part with its sign, so colour is never the only signal', () => {
    render(<AttributionBar parts={{ market: 0.35, sector: -0.1, company: -0.25 }} />)
    const items = screen.getAllByRole('listitem').map((li) => li.textContent)
    expect(items).toEqual(['Market+0.35%', 'Sector−0.10%', 'Company−0.25%'])
  })

  it('says when the sector part could not be estimated', () => {
    render(<AttributionBar parts={{ market: 1, sector: null, company: 2 }} />)
    expect(screen.getByText('not estimated')).toBeInTheDocument()
    expect(screen.queryByText('Sector', { exact: true })).toBeInTheDocument()
  })
})

describe('InfoPopover', () => {
  it('opens with Enter, closes with Escape, and gives focus back', async () => {
    const user = userEvent.setup()
    render(<InfoPopover>The explanation</InfoPopover>)
    const button = screen.getByRole('button', { name: 'How we know' })
    button.focus()
    await user.keyboard('{Enter}')
    expect(await screen.findByText('The explanation')).toBeVisible()
    await user.keyboard('{Escape}')
    expect(screen.queryByText('The explanation')).toBeNull()
    expect(button).toHaveFocus()
  })

  it('does not open just because the pointer is over it', async () => {
    const user = userEvent.setup()
    render(<InfoPopover>The explanation</InfoPopover>)
    await user.hover(screen.getByRole('button', { name: 'How we know' }))
    expect(screen.queryByText('The explanation')).toBeNull()
  })
})
