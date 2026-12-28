import {expect,test} from '@playwright/test'
import {expectNoSidewaysScroll} from '../e2e/helpers.ts'
import {installFakeSpeech,VOICES} from '../e2e/fakeSpeech.ts'

for (const width of [1440,390]) for (const colorScheme of ['light','dark'] as const) {
  test('Stock focus and Urdu '+width+' '+colorScheme,async({page}) => {
    await page.addInitScript(()=>localStorage.setItem('intro.done','1'))
    const errors:string[]=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.on('console',m => {if (m.type()==='error') errors.push(m.text())})
    await installFakeSpeech(page,{voices:[...VOICES,{name:'Urdu',voiceURI:'urdu',lang:'ur-PK',localService:true,default:false}],msPerWord:500})
    await page.setViewportSize({width,height:width===390?844:900})
    await page.emulateMedia({colorScheme,reducedMotion:'reduce'})

    const shot=async(name:string) => {
      await page.waitForTimeout(350)
      await expectNoSidewaysScroll(page,name)
      await page.screenshot({path:'e2e/screenshots/combined/'+name+'-'+width+'-'+colorScheme+'.png'})
    }

    await page.goto('/holdings')
    await page.getByText('Try a sample portfolio').click()
    await expect(page.getByRole('link',{name:/OGDC/}).first()).toBeVisible()

    await page.goto('/settings')
    await page.getByRole('button',{name:'Enable stock focus'}).click()
    await page.getByTestId('stock-focus').evaluate(el=>el.scrollIntoView({block:'center'}))
    await shot('settings')
    await page.locator('#settings-voice').selectOption('urdu')

    await page.goto('/portfolio')

    for (let i=0;i<3;i++) {
      await page.locator('a[href="/stock/OGDC"]').filter({visible:true}).first().click()
      await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('personalization.stocks.v1')!).visits.length)).toBe(i+1)
      if (i===0) await shot('stock')
      await page.goBack()
    }

    await page.goto('/')
    const focus=page.getByTestId('frequent-stocks')
    await expect(focus).toContainText('opened 3 times')
    await focus.evaluate(el=>el.scrollIntoView({block:'center'}))
    await shot('home')
    await page.keyboard.press('b')
    await page.locator('#transcript-toggle[aria-expanded=false]').click()
    await expect(page.getByTestId('transcript')).toHaveAttribute('lang','ur')
    await shot('urdu')
    expect(errors).toEqual([])
  })
}
