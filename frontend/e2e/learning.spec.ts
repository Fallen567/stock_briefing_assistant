import { installFakeSpeech, VOICES } from './fakeSpeech.ts'
import { API, expect, test, expectNoSidewaysScroll } from './helpers.ts'

for (const width of [1440, 390]) for (const theme of ['light', 'dark'] as const) {
  test(`Learning ${width} ${theme}`, async ({ page, request }) => {
    test.setTimeout(90000)
    await installFakeSpeech(page, { voices: VOICES, msPerWord: 150 })
    await request.post(`${API}/api/sample-portfolio`)
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    const shot = async (name: string) => {
      await expectNoSidewaysScroll(page)
      await page.screenshot({ path: `e2e/screenshots/phase15/${name}-${width}-${theme}.png`, animations: 'disabled' })
    }
    await page.goto('/settings')
    await page.getByText('Enable learning', { exact: true }).click()
    await page.goto('/')
    const open = page.getByRole('button', { name: 'Ask', exact: true })
    for (let i = 0; i < 3; i++) {
      await open.click()
      await page.getByText('How is the market today?', { exact: true }).click()
      await expect(page.getByRole('region', { name: 'Answer' })).toBeVisible()
      await page.keyboard.press('Escape')
    }
    await open.click()
    await expect(page.getByText('Frequently asked first')).toBeVisible()
    await expect(page.getByRole('dialog').getByRole('listitem').first()).toContainText('market')
    await shot('ask')
    await page.keyboard.press('Escape')
    for (let i = 0; i < 3; i++) {
      await page.getByRole('button', { name: 'Play briefing' }).click()
      await expect(page.getByRole('region', { name: 'Audio briefing' }).getByRole('status')).toContainText('Playing')
      await page.getByRole('button', { name: 'Stop and close' }).click()
    }
    await expect(page.getByText(/You often listen/)).toBeVisible()
    await shot('home')
    await page.goto('/settings')
    const card = page.getByRole('region', { name: 'Personalization' })
    await expect(card).toContainText('How is the market today?')
    await card.evaluate(el => el.scrollIntoView({ block: 'center' }))
    await shot('settings')
    await page.getByText('Reset learned preferences').click()
    await expect(card).not.toContainText('How is the market today?')
    await page.getByText('Turn off and clear history').click()
    await expect(page.getByText('Enable learning')).toBeVisible()

    await request.delete(`${API}/api/sample-portfolio`)
  })
}
