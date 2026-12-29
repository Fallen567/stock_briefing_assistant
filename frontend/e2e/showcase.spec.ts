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
      if(route==='portfolio' && width===390){
        const art=page.locator('.balance-art')
        if(await art.count()){
          const bottom=await art.evaluate(el=>el.getBoundingClientRect().bottom)
          expect(await page.locator('.balance-value').evaluate(el=>el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(bottom)
        }
      }
      if(route==='home'){
        await expect(page.locator('main h1')).toHaveCSS('font-family', /Instrument Serif/)
        const row = page.locator('.market-tools')
        expect(await row.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
        if(width===390){
          await row.locator('.status-short').click()
          await expect(page.getByRole('dialog',{name:'Market status'})).toContainText('PKT')
          await page.keyboard.press('Escape')
        } else {
          await expect(row.locator('.status-wide')).toContainText('PKT')
          await expect(page.locator('.workspace-brand .mast')).toHaveText('PSX Briefing')
        }
        const other = colorScheme==='dark' ? 'light' : 'dark'
        await row.getByRole('button',{name:'Use '+other+' theme'}).click()
        await row.getByRole('button',{name:'Use '+colorScheme+' theme'}).click()
        await expect.poll(()=>page.locator('html').evaluate(el=>el.classList.contains('dark'))).toBe(colorScheme==='dark')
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
        if(width===1440 && colorScheme==='dark'){
          for(const [label,mode] of [['Reduce motion','reduced'],['Off (instant)','off'],['Full','full']] as const){
            await page.getByRole('button',{name:'Comfort and customization'}).click()
            const dialog=page.getByRole('dialog')
            await dialog.getByRole('button',{name:label,exact:true}).click()
            await expect(page.locator('html')).toHaveAttribute('data-motion',mode)
            if(mode!=='full') await expect(dialog).toHaveCSS('animation-name','none')
            await page.keyboard.press('Escape')
            // Radix returns focus to the opener after the dialog unmounts.
            await expect(dialog).toHaveCount(0)
            await expect(page.getByRole('button',{name:'Comfort and customization'})).toBeFocused()
            await expect(page.locator('.comparison-plot svg')).toBeVisible()
            await bars.first().focus()
            await expect(bars.first()).toBeFocused()
            await page.keyboard.press('ArrowDown')
            await expect(bars.nth(1)).toBeFocused()
          }
        }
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
