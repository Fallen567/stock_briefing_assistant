import { API, expect, expectNoSidewaysScroll, test } from './helpers.ts'
import { installFakeSpeech, VOICES } from './fakeSpeech.ts'
import { audit, expectClean } from './a11y.ts'

for (const width of [1440,390]) for (const colorScheme of ['light','dark'] as const) {
  test('Showcase '+width+' '+colorScheme,async({page,request,allowConsole})=>{
    test.setTimeout(140000)
    allowConsole.push(/GL Driver Message.*GPU stall due to ReadPixels/)
    await request.post(API+'/api/sample-portfolio')
    await page.setViewportSize({width,height:width===390 ? 844:900})
    await page.emulateMedia({colorScheme,reducedMotion:'no-preference'})
    await installFakeSpeech(page,{voices:VOICES,msPerWord:500})
    const shot=async(name:string)=>{
      await page.waitForTimeout(820)
      await expectNoSidewaysScroll(page,name)
      await page.screenshot({path:'e2e/screenshots/showcase/'+name+'-'+width+'-'+colorScheme+'.png'})
    }
    for(const route of ['welcome','home','portfolio','holdings','stock/OGDC','study','missing','market','settings']){
      await page.goto(route==='home'?'/':'/'+route)
      await page.locator('h1').first().waitFor()
      await shot(route.split('/')[0])
      if(route==='home'){
        await page.keyboard.press('b')
        await page.locator('#transcript-toggle').click()
        await shot('briefing')
        await page.keyboard.press('Escape')
        await page.keyboard.press('Escape')
        await page.keyboard.press('a')
        await page.locator('#ask-input').waitFor()
        await shot('ask')
        await page.keyboard.press('Escape')
      }
      if(route==='market'){
        const bars=page.locator('.comparison-bars a')
        await bars.first().focus()
        await page.keyboard.press('ArrowDown')
        await expect(bars.nth(1)).toBeFocused()
        await page.locator('.compare').evaluate(el=>el.scrollIntoView({block:'center'}))
        await shot('comparison')
        await page.locator('.compare button').click()
        await expect(page.locator('.compare table')).toBeVisible()
      }
    }
    await page.getByRole('button',{name:'Reset to HCI grounded defaults'}).click()
    await expect(page.locator('html')).toHaveAttribute('data-motion','off')
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-chrome','compact')
    for(const route of ['welcome','home','portfolio','holdings','stock/OGDC','market']){
      await page.goto(route==='home'?'/':'/'+route)
      await page.locator('h1').first().waitFor()
      await shot('off-'+route.split('/')[0])
      if(route==='market') await expect(page.getByTestId('terrain-canvas')).toBeAttached()
      else await expect(page.locator('.cover-plate canvas,.balance-art canvas,.bridge-art canvas')).toHaveCount(0)
    }
    await page.getByRole('button',{name:'Comfort and customization'}).click()
    await page.getByText('Individual effects and panels').click()
    await shot('comfort')
    if(width===390 && colorScheme==='light') expectClean(await audit(page,'comfort'))
    await page.getByRole('button',{name:'Restore full showcase'}).click()
    await expect(page.locator('html')).toHaveAttribute('data-motion','full')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button',{name:'Comfort and customization'})).toBeFocused()
    await request.delete(API+'/api/sample-portfolio')
  })
}
