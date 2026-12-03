/** Phase 8 screenshots on the LONG seed (synthetic 100-day history, TEST DATA ONLY): heatmap, scatter, candlesticks. */
import { expect, test } from './helpers.ts'
import { installFakeAudio } from './fakeAudio.ts'
import { applyVariantSettings, shoot, VARIANTS } from './shots8.ts'

const LONG = 'http://localhost:8011'

for (const v of VARIANTS) {
  test.describe(v.id, () => {
    test.use({ viewport: v.size, colorScheme: v.scheme })
    test.beforeEach(async ({ request }) => {
      await request.post(`${LONG}/api/sample-portfolio`)
    })
    test.afterEach(async ({ request }) => {
      const { holdings } = (await (await request.get(`${LONG}/api/holdings`)).json()) as { holdings: { id: number }[] }
      for (const lot of holdings) await request.delete(`${LONG}/api/holdings/${lot.id}`)
    })

    test('heatmap, scatter and their tables', async ({ page }) => {
      test.setTimeout(150_000)
      await applyVariantSettings(page, v)
      await page.goto('/portfolio?view=relationships')
      await expect(page.getByTestId('heatmap-grid')).toBeVisible()
      await expect(page.getByTestId('scatter')).toBeVisible()
      await shoot(page, v, 'l1-relationships', { full: true })

      // keyboard focus inside the grid and on a scatter point
      const cells = page.getByTestId('heatmap-grid').getByTestId('heat-cell')
      await cells.locator('xpath=self::*[@tabindex="0"]').focus()
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('ArrowRight')
      await page.keyboard.press('ArrowRight')
      await expect(page.getByTestId('heat-readout')).toContainText('correlation')
      await shoot(page, v, 'l2-heatmap-focus')

      await page.getByTestId('scatter').focus()
      await page.keyboard.press('ArrowRight')
      await page.keyboard.press('ArrowRight')
      await expect(page.getByTestId('scatter-readout')).toContainText('typical daily swing')
      await page.getByTestId('scatter').scrollIntoViewIfNeeded()
      await shoot(page, v, 'l3-scatter-focus')

      await page.getByRole('button', { name: 'How we know' }).nth(1).click()
      await expect(page.getByText(/typical daily swing: how much/)).toBeVisible()
      await shoot(page, v, 'l4-volatility-explained')
      await page.keyboard.press('Escape')

      await page.getByRole('button', { name: 'Show as table' }).first().click()
      await page.getByRole('button', { name: 'Show as table' }).first().click()
      await expect(page.getByRole('table')).toHaveCount(2)
      await shoot(page, v, 'l5-relationship-tables', { full: true, maxHeight: 5200 })
    })

    test('candlesticks, keyboard, table, sound', async ({ page }) => {
      test.setTimeout(150_000)
      await applyVariantSettings(page, v)
      await installFakeAudio(page)
      await page.goto('/stock/OGDC')
      await page.getByRole('group', { name: 'Chart style' }).getByRole('button', { name: 'Candlestick' }).click()
      await page.getByRole('group', { name: 'Time range' }).getByRole('button', { name: '3M' }).click()
      await expect(page.getByTestId('candle-chart')).toBeVisible()
      await shoot(page, v, 'l6-candles', { full: true })

      await page.getByTestId('candle-chart').focus()
      for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowLeft')
      await expect(page.getByTestId('candle-readout')).toContainText('open')
      await shoot(page, v, 'l7-candles-focus', { full: true })

      await page.getByTestId('hear-play').click()
      await page.waitForTimeout(1200)
      await shoot(page, v, 'l8-candles-playing', { full: true })
      await expect(page.getByTestId('hear-play')).toBeVisible() // the 3 s sound ends by itself (Stop is tested in phase8.long.spec.ts)

      await page.getByRole('button', { name: 'Show as table' }).click()
      await expect(page.getByRole('table', { name: /daily open, high, low and close/ })).toBeVisible()
      await shoot(page, v, 'l9-candles-table', { full: true })

      await page.goto('/stock/HBL') // no saved open/high/low for this one: a line chart with a note
      await expect(page.getByTestId('candles-unavailable')).toBeVisible()
      await shoot(page, v, 'l10-candles-unavailable-with-ranges', { full: true })
    })
  })
}
