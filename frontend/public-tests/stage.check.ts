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
