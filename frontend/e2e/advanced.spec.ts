import { API, expect, expectNoSidewaysScroll, test } from './helpers.ts'
import { audit, expectClean } from './a11y.ts'

for (const width of [1440, 390]) for (const colorScheme of ['light', 'dark'] as const) {
  test(`Advanced summary ${width} ${colorScheme}`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await request.post(API + '/api/sample-portfolio')
    await page.goto('/')
    const impact = page.getByRole('region', { name: 'Daily impact' })
    await expect(impact.getByText('Daily volatility')).toHaveCount(0)
    await impact.getByText('Advanced').click()
    await expect(impact).toContainText('Effective holdings')
    await expect(impact).toContainText('Awaiting history')
    await impact.evaluate(el => el.scrollIntoView({ block: 'start' }))
    await page.evaluate(() => window.scrollBy(0, -80))
    await expectNoSidewaysScroll(page)
    await page.screenshot({ path: `e2e/screenshots/phase17/${width}-${colorScheme}.png` })
    if (width === 390) {
      await impact.getByText('Largest daily fall').evaluate(el => el.scrollIntoView({ block: 'center' }))
      await page.screenshot({ path: `e2e/screenshots/phase17/movers-${colorScheme}.png` })
    }
    expectClean(await audit(page, 'advanced'))
    await impact.getByText('Beginner').click()
    await expect(impact.getByText('Effective holdings')).toHaveCount(0)
    await request.delete(API + '/api/sample-portfolio')
  })
}
