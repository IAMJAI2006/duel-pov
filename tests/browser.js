// npm run test:browser. Exercises the real WebSocket server and two independent tabs.
// SCREENSHOTS=/path/to/dir saves key views. CHROME_PATH selects a Chromium executable.
import assert from 'node:assert/strict'
import { swipeAim } from './pad.js'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'
import { createGameServer } from '../server/index.js'
import { SHOT_INTERVAL_MS } from '../server/combat.js'

const { SCREENSHOTS, CHROME_PATH } = process.env
const errors = []
const sockets = new WeakMap()
let browser, host, guest

async function phone(name, width, height) {
  const context = await browser.newContext({
    viewport: { width, height }, hasTouch: true, isMobile: true, permissions: ['camera','accelerometer','gyroscope','magnetometer']
  })
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  page.on('pageerror', error => errors.push(name + ': ' + (error.stack || error.message)))
  page.on('console', msg => {
    if (msg.type() === 'error' || msg.text().includes('Camera request failed')) console.log(msg.text())
  })
  page.on('websocket', socket => sockets.set(page, socket))
  return page
}

async function capture(page, name) {
  if (SCREENSHOTS && page) {
    await page.screenshot({ path: join(SCREENSHOTS, name + '.png'), timeout: 5000 })
  }
}

async function login(page, url, name) {
  await page.goto(url)
  await page.fill('#name', name)
  await page.tap('#play')
}

async function connected(page) {
  await page.locator('#lobby').waitFor()
  await page.waitForFunction(() =>
    [...document.querySelectorAll('#lobby .status')].filter(s => /\bconnected\b/i.test(s.textContent)).length === 2)
  const names = await page.locator('#lobby .player strong').allTextContents()
  assert.ok(names.some(n => n.includes('Nova')) && names.some(n => n.includes('Jet')))
}

async function liveVideo(page, selector) {
  await page.locator(selector).waitFor()
  await page.waitForFunction(id => {
    const v = document.querySelector(id)
    return v.readyState >= 2 && v.videoWidth && v.srcObject?.getVideoTracks()[0]?.readyState === 'live'
  }, selector)
}

async function prepare(page, camera) {
  await page.tap('#setup')
  await page.locator('#safety').waitFor()
  assert.ok(await page.isDisabled('#continue'))
  await page.tap('#safe')
  assert.ok(await page.isChecked('#safe'))
  await page.tap('#continue')
  await page.tap(camera ? '#useCamera' : '#useArena')
  await page.locator('#ready').waitFor()
  if (camera) await liveVideo(page, '#preview')
}

async function playRound(page, number, expectedHP = 100) {
  await page.locator('#counting').waitFor()
  await page.locator('#counting').waitFor({ state: 'hidden' })
  await page.locator('#fire:enabled').waitFor()
  assert.ok((await page.textContent('#round')).includes(String(number)))
  assert.equal(await page.textContent('#hp'), String(expectedHP))
}

async function hold(page, selector, action) {
  await page.locator(selector).waitFor()
  const { x, y, width, height } = await page.locator(selector).boundingBox()
  await page.mouse.move(x + width / 2, y + height / 2)
  await page.mouse.down()
  try {
    await action()
  } finally {
    await page.mouse.up()
  }
}

async function aimByDrag(page, dx, dy) {
  const {width,height} = page.viewportSize()
  await swipeAim(page,dx*width,dy*width)
}

function rotate(page, beta) {
  return page.evaluate(beta => window.dispatchEvent(
    new DeviceOrientationEvent('deviceorientation',{alpha:0,beta,gamma:0})), beta)
}

// Wait for an actual shot confirmation. Merely observing unchanged HP would also
// pass if the Fire button never sent anything at all.
async function tapFire(expectedHit) {
  const [frame] = await Promise.all([
    sockets.get(host).waitForEvent('framereceived', {
      predicate: ({ payload }) => JSON.parse(payload).type === 'shot',
      timeout: 5000
    }),
    host.tap('#fire')
  ])
  assert.equal(JSON.parse(frame.payload).hit, expectedHit)
}

const server = createGameServer({ env: {} })
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port
try {
  if (SCREENSHOTS) await mkdir(SCREENSHOTS, { recursive: true })
  browser = await chromium.launch({
    executablePath: CHROME_PATH || undefined,
    args: [...(process.env.NO_WEBGL ? ['--disable-webgl'] : []), '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding', '--enable-unsafe-swiftshader']
  })
  host = await phone('Nova', 390, 844)
  guest = await phone('Jet', 375, 812)
  const both = (fn, ...args) => Promise.all([host, guest].map(page => fn(page, ...args)))
  const bothTap = selector => both(page => page.tap(selector))

  await login(host, base, 'Nova')
  await host.tap('#modeArena')
  await host.tap('#create')
  await host.locator('#roomCode').waitFor()
  const code = (await host.textContent('#roomCode')).trim()
  assert.match(code, /^[A-Z2-9]{6}$/)
  await login(guest, base + '/?room=' + code, 'Jet')
  await both(connected)
  await capture(host, '01-lobby')
  await host.reload()
  await both(connected)
  assert.equal(await host.textContent('#roomCode'), code)
  console.log('Guest login, invite join, both connected and session recovery passed.')

  await Promise.all([prepare(host, false), prepare(guest, true)])
  await rotate(guest,90)
  await capture(guest, '02-preview')
  await bothTap('#readyUp')
  await both(playRound, 1)
  await liveVideo(guest, '#feed')
  await host.locator('#enemy').waitFor()
  await capture(host, '03-arena')
  await capture(guest, '04-camera')
  console.log('Safety checks, virtual arena, simulated camera and countdown passed.')

  await hold(guest, '#cover', async () => {
    await host.locator('#enemy').waitFor({ state: 'hidden' })
    await tapFire(false)
    assert.equal(await guest.textContent('#hp'), '100')
    await capture(guest, '05-cover')
  })
  await host.locator('#enemy').waitFor()
  await rotate(guest,55)
  await host.locator('#enemy').waitFor({state:'hidden'})
  await guest.locator('#coverMessage').waitFor()
  await rotate(guest,90)
  await host.locator('#enemy').waitFor()
  await aimByDrag(host,.24,0)
  await delay(SHOT_INTERVAL_MS + 40)
  await tapFire(false)
  await host.tap('#recenter')
  await delay(SHOT_INTERVAL_MS + 30)
  await Promise.all([
    guest.waitForFunction(() => /[-−]\s*10/.test(document.querySelector('#feedback').textContent)),
    tapFire(true)
  ])
  assert.equal(await guest.textContent('#hp'), '90')
  await host.waitForFunction(() => document.querySelector('#enemyHp').textContent.includes('90'))
  await capture(guest, '06-damage')
  await host.keyboard.down('Space')
  try {
    const waitForHP = hp => guest.waitForFunction(hp => +document.querySelector('#hp').textContent === hp,hp)
    await waitForHP(70)
    await aimByDrag(host,0,-.17)
    await waitForHP(40)
    await aimByDrag(host,0,.31)
    await guest.locator('#low').waitFor()
    await waitForHP(10)
    await aimByDrag(host,0,-.18)
    await both(page => page.locator('#result').waitFor())
  } finally {
    await host.keyboard.up('Space')
  }
  assert.equal(await guest.textContent('#outcome'), 'You were eliminated')
  assert.equal(await guest.textContent('#hp'), '0')
  assert.ok(await guest.isDisabled('#fire'))
  assert.ok((await host.textContent('.podium > div:first-child')).includes('Nova'))
  await capture(guest, '07-eliminated')
  await capture(host, '08-winner')
  console.log('Cover, confirmed miss, damage feedback, synchronized HP and elimination passed.')

  await bothTap('#again')
  await both(playRound, 2)
  await tapFire(true)
  await guest.waitForFunction(() => document.querySelector('#hp').textContent === '90')
  await guest.context().setOffline(true)
  await host.locator('#paused').waitFor()
  await guest.context().setOffline(false)
  await Promise.all([playRound(host,2),playRound(guest,2,90)])
  assert.match(await host.textContent('#score'), /1.*0/)
  await liveVideo(guest,'#feed')
  console.log('Automatic socket reconnect preserved camera, score and health.')
  await hold(guest, '#right',async () => {
    await host.waitForFunction(() => document.querySelector('#enemy').getBoundingClientRect().right < innerWidth/2)
    await tapFire(false)
  })
  await host.reload()
  await Promise.all([playRound(host,2),playRound(guest,2,90)])
  console.log('Motion cover, drag tracking, strafing, and live round reconnection passed.')
  await host.tap('#pause')
  await guest.locator('#paused').waitFor()
  await host.tap('#done')
  await Promise.all([playRound(host,2),playRound(guest,2,90)])
  await host.tap('#pause')
  await host.tap('#quit')
  await guest.locator('#lobby').waitFor()
  await host.fill('#code', code)
  await host.tap('#join button')
  await both(connected)
  await bothTap('#lobby [data-leave]')
  await both(page => page.locator('#rooms').waitFor())
  assert.deepEqual(errors, [])
  console.log('Rematch, pause, resume, manual code join and leaving passed. No page errors.')
} catch (error) {
  if (errors.length) console.error(errors)
  await Promise.allSettled([capture(host, 'failed-host'), capture(guest, 'failed-guest')])
  throw error
} finally {
  await browser?.close()
  await new Promise(resolve => server.close(resolve))
}
