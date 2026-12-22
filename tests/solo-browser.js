// node tests/solo-browser.js uses a local server unless BASE_URL is set.
import assert from 'node:assert/strict'
import { swipeAim } from './pad.js'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'
import { createGameServer } from '../server/index.js'

let browser, server, page, url = process.env.BASE_URL
let clockOffset = 0
const errors = []
const visible = selector => page.locator(selector).waitFor()
const number = async selector => Number(await page.textContent(selector))
const reaches = (selector, n) => page.waitForFunction(([selector, n]) =>
  Number(document.querySelector(selector).textContent) === n, [selector, n])

async function firstWave() {
  await visible('#game.solo-mode')
  await visible('#fire:enabled')
  await page.locator('#droneHud [data-drone]:visible').first().waitFor()
  assert.equal(await page.textContent('#round'), 'Wave 1')
  assert.match(await page.textContent('#score'), /^0 kills$/i)
  assert.equal(await number('#hp'), 100)
  assert.equal(await number('#capacity'), 6)
  assert.equal(await number('#ammo'), 6)
}

// Follow the closest visible target with real drag input. If the remaining
// drone is outside the lens, sweep right until its marker enters the view.
async function aim() {
  const {x, y, width, height} = await page.locator('#touch').boundingBox()
  const cx = x + width / 2, cy = y + height / 2
  for (let i = 0; i < 15; i++) {
    if (await page.isVisible('#reticle.locked')) return
    const markers = await page.locator('#droneHud [data-drone]:visible').evaluateAll((nodes, [cx, cy]) =>
      nodes.map(node => {
        const rect = node.getBoundingClientRect()
        const dx = rect.x + rect.width / 2 - cx, dy = rect.y + rect.height / 2 - cy
        return {dx, dy, distance: Math.hypot(dx, dy)}
      }).sort((a,b) => a.distance - b.distance), [cx, cy])
    const {dx, dy} = markers[0] ?? {dx: width * .25, dy: 0}
    await swipeAim(page,dx,dy)
    await delay(60)
  }
  throw new Error('Could not center a drone using the visible HUD')
}

async function clearWave() {
  for (let kills = 1; kills <= 2; kills++) {
    await aim()
    await page.tap('#fire')
    await reaches('#ammo', 6 - kills)
    await page.waitForFunction(n => parseInt(document.querySelector('#score').textContent, 10) === n, kills)
    if (kills === 1) await delay(600) // Titan H6 cooldown
  }
  await page.waitForFunction(() => document.querySelector('#round').textContent === 'Wave 2')
  assert.match(await page.textContent('#score'), /^2 kills$/i)
}

try {
  if (!url) {
    server = createGameServer({env: {}, now: () => performance.now() + clockOffset})
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    url = 'http://127.0.0.1:' + server.address().port
  }
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding']
  })
  page = await browser.newPage({viewport: {width: 844, height: 390}, hasTouch: true, isMobile: true})
  page.setDefaultTimeout(15_000)
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(url)
  await visible('#signin')
  await page.tap('#chooseWeapon')
  await visible('#armory')
  for (const id of ['pistol', 'carbine', 'heavy']) {
    const option = page.locator('#armory button[data-weapon="' + id + '"]')
    await option.waitFor()
    const drawn = await option.locator('canvas').evaluate(canvas =>
      canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some((v, i) => i % 4 === 3 && v > 0))
    assert.ok(drawn, id + ' preview must be drawn')
  }
  await page.tap('button[data-weapon="carbine"]')
  assert.equal(await page.textContent('#chooseWeapon b'), 'Arc C24')
  await page.tap('#chooseWeapon')
  await page.tap('button[data-weapon="heavy"]')
  await page.locator('#armory').waitFor({state: 'hidden'})
  assert.equal(await page.textContent('#chooseWeapon b'), 'Titan H6')
  await page.fill('#name', 'Nova')
  await page.tap('#play')
  await page.check('#modeSolo')
  await page.tap('#create')
  await visible('#safety')
  assert.ok(await page.isDisabled('#continue'))
  await page.check('#safe')
  for (const id of ['continue', 'useArena', 'readyUp']) await page.tap('#' + id)
  await firstWave()
  await clearWave()
  console.log('Heavy weapon, solo safety check, drag targeting and wave 2 passed.')

  await page.tap('#reload')
  await visible('#game.reloading')
  assert.ok(await page.isDisabled('#fire'))
  await reaches('#ammo', 6)
  await visible('#fire:enabled')
  // Speed up only the idle portion on the local server. All damage and
  // elimination still come from the regular server simulation.
  const clock = server && setInterval(() => { clockOffset += 400 }, 75)
  try {
    await page.waitForFunction(() => {
      const hp = Number(document.querySelector('#hp').textContent)
      return hp > 0 && hp < 100
    })
    await page.locator('#result').waitFor({timeout: 60_000})
  } finally {
    clearInterval(clock)
  }
  assert.equal(await number('#hp'), 0)
  assert.ok(await page.isDisabled('#fire'))
  await page.tap('#again')
  await firstWave()
  await page.tap('#pause')
  await page.tap('#quit')
  await visible('#rooms')
  assert.deepEqual(errors, [])
  console.log('Reload, drone damage, elimination, restart and exit passed.')
} catch (error) {
  if (page) console.error(await page.locator('body').innerText({timeout: 1500}), errors)
  throw error
} finally {
  await browser?.close()
  if (server) await new Promise(resolve => server.close(resolve))
}
