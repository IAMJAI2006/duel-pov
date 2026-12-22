// node tests/viewport.js — exercise mobile browser bars without a camera.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { chromium, webkit } from 'playwright'
import { createGameServer } from '../server/index.js'

let browser, server, url = process.env.BASE_URL
const errors = []

async function phone(name, width, height, address) {
  const page = await browser.newPage({viewport: {width, height}, isMobile: true, hasTouch: true})
  page.on('pageerror', err => errors.push(name + ': ' + err.message))
  await page.addInitScript(() => {
    // Keep the layout viewport fixed. Simulate a regular tab whose visible
    // rectangle shrinks and moves as the browser's top and bottom bars appear.
    Object.defineProperty(document, 'fullscreenEnabled', {value: false})
    const vv = window.visualViewport
    let top = 0, height = vv.height
    Object.defineProperties(vv, {
      offsetTop: {get: () => top},
      height: {get: () => height}
    })
    window.setBars = (offset, size) => {
      const resized = height !== size, moved = top !== offset
      top = offset
      height = size
      if (resized) vv.dispatchEvent(new Event('resize'))
      if (moved) vv.dispatchEvent(new Event('scroll'))
    }
  })
  await page.goto(address)
  if (name === 'Nova') {
    const manifestURL = await page.locator('link[rel=manifest]').getAttribute('href')
    const response = await page.request.get(new URL(manifestURL, address).href)
    assert.ok(response.ok())
    const app = await response.json()
    assert.equal(app.display,'standalone')
    assert.equal(app.orientation,'landscape')
    assert.equal(app.start_url,'/')
    assert.equal(await page.locator('meta[name=apple-mobile-web-app-capable]').getAttribute('content'),'yes')
    const icon = await page.locator('link[rel=apple-touch-icon]').getAttribute('href')
    for (const path of [icon,...app.icons.map(i=>i.src)]) {
      const file = await page.request.get(new URL(path,address).href)
      assert.equal(file.headers()['content-type'],'image/png')
      assert.ok((await file.body()).length>1024)
    }
  }
  await page.fill('#name', name)
  await page.tap('#play')
  return page
}

async function check(page) {
  await page.locator('#lobby .status.active').nth(1).waitFor()
  await page.tap('#setup')
  await page.check('#safe')
  for (const id of ['continue', 'useArena', 'readyUp']) await page.tap('#' + id)
  await page.locator('#fire:enabled').waitFor()
  const {width, height} = page.viewportSize()
  // Third case changes only offsetTop, so only a scroll event fires.
  for (const [top, visible] of [[0, height], [48, height - 106], [24, height - 106], [0, height - 48], [0, height]]) {
    await page.evaluate(([y, h]) => window.setBars(y, h), [top, visible])
    await page.waitForFunction(() => {
      const r = document.querySelector('#game').getBoundingClientRect()
      return Math.abs(r.top - visualViewport.offsetTop) < 1 && Math.abs(r.height - visualViewport.height) < 1
    }, null, {timeout: 5000})
    const controls = []
    for (const selector of ['#game', '#hud', '#pause', '#fire', '#cover', '#reload', '#recenter']) {
      const node = page.locator(selector)
      const b = await node.boundingBox()
      assert.ok(b && b.width > 0 && b.height > 0 && b.x >= -1 && b.x + b.width <= width + 1 &&
        b.y >= top - 1 && b.y + b.height <= top + visible + 1,
        selector + ' outside ' + JSON.stringify({width, top, visible, box: b}))
      if (!['#game','#hud'].includes(selector)) {
        for (const [other,a] of controls) {
          assert.ok(a.x+a.width<=b.x || b.x+b.width<=a.x || a.y+a.height<=b.y || b.y+b.height<=a.y,
            selector+' overlaps '+other+' at '+width+'×'+visible)
        }
        controls.push([selector,b])
      }
      if (selector !== '#hud') {
        assert.match(await node.evaluate(el => getComputedStyle(el).touchAction), /^(none|manipulation)$/)
      }
    }
  }
  const tap = async selector => {
    const r=await page.locator(selector).boundingBox()
    const point=[Math.round(r.x+r.width/2), Math.round(r.y+r.height/2)]
    await page.touchscreen.tap(...point)
    await page.touchscreen.tap(...point)
  }
  await tap('#touch')
  await tap('#fire')
  await page.waitForTimeout(450)
  assert.equal(await page.locator('#fire.pressed').count(),0,'Fire must release after rapid taps')
  assert.equal(await page.evaluate(() => visualViewport.scale), 1)
}

try {
  if (!url) {
    server = createGameServer({env: {}})
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    url = 'http://127.0.0.1:' + server.address().port
  }
  browser = process.env.WEBKIT ? await webkit.launch() : await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding']
  })
  const host = await phone('Nova', 844, 390, url)
  await host.check('#modeArena')
  await host.tap('#create')
  await host.locator('#roomCode').waitFor()
  const code = (await host.textContent('#roomCode')).trim()
  const guest = await phone('Jet', 667, 375, new URL('/?room=' + code, url).href)
  await Promise.all([check(host), check(guest)])
  for (const page of [host,guest]) {
    await page.waitForFunction(()=>Number(document.querySelector('#hp').textContent)<100,null,{timeout:6000})
  }
  console.log('Home Screen metadata, app icons, two-way damage and control release passed.')
  await host.keyboard.press('r')
  await host.locator('#game.reloading').waitFor({timeout:3000})
  assert.ok(await host.isDisabled('#fire'))
  await host.waitForFunction(()=>document.querySelector('#ammo').textContent==='12',null,{timeout:6000})
  await host.tap('#pause')
  await host.tap('#quit')
  await guest.tap('#lobby [data-leave]')
  assert.deepEqual(errors, [])
  console.log('Landscape game, HUD, controls and double taps passed with changing browser bars.')
} finally {
  await browser?.close()
  if (server) await new Promise(resolve => server.close(resolve))
}
