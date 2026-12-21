import { test, expect, API } from './helpers.ts'
for (const width of [1440,390]) for (const colorScheme of ['light','dark'] as const) {
  test.describe(width+colorScheme,()=>{
    test.use({viewport:{width,height:width===390?844:960},colorScheme,reducedMotion:'reduce'})
    test('portfolio detail, scenes and market',async({page,request,allowConsole})=>{
      // Chromium reads back the WebGL framebuffer when capturing a screenshot.
      allowConsole.push(/GL Driver Message.*GPU stall due to ReadPixels/)
      await request.post(API+'/api/sample-portfolio')
      const shot=async(name:string)=>{
        await page.waitForTimeout(450)
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy()
        await page.screenshot({path:'e2e/screenshots/impact/'+name+width+colorScheme+'.png',fullPage:true})
      }
      await page.goto('/settings')
      const scene=page.getByRole('button',{name:/Tidal flow/})
      await scene.click()
      await expect(page.locator('[data-flow=water]')).toBeAttached()
      await shot('settings')
      await page.getByRole('button',{name:/Wind trails/}).click()
      await page.goto('/')
      await expect(page.locator('[data-flow=wind]')).toBeAttached()
      const area=page.getByRole('region',{name:'Daily impact'})
      await expect(area).toBeVisible()
      await shot('home')
      await area.getByText('Beginner').click()
      await expect(area.getByRole('listitem')).toHaveCount(1)
      await area.getByText('Advanced').click()
      await page.reload()
      await expect(area).toContainText('weight')
      await shot('advanced')
      await area.getByText('Group by sector').click()
      await expect(area).toContainText('Group by stock')
      await page.goto('/market')
      await expect(page.getByTestId('market-facts')).toBeVisible()
      await expect(page.getByTestId('terrain-canvas')).toBeAttached({timeout:15000})
      await shot('market')
    })
  })
}
