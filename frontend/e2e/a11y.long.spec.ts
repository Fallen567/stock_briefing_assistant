/** Phase 9: axe-core on the drawn charts (long seed: 100 SYNTHETIC saved days, TEST DATA ONLY; API 8011). */
import type { Page } from '@playwright/test'
import { A11Y_VARIANTS, ACCEPTED, audit, expectClean, saveReport, type Finding } from './a11y.ts'
import { installFakeAudio } from './fakeAudio.ts'
import { expect, test } from './helpers.ts'
import { applyVariantSettings } from './shots8.ts'

const LONG = 'http://localhost:8011'

const STATES: { name: string; go: (p: Page) => Promise<void> }[] = [
  { name: 'portfolio-treemap-long', go: async (p) => { await p.goto('/portfolio'); await expect(p.getByRole('group', { name: /stocks in \d+ sectors/ })).toBeVisible() } },
  { name: 'portfolio-stock-table-long', go: async (p) => { await p.goto('/portfolio'); await expect(p.locator('[data-testid="stock-table"]:visible, ul[aria-label="Your stocks"]:visible')).toBeVisible() } },
  {
    name: 'heatmap',
    go: async (p) => {
      await p.goto('/portfolio?view=relationships')
      const grid = p.getByTestId('heatmap-grid')
      await expect(grid.getByTestId('heat-cell')).toHaveCount(64)
      await grid.locator('[tabindex="0"]').first().focus()
      await p.keyboard.press('ArrowDown')
    },
  },
  {
    name: 'heatmap-table',
    go: async (p) => {
      await p.goto('/portfolio?view=relationships')
      await expect(p.getByTestId('heatmap-grid')).toBeVisible()
      await p.getByRole('button', { name: 'Show as table' }).first().click()
      await expect(p.getByRole('table', { name: /Correlation between each pair/ })).toBeVisible()
    },
  },
  {
    name: 'scatter',
    go: async (p) => {
      await p.goto('/portfolio?view=relationships')
      const chart = p.getByTestId('scatter')
      await expect(chart.getByTestId('scatter-point')).toHaveCount(8)
      await chart.focus()
      await p.keyboard.press('ArrowRight')
    },
  },
  {
    name: 'scatter-table',
    go: async (p) => {
      await p.goto('/portfolio?view=relationships')
      await expect(p.getByTestId('scatter')).toBeVisible()
      await p.getByRole('button', { name: 'Show as table' }).nth(1).click()
      await expect(p.getByRole('table', { name: /Typical daily swing and change over the period/ })).toBeVisible()
    },
  },
  {
    name: 'stock-line-drawn',
    go: async (p) => {
      await p.goto('/stock/OGDC')
      await expect(p.getByTestId('stock-chart')).toBeVisible()
      await p.getByRole('group', { name: 'Time range' }).getByRole('button', { name: '3M' }).click()
      await p.getByTestId('stock-chart').focus()
      await p.keyboard.press('ArrowRight')
    },
  },
  {
    name: 'stock-line-table',
    go: async (p) => {
      await p.goto('/stock/OGDC')
      await expect(p.getByTestId('stock-price')).toBeVisible()
      await p.getByRole('button', { name: 'Show as table' }).first().click()
      await expect(p.getByRole('table').first()).toBeVisible()
    },
  },
  {
    name: 'stock-candles',
    go: async (p) => {
      await p.goto('/stock/OGDC')
      await p.getByRole('group', { name: 'Chart style' }).getByRole('button', { name: 'Candlestick' }).click()
      await p.getByRole('group', { name: 'Time range' }).getByRole('button', { name: '3M' }).click()
      await expect(p.getByTestId('candle-chart')).toBeVisible()
      await p.getByTestId('candle-chart').focus()
      await p.keyboard.press('ArrowRight')
    },
  },
  {
    name: 'stock-candles-table',
    go: async (p) => {
      await p.goto('/stock/OGDC')
      await p.getByRole('group', { name: 'Chart style' }).getByRole('button', { name: 'Candlestick' }).click()
      await p.getByRole('group', { name: 'Time range' }).getByRole('button', { name: '3M' }).click()
      await expect(p.getByTestId('candle-chart')).toBeVisible()
      await p.getByRole('button', { name: 'Show as table' }).click()
      await expect(p.getByRole('table', { name: /daily open, high, low and close/ })).toBeVisible()
    },
  },
  {
    name: 'stock-hear-trend-playing',
    go: async (p) => {
      await installFakeAudio(p)
      await p.goto('/stock/OGDC')
      await p.getByTestId('hear-play').click()
      await expect(p.getByTestId('hear-stop')).toBeVisible()
    },
  },
]

for (const v of A11Y_VARIANTS) {
  test(`axe: drawn charts, ${v.id}`, async ({ page, request }) => {
    test.setTimeout(400_000)
    page.setDefaultTimeout(15_000)
    await page.setViewportSize(v.size)
    await page.emulateMedia({ colorScheme: v.scheme })
    await applyVariantSettings(page, v)
    await request.post(`${LONG}/api/sample-portfolio`)
    const findings: Finding[] = []
    try {
      for (const s of STATES) {
        await s.go(page)
        findings.push(...(await audit(page, s.name)))
      }
    } finally {
      const { holdings } = (await (await request.get(`${LONG}/api/holdings`)).json()) as { holdings: { id: number }[] }
      for (const lot of holdings) await request.delete(`${LONG}/api/holdings/${lot.id}`)
    }
    saveReport('long', v.id, STATES.length, findings)
    expectClean(findings, ACCEPTED)
  })
}
