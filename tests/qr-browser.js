// node tests/qr-browser.js tests a local server unless BASE_URL is set.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
import { chromium } from 'playwright'
import { createGameServer } from '../server/index.js'

let browser, server, url = process.env.BASE_URL
const team = process.env.TEAM_MODE
if (team) assert.ok(['coop','zombies'].includes(team))
const errors = []

function decode(png, label) {
  const { data, width, height } = PNG.sync.read(png)
  const code = jsQR(new Uint8ClampedArray(data), width, height)
  assert.ok(code, 'Could not scan ' + label)
  return code.data
}

async function scan(page, button) {
  await page.tap(button)
  const dialog = page.locator('#qrDialog')
  await dialog.waitFor()
  const canvas = dialog.locator('canvas#roomQr')
  await canvas.waitFor()
  // Decode the rendered pixels, including CSS and mobile scaling.
  const link = decode(await canvas.screenshot({animations: 'disabled'}), button)
  await dialog.locator('#closeQr').tap()
  await dialog.waitFor({state: 'hidden'})
  return link
}

async function phone(address, name, width, height, checkPlayQr = false) {
  const context = await browser.newContext({
    permissions:team ? ['camera','accelerometer','magnetometer','gyroscope'] : [],
    viewport: process.env.LANDSCAPE ? {width:height,height:width} : {width,height}, deviceScaleFactor: 2, hasTouch: true, isMobile: true
  })
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(name + ': ' + error.message))
  await page.goto(address, {timeout: 60_000})
  if (checkPlayQr) assert.equal(await scan(page, '#showPlayQr'), new URL(page.url()).origin + '/')
  await page.fill('#name', name)
  await page.tap('#play')
  return page
}

async function playTogether(host,guest) {
  const both = fn => Promise.all([fn(host),fn(guest)])
  await both(async page => {
    assert.equal(await page.textContent('#lobbyTitle'),team==='coop' ? 'Drone co-op' : 'Zombie survival')
    for (const step of ['setup','safe','continue',page === host ? 'useArena' : 'useCamera','readyUp']) await page.tap('#'+step)
    await page.locator('#fire:enabled').waitFor()
    assert.equal(await page.textContent('#allyName'),page===host ? 'Jet' : 'Nova')
    assert.equal(await page.textContent('#allyHp'),'100')
  })
  const cameraLive = () => guest.waitForFunction(() => {
    const feed = document.querySelector('#feed')
    return !feed.hidden && feed.videoWidth > 0 && feed.srcObject?.active
  })
  await cameraLive()
  await host.locator('#reticle.locked').waitFor()
  await host.tap('#fire')
  await host.waitForFunction(()=>document.querySelector('#ammo').textContent==='11')
  await guest.tap('#fire')
  await both(page=>page.waitForFunction(()=>document.querySelector('#score').textContent==='1 kill'))
  await guest.context().setOffline(true)
  await host.locator('#paused').waitFor()
  // An attack can land before the server detects a lost connection. Check
  // both HP values against the paused game, including any pre-pause damage.
  const hostHP = await host.textContent('#hp')
  const guestHP = await host.textContent('#allyHp')
  await guest.context().setOffline(false)
  await both(async page => {
    await page.locator('#counting').waitFor()
    assert.equal(await page.textContent('#hp'),page === host ? hostHP : guestHP)
    assert.equal(await page.textContent('#allyHp'),page === host ? guestHP : hostHP)
    await page.locator('#fire:enabled').waitFor()
    assert.equal(await page.textContent('#ammo'),'11')
    assert.equal(await page.textContent('#score'),'1 kill')
    assert.equal(await page.textContent('#round'),'Wave 1')
  })
  await cameraLive()
  await guest.tap('#pause')
  await guest.tap('#quit')
  console.log(team+' QR invite, simulated camera, joint hit, offline pause and socket recovery passed.')
}

try {
  const play = await readFile(new URL('../docs/play.png', import.meta.url))
  assert.equal(new URL(decode(play, 'docs/play.png')).href, 'https://rift-rush-ar.vercel.app/')
  if (!url) {
    server = createGameServer({env: {}})
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    url = 'http://127.0.0.1:' + server.address().port
  }
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
      '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']
  })
  const host = await phone(url, 'Nova', 390, 844, true)
  if (team) {
    await host.check(team === 'coop' ? '#modeCoop' : '#modeZombies')
    await host.selectOption('#maxPlayers', '2')
  }
  await host.tap('#create')
  await host.locator('#roomCode').waitFor()
  const code = (await host.textContent('#roomCode')).trim()
  assert.match(code, /^[A-Z0-9]{6}$/)
  const invite = await scan(host, '#showQr')
  assert.equal(invite, new URL(host.url()).origin + '/?room=' + code)

  await host.tap('#showQr')
  await host.locator('#qrDialog').waitFor()
  const guest = await phone(invite, 'Jet', 414, 854)
  await host.locator('#qrDialog').waitFor({state: 'hidden'})
  for (const page of [host, guest]) {
    await page.locator('#roomCode').waitFor()
    assert.equal((await page.textContent('#roomCode')).trim(), code)
    await page.waitForFunction(() => document.querySelectorAll('#lobby .status.active').length === 2)
    assert.deepEqual(await page.locator('#lobby .status').allTextContents(), ['Connected', 'Connected'])
  }
  if (team) await playTogether(host,guest)
  else await guest.tap('#lobby [data-leave]')
  await guest.locator('#rooms').waitFor()
  await host.waitForFunction(() => document.querySelectorAll('#lobby .status.active').length === 1)
  await host.tap('#lobby [data-leave]')
  await host.locator('#rooms').waitFor()
  assert.deepEqual(errors, [])
  console.log('Public QR, mobile lobby QR, dialog close, two-player invite and cleanup passed.')
} finally {
  await browser?.close()
  if (server) await new Promise(resolve => server.close(resolve))
}
