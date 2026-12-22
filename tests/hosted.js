// BASE_URL=https://your-host.example CHROME_PATH=/path/to/chromium node tests/hosted.js
// No local server, preloaded session, or transport-specific test hooks.
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'

const { BASE_URL, CHROME_PATH } = process.env
if (!BASE_URL) throw new Error('Set BASE_URL to the public HTTPS game URL.')
const base = new URL(BASE_URL)
const browser = await chromium.launch({
  executablePath: CHROME_PATH || undefined,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    ...(process.env.NO_WEBGL ? ['--disable-webgl'] : [])]
})

const errors = []
const phones = []
async function phone(name, width, height) {
  const context = await browser.newContext({
    viewport: { width, height }, isMobile: true, hasTouch: true,
    permissions: ['camera', 'accelerometer', 'gyroscope', 'magnetometer']
  })
  const page = await context.newPage()
  phones.push(page)
  page.setDefaultTimeout(30_000)
  page.on('pageerror', err => {
    errors.push(name + ': ' + err.message)
    console.error(name, err.message)
  })
  page.on('response', res => {
    if (res.status() >= 400) console.warn(name, res.status(), new URL(res.url()).pathname)
  })
  page.on('requestfailed', req => {
    const reason = req.failure()?.errorText
    if (reason !== 'net::ERR_ABORTED') console.warn(name, reason, new URL(req.url()).pathname)
  })
  page.on('console', msg => {
    if (msg.type() === 'error' || msg.text().includes('Camera request failed')) console.warn(name, msg.text())
  })
  const res = await page.goto(base.href, { waitUntil: 'domcontentloaded', timeout: 60_000 })
  assert.ok(res.ok(), name + ': HTTP ' + res.status())
  await page.fill('#name', name)
  await page.tap('#play')
  await page.locator('#rooms').waitFor()
  return page
}

const both = fn => Promise.all(phones.map(fn))
const visible = (page, selector) => page.locator(selector).waitFor()
const textIs = (page, selector, value) => page.waitForFunction(
  ([id, text]) => document.querySelector(id)?.textContent.trim() === text,
  [selector, String(value)]
)

async function video(page, id) {
  await visible(page, id)
  await page.waitForFunction(id => {
    const v = document.querySelector(id)
    return v.videoWidth && v.readyState >= 2 && v.srcObject?.getVideoTracks()[0]?.readyState === 'live'
  }, id)
}

async function setup(page, camera) {
  await page.tap('#setup')
  await visible(page, '#safety')
  assert.ok(await page.isDisabled('#continue'))
  await page.tap('#safe')
  await page.tap('#continue')
  await page.tap(camera ? '#useCamera' : '#useArena')
  await visible(page, '#ready')
  if (camera) await video(page, '#preview')
}

async function start(round) {
  await both(page => page.tap(round === 1 ? '#readyUp' : '#again'))
  await both(async page => {
    await textIs(page, '#round', 'Round ' + round)
    await visible(page, '#fire:enabled')
    await visible(page, '#enemy')
    await textIs(page, '#hp', 100)
  })
  console.log('Round', round, 'active on both phones.')
}

async function dragAim(page, deltaY) {
  const { width, height } = page.viewportSize()
  await page.mouse.move(width / 2, height / 2)
  await page.mouse.down()
  await page.mouse.move(width / 2, height / 2 - width * deltaY, { steps: 5 })
  await page.mouse.up()
}

try {
  console.log('Testing', base.origin, 'with independent mobile sessions.')
  const [host, guest] = await Promise.all([phone('Nova', 390, 844), phone('Jet', 375, 812)])
  await host.tap('#modeArena')
  await host.tap('#create')
  await visible(host, '#roomCode')
  const code = (await host.textContent('#roomCode')).trim()
  assert.match(code, /^[A-Z2-9]{6}$/)
  await guest.fill('#code', code)
  await guest.tap('#join button')
  await both(async page => {
    await visible(page, '#lobby')
    await textIs(page, '#roomCode', code)
    await page.waitForFunction(() => document.querySelectorAll('#lobby .status.active').length === 2)
    const pilots = await page.locator('#lobby .player strong').allTextContents()
    assert.ok(pilots.some(n => n.includes('Nova')) && pilots.some(n => n.includes('Jet')))
  })
  console.log('Both guests joined the same private room.')
  await Promise.all([setup(host, false), setup(guest, true)])
  await start(1)
  await video(guest, '#feed')
  console.log('Virtual arena and simulated camera active.')

  const box = await guest.locator('#cover').boundingBox()
  await guest.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await guest.mouse.down()
  try {
    await visible(guest, '#game.covered #coverMessage')
    await textIs(host, '#coverMessage', 'Opponent in cover')
    await host.locator('#enemy').waitFor({ state: 'hidden' })
    assert.ok(await guest.isDisabled('#fire'))
    await host.tap('#fire')
    // A miss has no persistent HUD event. Keep cover up over multiple round trips.
    const latency = Number.parseInt(await host.textContent('#latency small')) || 300
    await delay(Math.max(1500, Math.min(8000, latency * 4)))
    assert.equal(await guest.textContent('#hp'), '100')
    assert.equal(await host.textContent('#enemyHp'), '100')
  } finally {
    await guest.mouse.up()
  }
  await both(page => visible(page, '#enemy'))
  console.log('Cover blocked damage. Firing at the visible drone.')

  // Wait for each accepted hit to reach both displays before firing the next shot.
  // These vertical drags follow the three server-controlled dodge heights.
  for (let hp = 100; hp > 0; hp -= 10) {
    if (hp === 70) await dragAim(host, -.17)
    if (hp === 40) await dragAim(host, .31)
    if (hp === 10) await dragAim(host, -.18)
    await delay(380) // server and local fire cooldown is 300 ms
    await host.tap('#fire')
    await Promise.all([textIs(guest, '#hp', hp - 10), textIs(host, '#enemyHp', hp - 10)])
    if (hp === 100) await textIs(guest, '#feedback', '−10')
    if (hp === 30) await visible(guest, '#low')
    console.log('Synchronized HP:', hp - 10)
  }
  await both(page => visible(page, '#result'))
  assert.equal(await host.textContent('#outcome'), 'You win!')
  assert.equal(await guest.textContent('#outcome'), 'You were eliminated')
  assert.ok(await guest.isDisabled('#fire'))
  await start(2)
  assert.match(await host.textContent('#score'), /1.*0/)
  await video(guest, '#feed')
  await host.tap('#pause')
  await visible(guest, '#paused')
  await host.tap('#quit')
  await visible(guest, '#lobby')
  await guest.tap('#lobby [data-leave]')
  await both(page => visible(page, '#rooms'))
  assert.deepEqual(errors, [])
  console.log('Hosted duel passed. Elimination, rematch, score, camera and room cleanup verified.')
} catch (error) {
  await Promise.allSettled(phones.map(async (page, index) => {
    const state = await page.evaluate(() => ({
      title: document.title,
      view: document.querySelector('#home')?.dataset.view,
      details: Object.fromEntries(['network', 'toast', 'cameraHint', 'lobbyHint', 'round',
        'hp', 'enemyHp', 'score', 'coverMessage', 'paused', 'outcome'].map(id =>
        [id, document.getElementById(id)?.innerText?.trim().slice(0, 140)]))
    }))
    console.error('Phone', index + 1, state)
  }))
  throw error
} finally {
  await browser.close()
}
