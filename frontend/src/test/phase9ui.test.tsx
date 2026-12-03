import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SusForm } from '@/components/study/SusForm'
import { getHealth } from '@/lib/api'

describe('SusForm', () => {
  it('shows ten statements with five radios each and no answer pre-selected', () => {
    render(<SusForm onSubmit={() => undefined} />)
    expect(screen.getAllByRole('group')).toHaveLength(10)
    const radios = screen.getAllByRole('radio')
    expect(radios).toHaveLength(50)
    expect(radios.some((r) => (r as HTMLInputElement).checked)).toBe(false)
  })

  it('names every unanswered statement, focuses the first, and does not submit', async () => {
    const onSubmit = vi.fn()
    const user = userEvent.setup()
    render(<SusForm onSubmit={onSubmit} />)
    for (const n of [1, 2, 4, 5, 6, 8, 9, 10]) await user.click(within(screen.getByTestId(`sus-item-${n}`)).getAllByRole('radio')[2])
    await user.click(screen.getByTestId('sus-save'))
    expect(screen.getByRole('alert')).toHaveTextContent('Statements 3 and 7 have no answer yet.')
    expect(onSubmit).not.toHaveBeenCalled()
    expect(within(screen.getByTestId('sus-item-3')).getAllByRole('radio')[0]).toHaveFocus()
    // answering one removes it from the message
    await user.click(within(screen.getByTestId('sus-item-3')).getAllByRole('radio')[4])
    expect(screen.getByRole('alert')).toHaveTextContent('Statement 7 has no answer yet.')
  })

  it('submits the answers once all ten are chosen, in statement order', async () => {
    const onSubmit = vi.fn()
    const user = userEvent.setup()
    render(<SusForm onSubmit={onSubmit} />)
    const picks = [4, 2, 5, 1, 4, 2, 4, 2, 5, 1]
    for (const [i, v] of picks.entries()) await user.click(within(screen.getByTestId(`sus-item-${i + 1}`)).getAllByRole('radio')[v - 1])
    await user.click(screen.getByTestId('sus-save'))
    expect(onSubmit).toHaveBeenCalledWith(picks)
  })

  it('explains that the score is not a percentage', () => {
    render(<SusForm onSubmit={() => undefined} saved={{ score: 85 }} />)
    expect(screen.getByTestId('sus-score')).toHaveTextContent('85')
    expect(screen.getByTestId('sus-result')).toHaveTextContent(/not a percentage/i)
  })
})

describe('offline errors', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('says the device is offline, not that the service is stopped', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await expect(getHealth()).rejects.toThrow(/this device is offline/)
    await expect(getHealth()).rejects.not.toThrow(/Check that it is running/)
  })
  it('still says to check the service when the device is online', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    await expect(getHealth()).rejects.toThrow(/Check that it is running/)
  })
})
