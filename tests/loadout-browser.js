// Mobile loadout, mixed-weapon duel and motion-controlled survival checks.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { chromium, webkit } from 'playwright'
import { createGameServer } from '../server/index.js'

let url = process.env.BASE_URL, server, browser
const errors = []
const camera = !!process.env.USE_CAMERA && !process.env.WEBKIT
const screenshot = async (page,stage) => {
  if (process.env.SCREENSHOTS) await page.screenshot({path:process.env.SCREENSHOTS+'/'+stage+'.png'})
}
async function phone(name,weapon) {
  const page = await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,
    permissions:process.env.WEBKIT ? [] : ['camera','accelerometer','gyroscope','magnetometer']})
  if (process.env.WEBKIT) await page.addInitScript(()=>{
    Object.defineProperty(window.DeviceOrientationEvent,'requestPermission',{value:async ()=>'granted'})
  })
  page.setDefaultTimeout(17000)
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(url)
  await page.locator('#play:enabled').waitFor()
  await page.tap('#chooseWeapon')
  if (name === 'Sky') {
    await page.evaluate(()=>document.fonts.ready)
    for (const [width,height] of [[568,320],[320,568],[390,844],[667,375],[844,390]]) {
      await page.setViewportSize({width,height})
      await screenshot(page,'armory-'+width)
      const overflow = await page.locator('#armory').evaluate(el=>[el.scrollWidth-el.clientWidth,el.scrollHeight-el.clientHeight])
      assert.ok(overflow.every(d=>d<=1),width+' weapon selection overflow '+overflow)
    }
  }
  await page.tap('[data-weapon='+weapon+']')
  const picked = await page.textContent('#chooseWeapon b')
  await page.reload()
  await page.locator('#play:enabled').waitFor()
  assert.equal(await page.textContent('#chooseWeapon b'),picked)
  await page.fill('#name', name)
  await page.tap('#play')
  await page.locator('#rooms').waitFor()
  assert.equal(await page.textContent('#rooms .weapon-choice b'),picked)
  return page
}
const has = (page,id,value) => page.waitForFunction(([id,value])=>
  document.getElementById(id).textContent === String(value), [id,value])
async function ready(page,solo=false) {
  if (!solo) {
    await page.locator('.status.active').nth(1).waitFor()
    await page.tap('#setup')
  }
  await page.check('#safe')
  await page.tap('#continue')
  await page.tap(solo && camera ? '#useCamera' : '#useArena')
  await page.tap('#readyUp')
  await page.locator('#fire:enabled').waitFor()
  if (solo && camera) {
    await page.waitForFunction(()=>{
      const feed = document.querySelector('#feed')
      return !feed.hidden && feed.videoWidth && feed.srcObject?.active
    })
    console.log('Survival camera feed active behind the drone scene.')
  }
}
async function quit(page) {
  await page.tap('#pause')
  await page.tap('#quit')
  await page.locator('#rooms').waitFor()
}
try {
  if (!url) {
    server = createGameServer({env:{}})
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    url = 'http://127.0.0.1:'+server.address().port
  }
  browser = process.env.WEBKIT ? await webkit.launch() : await chromium.launch({
    executablePath:process.env.CHROME_PATH,
    args:[process.env.NO_WEBGL ? '--disable-webgl' : '--enable-unsafe-swiftshader','--disable-renderer-backgrounding',
      '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']
  })
  const host = await phone('Sky','carbine'), guest = await phone('Jet','heavy')
  await host.check('#modeArena')
  await host.tap('#create')
  await host.locator('#lobby').waitFor()
  await guest.fill('#code',await host.textContent('#roomCode'))
  await guest.tap('#join button')
  await Promise.all([ready(host),ready(guest)])
  await has(host,'capacity',24)
  await has(guest,'capacity',6)
  await screenshot(host,'carbine')
  await screenshot(guest,'heavy')
  for (const [shooter,target,damage,ammo] of [[host,guest,6,23],[guest,host,20,5]]) {
    await shooter.tap('#fire')
    await has(shooter,'ammo',ammo)
    await has(shooter,'hitMark','−'+damage)
    await has(target,'feedback','−'+damage)
    await has(target,'hp',100-damage)
    await has(shooter,'enemyHp',100-damage)
  }
  console.log('Weapon previews, persistent selection, different magazine capacities and damage confirmed in both directions.')
  await quit(host)
  await guest.locator('#lobby').waitFor()
  await guest.tap('#lobby [data-leave]')
  await host.tap('#rooms .weapon-choice')
  await host.tap('[data-weapon=pistol]')
  await host.check('#modeSolo')
  await host.tap('#create')
  await host.tap('#safety [data-back]')
  await host.locator('#rooms').waitFor()
  await host.tap('#create')
  await ready(host,true)
  await host.locator('#reticle.locked').waitFor()
  await has(host,'capacity',12)
  await screenshot(host,'survival')
  const orient = async (alpha,beta=90) => host.evaluate(([alpha,beta])=>{
    const event = new Event('deviceorientation')
    Object.assign(event,{alpha,beta,gamma:0})
    window.dispatchEvent(event)
  },[alpha,beta])
  await orient(0)
  await orient(180)
  await host.locator('#direction').waitFor()
  assert.ok(!await host.isVisible('#reticle.locked'))
  await orient(328.5,98.6)
  await host.locator('#reticle.locked').waitFor()
  await orient(0)
  await host.waitForTimeout(410)
  await host.locator('#waveAlert.danger').waitFor()
  await screenshot(host,'incoming')
  await host.keyboard.down('c')
  await host.locator('#game.covered').waitFor()
  await host.locator('[data-drone].charging').waitFor({state:'detached'})
  await host.keyboard.up('c')
  assert.equal(await host.textContent('#hp'),'100')
  await has(host,'hp',92)
  await has(host,'feedback','−8')
  await quit(host)
  assert.deepEqual(errors,[])
  console.log('Solo setup exit, simulated turning, direction arrow, incoming warning, cover and drone damage passed.')
} catch(error) {
  console.error(errors)
  throw error
} finally {
  await browser?.close()
  if (server) await new Promise(resolve=>server.close(resolve))
}
