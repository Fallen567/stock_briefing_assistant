/**
 * Phase 8 drawn charts, on the LONG seed: 100 SYNTHETIC saved days for the sample stocks and the KSE-100, plus
 * synthetic open/high/low for OGDC's last 40 days (backend/tests/e2e_seed.py, TEST DATA ONLY). Runs against API 8011.
 */
import { expect, expectNoSidewaysScroll, test } from './helpers.ts'
import { audioLog, installFakeAudio } from './fakeAudio.ts'

const LONG = 'http://localhost:8011'
const sample = (request: import('@playwright/test').APIRequestContext) => request.post(`${LONG}/api/sample-portfolio`)
test.afterEach(async ({ request }) => {
  const { holdings } = (await (await request.get(`${LONG}/api/holdings`)).json()) as { holdings: { id: number }[] }
  for (const lot of holdings) await request.delete(`${LONG}/api/holdings/${lot.id}`)
})

test.describe('correlation heatmap', () => {
  test.beforeEach(async ({ request }) => {
    await sample(request)
  })

  test('draws every pair with the value printed in the cell, a legend, a summary and a table twin', async ({ page }) => {
    await page.goto('/portfolio?view=relationships')
    const grid = page.getByTestId('heatmap-grid')
    await expect(grid).toBeVisible()
    await expect(grid.getByTestId('heat-cell')).toHaveCount(64)
    const texts = await grid.getByTestId('heat-cell').allTextContents()
    const numbers = texts.filter((t) => /^[+−]?\d\.\d\d$|^—$/.test(t.trim()) || t.trim() === '0.00')
    expect(numbers.length).toBe(64) // every cell prints something: a signed value, or a dash for a stock with itself
    expect(texts.some((t) => t.startsWith('+'))).toBe(true)
    expect(texts.some((t) => t.startsWith('−'))).toBe(true) // one synthetic stock moves against the market
    await expect(grid.locator('[data-ready="false"]')).toHaveCount(0)
    await expect(page.getByTestId('heatmap-legend')).toContainText('moved in opposite directions')
    await expect(page.getByTestId('heat-summary')).toContainText('not the future')
    expect(await grid.getAttribute('aria-label')).toContain('average correlation')

    // Symmetric: the cell for A and B equals the cell for B and A.
    const labelOf = (a: string, b: string) => grid.locator(`[aria-label^="${a} and ${b}:"]`)
    expect(await labelOf('OGDC', 'HBL').textContent()).toBe(await labelOf('HBL', 'OGDC').textContent())

    await page.getByRole('button', { name: 'Show as table' }).first().click()
    const table = page.getByRole('table', { name: /Correlation between each pair/ })
    await expect(table.getByRole('row')).toHaveCount(1 + 28) // header + 8*7/2 pairs
    await expect(table.getByRole('row').nth(1)).toContainText(/[+−]\d\.\d\d/)
    await expectNoSidewaysScroll(page)
  })

  test('is a keyboard grid: one tab stop, arrow keys move between cells and each one is read out', async ({ page }) => {
    await page.goto('/portfolio?view=relationships')
    const cells = page.getByTestId('heatmap-grid').getByTestId('heat-cell')
    await expect(cells).toHaveCount(64)
    expect(await cells.evaluateAll((els) => els.filter((e) => (e as HTMLElement).tabIndex === 0).length)).toBe(1)
    const tabStop = cells.locator('xpath=self::*[@tabindex="0"]')
    await tabStop.focus()
    const first = await page.locator(':focus').getAttribute('aria-label')
    await page.keyboard.press('ArrowDown')
    const second = await page.locator(':focus').getAttribute('aria-label')
    expect(second).not.toBe(first)
    await expect(page.getByTestId('heat-readout')).toHaveText(second ?? '')
    await page.keyboard.press('End')
    await expect(page.locator(':focus')).toHaveAttribute('role', 'gridcell')
    await page.keyboard.press('Home')
    await page.keyboard.press('Tab') // leaves the grid: it is a single tab stop
    expect(await page.evaluate(() => document.activeElement?.getAttribute('role'))).not.toBe('gridcell')
  })

  test('says what correlation means in plain words', async ({ page }) => {
    await page.goto('/portfolio?view=relationships')
    await page.getByRole('button', { name: 'How we know' }).first().click()
    await expect(page.getByText(/\+1 means always together, 0 means no pattern, −1 means always opposite/)).toBeVisible()
  })
})

test.describe('risk and return scatter', () => {
  test.beforeEach(async ({ request }) => {
    await sample(request)
  })

  test('draws every stock and the KSE-100 with direct labels that do not overlap, and states its period', async ({ page }) => {
    await page.goto('/portfolio?view=relationships')
    const chart = page.getByTestId('scatter')
    await expect(chart).toBeVisible()
    await expect(chart.getByTestId('scatter-point')).toHaveCount(8)
    await expect(chart.getByTestId('scatter-benchmark')).toHaveCount(1)
    const symbols = await chart.getByTestId('scatter-point').evaluateAll((els) => els.map((e) => e.getAttribute('data-symbol')))
    expect(symbols.sort()).toEqual(['ENGROH', 'FFC', 'HBL', 'HUBC', 'LUCK', 'MEBL', 'OGDC', 'SYS'])
    // Labels are drawn and none overlaps another.
    const overlaps = await chart.evaluate((root) => {
      const boxes = [...root.querySelectorAll('g[data-testid^="scatter"] text')].map((t) => ({ s: t.textContent, b: (t as SVGTextElement).getBBox() }))
      const bad: string[] = []
      for (let i = 0; i < boxes.length; i++)
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i].b
          const b = boxes[j].b
          if (a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y) bad.push(`${boxes[i].s}/${boxes[j].s}`)
        }
      return { count: boxes.length, bad }
    })
    expect(overlaps.count).toBe(9)
    expect(overlaps.bad).toEqual([])
    await expect(page.getByTestId('scatter-summary')).toContainText(/Period: \d{1,2} [A-Z][a-z]{2} \d{4} to \d{1,2} [A-Z][a-z]{2} \d{4}/)
    await expect(page.getByTestId('scatter-summary')).toContainText('not annualised')
    await expect(page.getByText('Typical daily swing (volatility)')).toBeVisible()
    await expect(page.getByRole('main')).not.toContainText(/\b(good|bad|safe|risky|best|worst)\b/i)
    await expect(page.getByRole('main')).not.toContainText(/annuali[sz]ed (return|volatility)/i)
  })

  test('explains volatility in plain words, and steps through the points with the keyboard', async ({ page }) => {
    await page.goto('/portfolio?view=relationships')
    await page.getByRole('button', { name: 'How we know' }).nth(1).click()
    await expect(page.getByText(/the typical daily swing: how much the price usually moves up or down in one day/)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByText(/the typical daily swing: how much the price usually moves/)).toBeHidden() // focus returns to the button first
    const chart = page.getByTestId('scatter')
    await chart.focus()
    const readout = page.getByTestId('scatter-readout')
    await expect(readout).toContainText('typical daily swing')
    const a = await readout.textContent()
    await page.keyboard.press('ArrowRight')
    const b = await readout.textContent()
    expect(b).not.toBe(a)
    await page.keyboard.press('ArrowUp')
    expect(await readout.textContent()).toContain('change over the period')
    await page.keyboard.press('End')
    expect(await readout.textContent()).toMatch(/KSE-100|KSE100|[A-Z]{3,6}/)
  })

  test('has a table with the same numbers', async ({ page }) => {
    await page.goto('/portfolio?view=relationships')
    await page.getByRole('button', { name: 'Show as table' }).nth(1).click()
    const table = page.getByRole('table', { name: /Typical daily swing and change over the period/ })
    await expect(table.getByRole('row')).toHaveCount(1 + 9)
    await expect(table).toContainText('KSE-100')
    await expect(table.getByRole('row').nth(1)).toContainText(/\d\.\d\d%/)
  })
})

test.describe('candlesticks from real saved open/high/low', () => {
  test.beforeEach(async ({ request }) => {
    await sample(request)
  })

  test('OGDC has them: drawn with hollow and filled bodies, keyboard stepping, a table, and the text readout', async ({ page }) => {
    await page.goto('/stock/OGDC')
    await page.getByRole('group', { name: 'Chart style' }).getByRole('button', { name: 'Candlestick' }).click()
    await page.getByRole('group', { name: 'Time range' }).getByRole('button', { name: '3M' }).click()
    const chart = page.getByTestId('candle-chart')
    await expect(chart).toBeVisible()
    await expect(chart.getByTestId('candle')).toHaveCount(40) // only the 40 days that really have open, high and low
    const ups = await chart.locator('[data-up="true"]').count()
    const downs = await chart.locator('[data-up="false"]').count()
    expect(ups).toBeGreaterThan(0)
    expect(downs).toBeGreaterThan(0)
    expect(await chart.getAttribute('aria-label')).toContain('40 days with saved open, high, low and close prices')
    await expect(page.getByTestId('candles-unavailable')).toHaveCount(0)

    await chart.focus()
    const readout = page.getByTestId('candle-readout')
    await expect(readout).toContainText(/open Rs [\d,]+\.\d\d · high .* · low .* · close .*from the open/)
    const last = await readout.textContent()
    await page.keyboard.press('ArrowLeft')
    expect(await readout.textContent()).not.toBe(last)
    await page.keyboard.press('Home')
    await expect(readout).toContainText(/(▲|▼) [+−]\d/)

    await page.getByRole('button', { name: 'Show as table' }).click()
    const table = page.getByRole('table', { name: /daily open, high, low and close/ })
    await expect(table.getByRole('row')).toHaveCount(41)
    for (const h of ['Open', 'High', 'Low', 'Close', 'Open to close']) await expect(table.getByRole('columnheader', { name: h, exact: true })).toBeVisible()
  })

  test('a stock without them (HBL) says so and shows the line chart instead', async ({ page }) => {
    await page.goto('/stock/HBL')
    await page.getByRole('group', { name: 'Chart style' }).getByRole('button', { name: 'Candlestick' }).click()
    await expect(page.getByTestId('candles-unavailable')).toContainText('Candlestick view is not available for HBL')
    await expect(page.getByTestId('candle-chart')).toHaveCount(0)
    await expect(page.getByTestId('stock-chart')).toBeVisible()
  })

  test('Hear trend works on the candlestick chart too (the closing prices)', async ({ page }) => {
    await installFakeAudio(page)
    await page.goto('/stock/OGDC')
    await page.getByRole('group', { name: 'Chart style' }).getByRole('button', { name: 'Candlestick' }).click()
    await page.getByRole('group', { name: 'Time range' }).getByRole('button', { name: '3M' }).click()
    await expect(page.getByTestId('candle-chart')).toBeVisible()
    await page.getByTestId('hear-play').click()
    await expect(page.getByTestId('hear-stop')).toBeVisible()
    const log = await audioLog(page)
    expect(log.contexts[0].oscillators.length).toBeGreaterThan(30)
    await page.getByTestId('hear-stop').click()
    expect((await audioLog(page)).contexts[0].closed).toBe(true)
  })

  test('the line chart now has real ranges (100 saved days)', async ({ page }) => {
    await page.goto('/stock/OGDC')
    await expect(page.getByRole('group', { name: 'Time range' }).getByRole('button', { name: '3M' })).not.toHaveAttribute('aria-disabled', 'true')
    await expect(page.getByTestId('chart-collecting')).toHaveCount(0)
  })
})
