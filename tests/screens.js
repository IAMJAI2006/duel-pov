// Optional visual checks against a running local instance.
import { chromium } from 'playwright'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const output = process.env.SCREENSHOTS || 'test-results'
await mkdir(output,{recursive:true})
const browser = await chromium.launch({executablePath:process.env.CHROME_PATH})
try {
  const page = await browser.newPage({permissions:[]})
  const errors = []
  page.on('pageerror',err => errors.push(err.message))
  await page.goto(process.env.BASE_URL || 'http://127.0.0.1:3000')
  await page.locator('#play:enabled').waitFor()
  await page.evaluate(() => document.fonts.ready)
  for (const [width,height] of [[844,390],[667,375],[568,320],[1440,900],[1280,720],[1024,768],[768,1024],[390,844],[375,667],[320,568]]) {
    await page.setViewportSize({width,height})
    await page.screenshot({path:join(output,'sign-in-'+width+'.jpg'),quality:92,animations:'disabled'})
    const fits = await page.evaluate(() => document.body.scrollWidth <= innerWidth &&
      document.querySelector('#play').getBoundingClientRect().bottom <= innerHeight)
    assert.ok(fits,'Play button must fit '+width+'×'+height)
  }
  await page.click('#guide')
  await page.click('#gotIt')
  await page.click('#settings')
  await page.check('#reduced')
  await page.check('#contrast')
  await page.click('#done')
  await page.reload()
  await page.click('#settings')
  assert.ok(await page.isChecked('#reduced') && await page.isChecked('#contrast'))
  await page.click('#done')
  await page.click('#roll')
  assert.ok(await page.inputValue('#name'))
  await page.click('#play')
  await page.locator('#rooms').waitFor()
  assert.equal(await page.textContent('h1'),'DUEL POV')
  async function checkLayouts(stage,selector) {
    for(const [width,height] of [[390,844],[568,320],[667,375],[844,390]]) {
      await page.setViewportSize({width,height})
      await page.screenshot({path:join(output,stage+'-'+width+'.png'),animations:'disabled'})
      const element = await page.locator(selector).boundingBox()
      assert.ok(element && element.y + element.height <= height + 1 && element.x + element.width <= width + 1,
        stage+' on '+width+'×'+height+' has clipped '+selector+': '+JSON.stringify(element))
    }
  }
  await checkLayouts('modes','#create')
  await page.fill('#code','BAD000')
  await page.click('#join button')
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('Room not found'))
  await page.click('#modeArena')
  await page.click('#create')
  await page.locator('#setup').waitFor()
  await checkLayouts('lobby','#setup')
  await page.click('#setup')
  await page.check('#safe')
  await page.locator('#continue').waitFor()
  await checkLayouts('safety','#continue')
  await page.click('#continue')
  await page.locator('#useCamera').waitFor()
  await checkLayouts('camera','#useCamera')
  await page.click('#useCamera')
  await page.waitForFunction(() => document.querySelector('#cameraHint').textContent.includes('Camera unavailable'))
  await page.click('#useArena')
  await page.locator('#ready').waitFor()
  assert.deepEqual(errors,[])
  console.log('Layout, instructions, preferences, random name, invalid code and camera fallback passed.')
} finally {
  await browser.close()
}
