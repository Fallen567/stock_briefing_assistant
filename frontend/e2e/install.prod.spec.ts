import { expect, test } from './helpers.ts'
import { audit, expectClean } from './a11y.ts'

for (const width of [1440, 390]) for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`Install ${width} ${colorScheme}`, () => {
    test.use({ viewport: {width, height: width === 390 ? 844 : 900}, colorScheme, reducedMotion: 'reduce', hasTouch: width === 390 })
    test('install instructions and launch shortcuts', async ({page, request}) => {
      await page.goto('/settings')
      const group = page.getByRole('group', {name: 'Installation instructions'})
      const manifest = await request.get('/manifest.webmanifest').then(r => r.json())
      expect(manifest.shortcuts.map((s: {url:string}) => s.url)).toEqual(['/holdings','/market'])
      for (const device of ['Android','iPhone','Desktop']) {
        const control = group.getByRole('button', {name: device})
        await control.click()
        await expect(control).toHaveAttribute('aria-pressed', 'true')
        await expect(page.getByTestId('install-hint')).toContainText(device === 'iPhone' ? 'Safari' : 'Chrome')
        await group.evaluate(el => el.scrollIntoView({block:'center'}))
        await page.waitForTimeout(250)
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
        await page.screenshot({path: `e2e/screenshots/phase21/${device}-${width}-${colorScheme}.png`})
      }
      expectClean(await audit(page, 'install guide'))
      for (const shortcut of manifest.shortcuts) {
        await page.goto(shortcut.url)
        await expect(page.getByRole('main')).toBeVisible()
      }
    })
  })
}
