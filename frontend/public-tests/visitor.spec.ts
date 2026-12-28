import { expect, test } from '@playwright/test'
import { audit, expectClean } from '../e2e/a11y.ts'

for (const width of [1440,390]) for (const colorScheme of ['light','dark'] as const) {
  test(`Browser portfolio ${width} ${colorScheme}`, async ({page,browser}) => {
    const errors:string[] = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', m => { if(m.type()==='error') errors.push(m.text()) })
    await page.setViewportSize({width,height:width===390 ? 844 : 940})
    await page.emulateMedia({colorScheme,reducedMotion:'reduce'})
    const shot = async (name:string, fullPage=false) => {
      await page.waitForTimeout(350)
      expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      await page.screenshot({path:`e2e/screenshots/device/${name}-${width}-${colorScheme}.png`,fullPage})
    }
    await page.goto('/')
    await expect(page.getByTestId('welcome-live')).toContainText('KSE-100')
    await shot('welcome')
    await shot('full',true)
    expectClean(await audit(page,'landing'))
    await page.locator('#features').evaluate(el => el.scrollIntoView())
    await shot('tour')
    await page.locator('#start').evaluate(el => el.scrollIntoView())
    for (const [step, title] of [['Review the rows','Review entries'],['Play your briefing','Daily briefing']]) {
      const button = page.getByRole('button',{name:step})
      await button.click()
      await expect(button).toHaveAttribute('aria-expanded','true')
      await expect(page.locator('.proof-title')).toHaveText(title)
      await shot(title === 'Review entries' ? 'review' : 'listen')
    }
    await page.evaluate(() => scrollTo(0,0))
    await page.getByTestId('welcome-enter').click()
    await page.locator('input[type=file]').first().setInputFiles({name:'positions.csv',mimeType:'text/csv',
      buffer:Buffer.from('symbol,shares,buy_price,buy_date\nHBL,10,120,2025-01-01\nOGDC,35,100,2025-02-03')})
    const submit = page.getByRole('button',{name:'Import 2 holdings'})
    await expect(submit).toBeVisible()
    await shot('import')
    await submit.click()
    await expect(page.getByText('Export CSV')).toBeVisible()
    await page.reload()
    await expect(page.getByRole('link',{name:/OGDC/}).first()).toBeVisible()
    await shot('holdings')
    const download = page.waitForEvent('download')
    await page.getByText('Export CSV').click()
    expect((await download).suggestedFilename()).toBe('psx-portfolio.csv')
    const other = await browser.newPage()
    await other.addInitScript(()=>localStorage.setItem('intro.done','1'))
    await other.goto('http://localhost:5187/holdings')
    await expect(other.getByText('No holdings yet')).toBeVisible()
    await other.close()
    await page.goto('/portfolio')
    await expect(page.getByText('Portfolio value',{exact:true}).first()).toBeVisible()
    await expect(page.getByText('Where your money is')).toBeVisible()
    await shot('portfolio')
    await page.getByText('Where your money is').scrollIntoViewIfNeeded()
    await shot('map')
    await shot('details',true)
    expectClean(await audit(page,'portfolio'))
    for (const [label,heading,name] of [
      ['Relationships','Which stocks move together','relationships'],
      ['Notices calendar','Notices from PSX','notices'],
      ['Your year','Your year','year'],
    ]) {
      await page.getByTestId('portfolio-views').getByRole('link',{name:label}).click()
      await expect(page.getByRole('heading',{name:heading,exact:true})).toBeVisible()
      await page.evaluate(() => scrollTo(0,0))
      await shot(name,true)
    }
    await page.getByRole('link',{name:'Manage holdings'}).click()
    await page.getByText('Delete my portfolio').click()
    await shot('clear')
    await page.getByText('Delete permanently').click()
    await expect(page.getByText('No holdings yet')).toBeVisible()
    await shot('empty')
    await page.goto('/portfolio')
    await expect(page.getByText('Nothing to draw yet')).toBeVisible()
    await shot('unfunded')
    await page.goto('/')
    await expect(page.getByTestId('greeting')).toBeVisible()
    expect(errors).toEqual([])
  })
}

test('motion pauses on both screens and manual entry works', async ({page}) => {
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.goto('/')
  const pixels = (id:string) => page.getByTestId(id).evaluate((el:HTMLCanvasElement) => el.toDataURL())
  for(const id of ['welcome-art','portfolio-art']) {
    if(id === 'portfolio-art') await page.goto('/portfolio')
    await page.waitForTimeout(900)
    const before = await pixels(id)
    await page.waitForTimeout(450)
    expect((await pixels(id)) !== before).toBe(true)
    await page.getByRole('button', {name:/Pause art/}).click()
    await page.waitForTimeout(300)
    const still = await pixels(id)
    await page.waitForTimeout(300)
    expect((await pixels(id)) === still).toBe(true)
    if(id === 'welcome-art'){
      await page.getByText('Enter manually').click()
      await expect(page.getByRole('combobox')).toBeVisible()
      await page.keyboard.press('Escape')
      await page.getByText('Try a sample portfolio').click()
      await expect(page.getByRole('link',{name:/OGDC/}).first()).toBeVisible()
      await page.getByText('Replace with my own').click()
      await expect(page.getByText('No holdings yet')).toBeVisible()
      await page.getByRole('button',{name:'Undo'}).click()
      await expect(page.getByRole('row')).toHaveCount(9)
    }
  }
})

test('scrolling advances the tour and the closing action opens CSV import', async ({page}) => {
  await page.setViewportSize({width:1440,height:900})
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.goto('/welcome')
  await page.getByTestId('welcome-enter').hover()
  await page.waitForTimeout(750)
  await page.screenshot({path:'e2e/screenshots/device/hover.png'})
  await page.getByRole('link',{name:'Features',exact:true}).click()
  await expect(page.locator('#features canvas')).toHaveCount(0)
  await page.locator('.chapter').nth(2).evaluate(el => el.scrollIntoView({block:'center'}))
  await expect(page.locator('.tour-indicator')).toContainText('Explore')
  await page.waitForTimeout(900)
  await page.screenshot({path:'e2e/screenshots/device/scroll-tour.png'})
  await expect(page.locator('.tour-print .print-sheet')).toHaveCount(4)
  await page.getByRole('link',{name:'How it works'}).click()
  await page.getByRole('button',{name:'Play your briefing'}).click()
  await expect(page.locator('.proof-title')).toHaveText('Daily briefing')
  await page.waitForTimeout(800)
  await page.screenshot({path:'e2e/screenshots/device/scroll-steps.png'})
  await page.getByTestId('welcome-enter-bottom').click()
  await expect(page.getByRole('dialog',{name:'Import from CSV'})).toBeVisible()
})
