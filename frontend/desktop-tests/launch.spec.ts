import { expect, test } from '@playwright/test'

for (const width of [1440, 390]) for (const colorScheme of ['light', 'dark'] as const) {
  test(`Packaged shell ${width} ${colorScheme}`, async ({ page, request }) => {
    const errors: string[] = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await page.emulateMedia({ colorScheme })
    await page.addInitScript(() => localStorage.setItem('intro.done','1'))
    await page.goto('/welcome')
    await expect(page.getByTestId('welcome-live')).toContainText('saved them')
    await page.screenshot({ path: `e2e/screenshots/phase20/${width}-${colorScheme}.png` })
    await page.getByTestId('welcome-enter').click()
    await expect(page.getByTestId('greeting')).toBeVisible()
    await page.goto('/holdings')
    await expect(page.getByText('No holdings yet')).toBeVisible()
    expect((await request.get('/api/holdings').then(r => r.json())).public_portfolios).toBe(false)
    expect((await request.post('/api/sample-portfolio', {headers:{origin:'https://example.com'}})).status()).toBe(403)
    expect(errors).toEqual([])
  })
}
