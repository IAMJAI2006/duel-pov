// node tests/coop-browser.js tests both modes. BASE_URL targets a running site.
// SMOKE=1 stops after the first shared damage in wave 2.
import assert from 'node:assert/strict'
import { swipeAim } from './pad.js'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'
import { createGameServer } from '../server/index.js'

let browser, server, url = process.env.BASE_URL, offset = 0
const errors = []
const target = '#droneHud [data-drone]:visible'
const number = async (page, selector) => Number(await page.textContent(selector))
const reaches = (page, selector, n) => page.waitForFunction(([selector, n]) =>
  parseInt(document.querySelector(selector).textContent, 10) === n, [selector, n])

// Accelerate only unattended attacks on the private local server. Movement,
// weapon cooldowns, revive holds, and all hosted checks run in real time.
async function attacksUntil(check) {
  const timer = server && setInterval(() => { offset += 420 }, 70)
  try { await check() }
  finally { clearInterval(timer) }
}

async function phone(name, weapon, width, height) {
  const page = await browser.newPage({
    viewport: {width, height}, isMobile: true, hasTouch: true, deviceScaleFactor: 2
  })
  page.setDefaultTimeout(15_000)
  page.on('pageerror', error => errors.push(name + ': ' + error.message))
  await page.goto(url)
  await page.tap('#chooseWeapon')
  await page.tap('button[data-weapon="' + weapon + '"]')
  await page.fill('#name', name)
  await page.tap('#play')
  await page.locator('#rooms').waitFor()
  return page
}

async function setup(page) {
  await page.locator('#lobby .status.active').nth(1).waitFor()
  await page.tap('#setup')
  assert.ok(await page.isDisabled('#continue'))
  await page.check('#safe')
  for (const id of ['continue', 'useArena', 'readyUp']) await page.tap('#' + id)
}

async function ready(page, zombies, capacity) {
  await page.locator('#game.coop-mode').waitFor()
  assert.equal(await page.isVisible('#game.zombie-mode'), zombies)
  await page.locator(zombies ? '#zombieScene' : '#scene').waitFor()
  await page.locator('#fire:enabled').waitFor()
  await page.locator(target).nth(2).waitFor()
  assert.equal(await page.textContent('#round'), 'Wave 1')
  assert.equal(await page.textContent('#score'), '0 kills')
  assert.equal(await number(page, '#hp'), 100)
  assert.equal(await number(page, '#allyHp'), 100)
  assert.equal(await number(page, '#capacity'), capacity)
  assert.equal(await number(page, '#ammo'), capacity)
}

// Aim with the projected enemy markers and real pointer drags.
async function shoot(page) {
  for (let i = 0; i < 6 && !await page.isVisible('#reticle.locked'); i++) {
    const {x, y, width, height} = await page.locator(target).first().boundingBox()
    const {width: w, height: h} = page.viewportSize()
    await swipeAim(page,x + width/2 - w/2, y + height/2 - h/2)
    await delay(60)
  }
  await page.locator('#reticle.locked').waitFor()
  const ammo = await number(page, '#ammo')
  await page.tap('#fire')
  await reaches(page, '#ammo', ammo - 1)
}

async function hold(page, selector, check) {
  await page.locator(selector + ':enabled').waitFor()
  const b = await page.locator(selector).boundingBox()
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await page.mouse.down()
  try { await check() }
  finally { await page.mouse.up() }
}

async function rescue(host, guest) {
  await hold(guest, '#cover', async () => {
    await guest.locator('#game.covered').waitFor()
    await attacksUntil(() => host.waitForFunction(() => Number(document.querySelector('#hp').textContent) < 100))
    const hp = await number(host, '#hp')
    assert.ok(hp > 0 && hp < 100)
    await reaches(guest, '#allyHp', hp)
    if (process.env.SMOKE === '1') return
    await attacksUntil(() => host.locator('#downed').waitFor({timeout: 90_000}))
    await reaches(guest, '#allyHp', 0)
    assert.equal(await number(host, '#hp'), 0)
    assert.equal(await number(guest, '#hp'), 100)
    assert.equal(await number(host, '#allyHp'), 100)
    assert.ok(await host.isDisabled('#fire'))
  })
  if (process.env.SMOKE === '1') return
  await hold(guest, '#revive', async () => {
    await delay(500)
    assert.ok(await guest.isDisabled('#fire'))
    assert.equal(await number(host, '#hp'), 0, 'Reviving requires a sustained hold')
    await Promise.all([reaches(host, '#hp', 40), reaches(guest, '#allyHp', 40)])
  })
  await host.locator('#downed').waitFor({state: 'hidden'})
  await host.locator('#fire:enabled').waitFor()
}

async function play(zombies) {
  const mode = zombies ? 'zombies' : 'coop'
  const [host, guest] = await Promise.all([
    phone('Nova', 'pistol', 844, 390), phone('Jet', 'heavy', 812, 375)
  ])
  const both = fn => Promise.all([host, guest].map(fn))
  const checkRound = () => Promise.all([ready(host, zombies, 12), ready(guest, zombies, 6)])
  try {
    await host.check(zombies ? '#modeZombies' : '#modeCoop')
    await host.selectOption('#maxPlayers', '2')
    await host.tap('#create')
    await host.locator('#roomCode').waitFor()
    await guest.fill('#code', (await host.textContent('#roomCode')).trim())
    await guest.tap('#join button')
    await both(setup)
    await checkRound()
    await delay(400)
    await host.screenshot({path: 'test-results/' + mode + '.png'})

    // Both pilots contribute. A 20 HP target takes two pistol pulses or one heavy shot.
    for (const [i, shooter] of [host, guest, host].entries()) {
      await shoot(shooter)
      if (shooter === host) {
        await delay(350)
        await shoot(host)
      }
      await both(page => reaches(page, '#score', i + 1))
    }
    await both(page => page.waitForFunction(() => document.querySelector('#round').textContent === 'Wave 2'))
    assert.equal(await number(host, '#ammo'), 8)
    assert.equal(await number(guest, '#ammo'), 5)
    console.log(mode, 'mixed weapons and synchronized kills passed. Wave 2 started.')
    await rescue(host, guest)
    if (process.env.SMOKE !== '1') {
      await attacksUntil(() => both(page => page.locator('#result').waitFor({timeout: 90_000})))
      await both(async page => {
        assert.equal(await number(page, '#hp'), 0)
        assert.ok(await page.isDisabled('#fire'))
        await page.tap('#again')
      })
      await checkRound()
      console.log(mode, 'cover, downed state, revive, team elimination and rematch passed.')
    }
    await host.tap('#pause')
    await host.tap('#quit')
    await guest.tap('#lobby [data-leave]')
    await both(page => page.locator('#rooms').waitFor())
    assert.deepEqual(errors, [])
    console.log(mode, 'shared HP and exit passed.')
  } catch (error) {
    await both(async page => console.error(mode, await page.locator('body').innerText(), errors))
    throw error
  } finally {
    await both(page => page.close())
  }
}

try {
  await mkdir('test-results', {recursive: true})
  if (!url) {
    server = createGameServer({env: {}, now: () => performance.now() + offset})
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    url = 'http://127.0.0.1:' + server.address().port
  }
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding']
  })
  const mode = process.env.TEAM_MODE
  if (mode) assert.ok(['coop','zombies'].includes(mode))
  if (!mode || mode === 'coop') await play(false)
  if (!mode || mode === 'zombies') await play(true)
} finally {
  await browser?.close()
  if (server) await new Promise(resolve => server.close(resolve))
}
