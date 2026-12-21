import { expect, test, expectNoSidewaysScroll } from './helpers.ts'

const sample = 'http://localhost:8011/api/sample-portfolio'

for (const width of [1440, 390]) for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(width + colorScheme, () => {
    test.use({ viewport: { width, height: width === 390 ? 844 : 960 }, colorScheme, reducedMotion: 'reduce' })
    test('inspect a stock without leaving Home', async ({ page, request }) => {
      await request.post(sample)
      try {
        await page.goto('/')
        const impact = page.getByRole('region', { name: 'Daily impact' })
        const first = impact.locator('details').first()
        const toggle = first.locator('summary')
        await toggle.focus()
        await page.keyboard.press('Enter')
        await expect(first).toContainText('20 trading days')
        for (const depth of ['Beginner', 'Standard', 'Advanced']) {
          await impact.getByRole('button', { name: depth }).click()
          await expect(first.getByText('5 trading days')).toBeVisible()
          if (depth === 'Advanced') await expect(first.getByText(/Daily volatility/)).toBeVisible()
          if (depth === 'Beginner') await expect(first.getByText(/closing high/)).toHaveCount(0)
          await expectNoSidewaysScroll(page, depth)
          await first.scrollIntoViewIfNeeded()
          await page.evaluate(() => document.fonts.ready.then(() => undefined))
          // Capture the entire panel without the fixed playback dock covering the last few rows.
          await page.setViewportSize({ width, height: 1600 })
          await impact.evaluate(el => el.scrollIntoView({ block: 'center' }))
          await impact.screenshot({ path: 'e2e/screenshots/patterns/' + depth + width + colorScheme + '.png' })
          await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
        }
        await toggle.focus()
        await page.keyboard.press('Space')
        await expect(first.getByText(/Daily volatility/)).toBeHidden()
      } finally {
        await request.delete(sample)
      }
    })
  })
}
