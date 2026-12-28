import { expect, test } from './helpers.ts'

// Playwright's capture of the decorative WebGL canvas can trigger a driver readback warning.
test.beforeEach(({ allowConsole }) => { allowConsole.push(/GL Driver Message.*GPU stall due to ReadPixels/) })

test('add a holding, delete it, then undo', async ({ page }) => {
  await page.goto('/holdings')
  await page.getByRole('button', { name: 'Add holding' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a holding' })
  await dialog.getByRole('combobox', { name: 'Company' }).fill('lucky cem')
  await dialog.getByRole('option', { name: /LUCK/ }).first().click()
  await dialog.getByLabel('Number of shares').fill('25')
  await dialog.getByLabel('Buy date').fill('2025-06-02')
  await dialog.getByLabel('Buy price per share (Rs)').fill('350')
  await dialog.getByRole('button', { name: 'Add holding' }).click()

  await expect(dialog).toBeHidden()
  await expect(page.getByText(/Your first holding is in/)).toBeVisible()
  const row = page.getByRole('row', { name: /LUCK/ })
  await expect(row).toBeVisible()

  await row.getByRole('button', { name: /Delete LUCK/ }).click()
  await expect(page.getByText('No holdings yet')).toBeVisible()
  const undo = page.getByRole('button', { name: 'Undo' })
  await expect(undo).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('row', { name: /LUCK/ })).toBeVisible()
})

test('edit a holding', async ({ page, request }) => {
  await request.post('http://localhost:8010/api/holdings', {
    data: { symbol: 'OGDC', shares: 10, buy_price: 250, buy_date: '2025-06-02' },
  })
  await page.goto('/holdings')
  const edit = page.getByRole('button', { name: /Edit OGDC/ })
  await edit.click()
  const dialog = page.getByRole('dialog', { name: 'Edit OGDC' })
  await dialog.getByLabel('Number of shares').fill('40')
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('row', { name: /OGDC/ })).toContainText('40 at Rs 250.00')
})

test('import a CSV after previewing its problems', async ({ page }) => {
  await page.goto('/holdings')
  await page.getByRole('button', { name: 'Import CSV' }).click()
  const dialog = page.getByRole('dialog', { name: 'Import from CSV' })
  await dialog.getByLabel('Or paste the rows').fill('symbol,shares,buy_price,buy_date\nOGDC,100,250,2025-01-15\nNOPE,5,10,2025-01-15')
  await dialog.getByRole('button', { name: 'Check rows' }).click()
  await expect(dialog.getByText('1 row ready to import, 1 row with problems (these will be skipped).')).toBeVisible()
  await dialog.getByRole('button', { name: 'Import 1 holding' }).click()
  await expect(page.getByRole('row', { name: /OGDC/ })).toBeVisible()
})

test('sample portfolio can be added, replaced and brought back', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try a sample portfolio' }).click()
  await expect(page.getByText('Includes sample holdings')).toBeVisible()
  await page.getByRole('link', { name: 'View your holdings' }).click()
  await expect(page.getByRole('complementary', { name: 'Sample portfolio' })).toContainText('estimates')
  await expect(page.getByRole('row')).toHaveCount(9) // header + 8 stocks
  await page.getByRole('button', { name: 'Replace with my own' }).click()
  await expect(page.getByText('No holdings yet')).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByRole('row')).toHaveCount(9)
})

test('everything works from the keyboard', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Add your first holding')).toBeVisible()
  await page.keyboard.press('?')
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('g')
  await page.keyboard.press('s')
  await expect(page).toHaveURL(/settings/)

  await page.keyboard.press('/')
  const dialog = page.getByRole('dialog', { name: 'Add a holding' })
  const company = dialog.getByRole('combobox', { name: 'Company' })
  await expect(company).toBeFocused()
  await page.keyboard.type('meezan')
  await expect(dialog.getByRole('option').first()).toBeVisible()
  await page.keyboard.press('Escape') // closes the list only
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('listbox')).toBeHidden()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(company).toHaveValue(/MEBL/)
  await page.keyboard.press('Tab')
  await page.keyboard.type('15')
  await expect(dialog.getByLabel('Number of shares')).toHaveValue('15')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

test('shortcuts can be switched off', async ({ page }) => {
  await page.goto('/settings')
  await page.getByRole('switch', { name: 'Shortcuts on' }).click()
  await page.keyboard.press('g')
  await page.keyboard.press('h')
  await expect(page).toHaveURL(/settings/)
})

test('reduced motion: content is there at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/settings')
  const card = page.getByRole('region', { name: 'Appearance' })
  await expect(card).toBeVisible()
  const hidden = await card.evaluate((el) => {
    for (let n: Element | null = el; n; n = n.parentElement) {
      const s = getComputedStyle(n)
      if (s.opacity !== '1' || s.transform !== 'none') return `${n.tagName} ${s.opacity} ${s.transform}`
    }
    return null
  })
  expect(hidden).toBeNull()
})
