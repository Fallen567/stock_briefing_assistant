import { API, expect, test } from './helpers.ts'

const sample = (request: import('@playwright/test').APIRequestContext) => request.post(`${API}/api/sample-portfolio`)
const holdBafl = (request: import('@playwright/test').APIRequestContext) =>
  request.post(`${API}/api/holdings`, { data: { symbol: 'BAFL', shares: 500, buy_price: 50, buy_date: '2025-06-02' } })

test.describe('Home', () => {
  test('shows value, latest day, the market gap, the trend and a market sentence', async ({ page, request }) => {
    await sample(request)
    await page.goto('/')
    const card = page.getByRole('region', { name: 'Your portfolio' })
    await expect(card.getByText('Includes sample holdings')).toBeVisible()
    await expect(card.getByText('Portfolio value', { exact: true })).toBeVisible()
    await expect(card.getByText(/^Rs 2\d\d,\d{3}\.\d\d$/)).toBeVisible() // counted up to the real figure
    await expect(card.getByText(/^Latest day/)).toBeVisible()
    await expect(card.getByText('vs KSE-100')).toBeVisible()
    await expect(card.getByTestId('market-line')).toContainText('The KSE-100')
    await expect(card.getByRole('img', { name: /Portfolio value: \d+ saved days, from Rs/ })).toBeVisible()
    await expect(card.getByTestId('since-last-visit')).toBeHidden() // first visit: nothing to compare with
  })

  test('says what changed since an earlier day, using the number the backend works out', async ({ page, request }) => {
    await sample(request)
    const { totals } = (await (await request.get(`${API}/api/holdings`)).json()) as { totals: { value: number; cost: number } }
    await page.addInitScript(
      ({ value, cost, positionKey }) => localStorage.setItem('lastVisit', JSON.stringify({ today: { date: '2026-01-02', value: value - 1000, cost, positionKey } })),
      { ...totals, positionKey: (await (await request.get(`${API}/api/overview`)).json()).position_key as string },
    )
    await page.goto('/')
    const since = page.getByTestId('since-last-visit')
    await expect(since).toContainText('Since Fri 2 Jan:')
    await expect(since).toContainText('+Rs 1,000.00')
  })

  test('rejects a different portfolio even at the same total cost', async ({ page, request }) => {
    await sample(request)
    const { kpis } = await (await request.get(`${API}/api/overview`)).json()
    await page.addInitScript(({ value, cost }) => localStorage.setItem('lastVisit',
      JSON.stringify({ today: { date: '2026-01-02', value, cost, positionKey: 'different' } })), kpis)
    await page.goto('/')
    await expect(page.getByTestId('since-last-visit')).toContainText('your holdings changed')
  })

  test('does not compare when the holdings changed in between', async ({ page, request }) => {
    await sample(request)
    await page.addInitScript(() => localStorage.setItem('lastVisit', JSON.stringify({ today: { date: '2026-01-02', value: 5000, cost: 1 } })))
    await page.goto('/')
    await expect(page.getByTestId('since-last-visit')).toContainText('your holdings changed')
  })

  test('says "nothing unusual" and lists the checks that are waiting for saved prices', async ({ page, request }) => {
    await sample(request)
    await page.goto('/')
    const card = page.getByRole('region', { name: 'Needs attention' })
    await expect(card.getByText(/^Nothing unusual (today|on \d{1,2} [A-Z][a-z]{2})\.$/)).toBeVisible()
    await expect(card.getByText(/A quiet list does not rule those out/)).toBeVisible()
    const trigger = card.getByRole('button', { name: 'Which checks are waiting' })
    await trigger.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByText('Unusual move for a stock')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByText('Unusual move for a stock')).toBeHidden()
    await expect(trigger).toBeFocused()
    await expect(card.getByRole('link', { name: /See why each stock moved/ })).toHaveAttribute('href', '/portfolio')
  })

  test('an attention card expands in place to show the move split and how we know', async ({ page, request }) => {
    await holdBafl(request)
    await page.goto('/')
    const card = page.getByTestId('attention-card')
    await expect(card).toHaveCount(1)
    await expect(card).toContainText('BAFL')
    await expect(card).toContainText('daily upper price limit')
    const header = card.getByRole('button').first()
    await header.click()
    await expect(header).toHaveAttribute('aria-expanded', 'true')
    const bar = card.getByTestId('attribution')
    await expect(bar).toBeVisible()
    await expect(bar).toContainText('Market')
    await expect(bar).toContainText('Company')
    await expect(bar).toContainText('+') // parts carry a sign
    await card.getByRole('button', { name: 'How we know' }).click()
    await expect(page.getByText(/one-for-one/)).toBeVisible()
    await page.keyboard.press('Escape')
    await header.click()
    await expect(header).toHaveAttribute('aria-expanded', 'false')
  })

  test('lists recent notices with a safe link to the PSX document', async ({ page, request }) => {
    await sample(request)
    await page.goto('/')
    const notices = page.getByRole('region', { name: 'Recent notices' })
    await expect(notices.getByText('HBL published a board meeting notice')).toBeVisible()
    const link = notices.getByRole('link', { name: /Open notice/ })
    await expect(link).toHaveAttribute('target', '_blank')
    await expect(link).toHaveAttribute('rel', /noopener/)
    await expect(notices.getByText(/not the date of the event/)).toBeVisible()
  })

  test('has exactly four blocks: the dock and three cards', async ({ page, request }) => {
    await sample(request)
    await page.goto('/')
    await expect(page.getByRole('main').getByRole('region')).toHaveCount(3)
    await expect(page.getByRole('button', { name: 'Play briefing' })).toBeVisible()
  })
})

test.describe('Portfolio', () => {
  test.beforeEach(async ({ request }) => {
    await sample(request)
  })

  test('draws the treemap, the legend, the sector bars and a table of stocks', async ({ page }) => {
    await page.goto('/portfolio')
    await expect(page.locator('[data-tile]')).toHaveCount(8)
    await expect(page.getByTestId('treemap-legend')).toContainText('−3% or lower')
    await expect(page.getByRole('group', { name: /8 stocks in \d+ sectors; largest [A-Z]+ \d+% of the portfolio; \d+ up, \d+ down\./ })).toBeVisible()
    await expect(page.getByRole('list', { name: 'Share of your portfolio by sector' })).toBeVisible()
    await expect(page.getByRole('img', { name: /closing price: \d+ saved days/ }).first()).toBeVisible()
  })

  test('the treemap works from the keyboard: arrows move, the stock is announced, Enter opens it', async ({ page }) => {
    await page.goto('/portfolio')
    const tiles = page.locator('[data-tile]')
    await expect(tiles).toHaveCount(8)
    await page.waitForTimeout(700) // let the tiles finish arriving
    const first = tiles.first()
    await first.focus()
    const startSymbol = await first.getAttribute('data-symbol')
    await expect(page.getByRole('status').filter({ hasText: /of your portfolio/ })).toContainText(startSymbol!)

    const focused = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.symbol ?? '')
    const seen = new Set([startSymbol])
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown']) {
      await page.keyboard.press(key)
      seen.add(await focused())
    }
    expect(seen.size).toBeGreaterThan(2) // arrows really travel between tiles
    // only one tile is a tab stop at a time
    await expect(page.locator('[data-tile][tabindex="0"]')).toHaveCount(1)
    const target = await focused()
    await expect(page.getByRole('status').filter({ hasText: /of your portfolio/ })).toContainText(target)
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(new RegExp(`/stock/${target}$`))
  })

  test('hovering a tile dims the others and shows its numbers', async ({ page }) => {
    await page.goto('/portfolio')
    await page.waitForTimeout(700)
    const tiles = page.locator('[data-tile]')
    await tiles.first().hover()
    await expect(page.getByRole('tooltip')).toContainText('Value')
    const opacities = () => tiles.evaluateAll((els) => els.map((e) => Number(getComputedStyle(e).opacity)))
    await expect.poll(async () => (await opacities()).filter((o) => o === 1).length).toBe(1) // the hovered one
    await expect.poll(async () => (await opacities()).filter((o) => o < 0.5).length).toBe(7) // the rest, after the 150 ms fade
  })

  test('"Show as table" swaps the chart for the same numbers and back', async ({ page }) => {
    await page.goto('/portfolio')
    const card = page.getByRole('region', { name: 'Where your money is' })
    await card.getByRole('button', { name: 'Show as table' }).click()
    await expect(card.getByTestId('treemap-table').getByRole('row')).toHaveCount(9) // header + 8
    await expect(page.locator('[data-tile]')).toHaveCount(0)
    await card.getByRole('button', { name: 'Show as chart' }).click()
    await expect(page.locator('[data-tile]')).toHaveCount(8)
    const sectors = page.getByRole('region', { name: 'Your sectors' })
    await sectors.getByRole('button', { name: 'Show as table' }).click()
    await expect(sectors.getByRole('table')).toBeVisible()
  })

  test('the stock table sorts and says which way', async ({ page }) => {
    await page.goto('/portfolio')
    const table = page.getByTestId('stock-table')
    const header = (name: string) => table.getByRole('columnheader', { name: new RegExp(name, 'i') })
    await expect(header('Value')).toHaveAttribute('aria-sort', 'descending')
    const symbols = () => table.locator('tbody th a').evaluateAll((els) => els.map((e) => e.textContent?.split(' ')[0] ?? ''))
    const byValue = await symbols()
    await header('Today').getByRole('button').click()
    await expect(header('Today')).toHaveAttribute('aria-sort', 'descending')
    await expect(header('Value')).toHaveAttribute('aria-sort', 'none')
    const byToday = await symbols()
    expect(byToday).not.toEqual(byValue)
    await header('Today').getByRole('button').click()
    await expect(header('Today')).toHaveAttribute('aria-sort', 'ascending')
    expect((await symbols())[0]).toBe(byToday[byToday.length - 1])
  })

  test('each stock row explains its move with a labelled bar and a sentence', async ({ page }) => {
    await page.goto('/portfolio')
    const row = page.getByTestId('stock-table').locator('tbody tr').first()
    await expect(row.getByTestId('attribution')).toContainText('Market')
    await row.getByRole('button', { name: 'Explain in words' }).click()
    await expect(page.getByRole('dialog')).toContainText('moved')
    await expect(page.getByRole('dialog')).toContainText('one-for-one')
    await page.keyboard.press('Escape')
    await expect(row.getByRole('img', { name: /closing price: \d+ saved days/ })).toBeVisible()
  })

  test('trend lines are drawn on a phone too', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/portfolio')
    await expect(page.getByRole('img', { name: /closing price: \d+ saved days/ })).toHaveCount(8)
  })

  test('the header shows how old the data is, and the insights have an explanation', async ({ page }) => {
    await page.goto('/portfolio')
    await expect(page.getByText(/Closing prices, |Data as of /).first()).toBeVisible()
    const facts = page.getByRole('region', { name: 'What stands out' })
    await expect(facts).toContainText('Your portfolio is')
    await facts.getByRole('button', { name: 'How we know' }).first().click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
  })
})

test('with reduced motion, figures and tiles are simply there', async ({ page, request }) => {
  await sample(request)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Your portfolio' }).getByText(/^Rs 2\d\d,\d{3}\.\d\d$/)).toBeVisible()
  await page.goto('/portfolio')
  await expect(page.locator('[data-tile]')).toHaveCount(8)
  const states = await page.locator('[data-tile]').evaluateAll((els) =>
    els.map((e) => {
      const parent = e.parentElement as unknown as SVGGElement
      const s = getComputedStyle(parent)
      return `${s.opacity}|${s.transform}`
    }),
  )
  expect(new Set(states)).toEqual(new Set(['1|none']))
})
