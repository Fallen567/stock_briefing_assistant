import { expect, test } from '@playwright/test'
import { audit, expectClean } from '../e2e/a11y.ts'

for (const width of [1440, 390]) for (const colorScheme of ['light', 'dark'] as const) {
  test(`Private visitor ${width} ${colorScheme}`, async ({ page, browser }) => {
    const errors: string[] = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
    await page.addInitScript(() => localStorage.setItem('intro.done', '1'))
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
    await page.emulateMedia({ colorScheme })
    const shot = async (name: string) => {
      await page.waitForTimeout(300)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      await page.screenshot({ path: `e2e/screenshots/phase19/${name}-${width}-${colorScheme}.png` })
    }
    await page.goto('/')
    await page.getByRole('heading', {name:'No sign-up required'}).evaluate(e => e.scrollIntoView({block:'center'}))
    await shot('about')
    await page.goto('/holdings')
    await expect(page.getByText('No holdings yet')).toBeVisible()
    await shot('holdings')
    await expect(page.getByText(/saved only on your own computer/)).toHaveCount(0)
    await page.getByRole('button', {name:'Try a sample portfolio'}).click()
    await expect(page.getByRole('link', {name:/OGDC/}).first()).toBeVisible()
    await expect(page.getByText('No holdings yet')).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('link', {name:/OGDC/}).first()).toBeVisible()
    const other = await browser.newPage()
    await other.addInitScript(() => localStorage.setItem('intro.done', '1'))
    await other.goto('http://localhost:5187/holdings')
    await expect(other.getByText('No holdings yet')).toBeVisible()
    await other.close()
    await page.getByText('Delete my portfolio').click()
    await shot('confirm')
    expectClean(await audit(page, 'delete portfolio'))
    await page.getByText('Cancel', {exact:true}).click()
    await page.getByText('Delete my portfolio').click()
    await page.getByText('Delete permanently').click()
    await expect(page.getByText('No holdings yet')).toBeVisible()
    expect(errors).toEqual([])
    await page.route('**/health', route => route.abort())
    await page.reload()
    await expect(page.getByText(/Check your connection and try again/)).toBeVisible({timeout:15000})
    await shot('offline')
  })
}
