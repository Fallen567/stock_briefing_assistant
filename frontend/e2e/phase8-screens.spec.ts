/** Phase 8 screenshots on the short seed: settings, the honest collecting states, the notices calendar, Hear trend, KMI-30. */
import { API, expect, test } from './helpers.ts'
import { installFakeAudio } from './fakeAudio.ts'
import { applyVariantSettings, shoot, VARIANTS } from './shots8.ts'

const sample = (request: import('@playwright/test').APIRequestContext) => request.post(`${API}/api/sample-portfolio`)

for (const v of VARIANTS) {
  test.describe(v.id, () => {
    test.use({ viewport: v.size, colorScheme: v.scheme })

    test('settings, reset dialog, collecting states, calendar', async ({ page, request }) => {
      test.setTimeout(150_000)
      await sample(request)
      await applyVariantSettings(page, v)

      await page.goto('/settings')
      await expect(page.getByTestId('reset-settings')).toBeVisible()
      await shoot(page, v, 's1-settings', { full: true })

      await page.getByTestId('reset-settings').click()
      await expect(page.getByRole('dialog', { name: 'Reset all settings?' })).toBeVisible()
      await shoot(page, v, 's2-reset-dialog')
      await page.getByRole('button', { name: 'Keep my settings' }).click()

      await page.goto('/portfolio?view=relationships')
      await expect(page.getByTestId('collecting').first()).toBeVisible()
      await shoot(page, v, 's3-relationships-collecting', { full: true })

      await page.goto('/portfolio?view=notices')
      await expect(page.getByTestId('cal-honesty')).toBeVisible()
      await shoot(page, v, 's4-calendar', { full: true })

      if (v.size.width >= 768) {
        const withNotice = page.locator('[data-testid="day-cell"]:not([data-count="0"])').first()
        await withNotice.click()
        await expect(page.getByTestId('day-detail')).toBeVisible()
        await shoot(page, v, 's5-calendar-day', { full: true })
        await page.getByRole('button', { name: 'List' }).click()
        await expect(page.getByTestId('notice-list')).toBeVisible()
        await shoot(page, v, 's6-calendar-list', { full: true })
      }
      await page.getByRole('button', { name: 'Next month' }).click()
      await expect(page.getByTestId('cal-empty')).toBeVisible()
      await shoot(page, v, 's7-calendar-empty')
    })

    test('stock page: Hear trend, candlestick unavailable, KMI-30', async ({ page, request }) => {
      test.setTimeout(150_000)
      await sample(request)
      await applyVariantSettings(page, v)
      await installFakeAudio(page)

      await page.goto('/stock/OGDC')
      await expect(page.getByTestId('hear-play')).toBeVisible()
      await expect(page.getByTestId('kmi30-badge')).toBeVisible()
      await shoot(page, v, 's8-stock-hear-idle', { full: true })

      await page.getByTestId('kmi30-badge').getByRole('button').click()
      await expect(page.getByText(/not a religious ruling/)).toBeVisible()
      await shoot(page, v, 's9-kmi30-explained')
      await page.keyboard.press('Escape')

      await page.getByTestId('hear-play').click()
      await expect(page.getByTestId('hear-stop')).toBeVisible()
      await page.waitForTimeout(1300) // mid-way: the marker has moved along the chart
      await shoot(page, v, 's10-hear-playing', { full: true })
      await expect(page.getByTestId('hear-play')).toBeVisible() // the 3 s sound ends by itself

      await page.getByRole('group', { name: 'Chart style' }).getByRole('button', { name: 'Candlestick' }).click()
      await expect(page.getByTestId('candles-unavailable')).toBeVisible()
      await shoot(page, v, 's11-candles-unavailable', { full: true })
    })
  })
}
