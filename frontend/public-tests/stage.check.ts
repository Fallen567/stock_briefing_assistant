import { test, expect } from '@playwright/test'

test('production bundle uses the staging origin and starts isolated', async ({page, request}) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('request', req => {
    if (req.url().startsWith('http') && new URL(req.url()).origin !== 'http://localhost:8098') errors.push('unexpected origin')
  })
  const response = await request.get('/api/holdings')
  expect(response.headers()['cache-control']).toContain('no-store')
  expect(await response.json()).toMatchObject({public_portfolios:true, holdings:[]})
  await page.addInitScript(() => localStorage.setItem('intro.done', '1'))
  await page.goto('/holdings')
  await expect(page.getByText('Saved in this browser', {exact:true})).toBeVisible()
  await page.reload()
  await expect(page.getByText('No holdings yet')).toBeVisible()
  expect(errors).toEqual([])
})

test('the production welcome page offers direct CSV import', async ({page}) => {
  for (const width of [1440,390]) for (const colorScheme of ['light','dark'] as const) {
    await page.setViewportSize({width,height:width===390 ? 844 : 940})
    await page.emulateMedia({colorScheme,reducedMotion:'reduce'})
    await page.goto('/welcome')
    await expect(page.getByTestId('welcome-live')).toContainText('KSE-100')
    await page.locator('#features').evaluate(el => el.scrollIntoView())
    await page.screenshot({path:`e2e/screenshots/device/static-${width}-${colorScheme}.png`})
  }
  await page.getByTestId('welcome-enter-bottom').click()
  await expect(page.getByRole('dialog',{name:'Import from CSV'})).toBeVisible()
})
