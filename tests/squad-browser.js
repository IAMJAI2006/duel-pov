// TEAM_MODE=coop or zombies selects one mode. Set BASE_URL to test a running
// site and WEBKIT=1 to use WebKit. Each phone uses a separate browser context.
import assert from 'node:assert/strict'
import { swipeAim } from './pad.js'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, webkit } from 'playwright'
import { createGameServer } from '../server/index.js'
import { WEAPONS } from '../public/js/weapons.js'

let server, browser, url = process.env.BASE_URL, offset = 0
const names = ['Nova', 'Jet', 'Lyra', 'Atlas', 'Vega', 'Juno', 'Echo', 'Orion', 'Spare']
const errors = []
const all = (pages, run) => Promise.all(pages.map(run))
const count = (page, selector, n) => page.waitForFunction(([selector,n]) =>
  document.querySelectorAll(selector).length === n, [selector,n])
const text = (page, selector, value) => page.waitForFunction(([selector,value]) =>
  document.querySelector(selector)?.textContent === value, [selector,String(value)])
const screenshot = (page, name) => page.screenshot({path: 'test-results/squad-' + name + '.png'})
const active = page => page.locator('#fire:enabled').waitFor()
const members = '#squad [data-player]'

async function phone(name, index) {
  const viewport = index === 0 ? {width:844,height:390} :
    index === 1 ? {width:390,height:844} : {width:640,height:index === 7 ? 284 : 360}
  const page = await browser.newPage({
    viewport, isMobile:true, hasTouch:true, deviceScaleFactor:index < 2 ? 2 : 1,
    reducedMotion:index < 2 ? 'no-preference' : 'reduce'
  })
  page.setDefaultTimeout(20_000)
  page.on('pageerror', error => errors.push(name + ': ' + error.message))
  await page.goto(url, {timeout:60_000})
  await page.fill('#name', name)
  if (index < 8) {
    await page.tap('#chooseWeapon')
    await page.tap('button[data-weapon="heavy"]')
  }
  await page.tap('#play')
  await page.locator('#rooms').waitFor()
  return page
}

async function join(page, code) {
  await page.fill('#code', code)
  await page.tap('#join button')
}

async function ready(page) {
  await page.tap('#setup')
  await page.check('#safe')
  for (const step of ['continue','useArena','readyUp']) await page.tap('#' + step)
}

async function lobby(phones, mode) {
  const [host, ...guests] = phones.slice(0, 8)
  const spare = phones[8]
  await host.check(mode === 'coop' ? '#modeCoop' : '#modeZombies')
  await host.locator('#maxPlayers').waitFor()
  assert.equal(await host.inputValue('#maxPlayers'), '8')
  assert.deepEqual(await host.locator('#maxPlayers option').evaluateAll(options =>
    options.map(option => Number(option.value))), [2,3,4,5,6,7,8])
  await host.tap('#create')
  await host.locator('#roomCode').waitFor()
  const code = (await host.textContent('#roomCode')).trim()
  await count(host, '#lobby .player', 1)
  await host.tap('#showQr')
  await host.locator('#qrDialog').waitFor()
  await join(guests[0], code)
  await count(host, '#lobby .status.active', 2)
  await text(host, '#qrCaption', code + ' · 2 / 8 joined')
  await all(guests.slice(1,6), page => join(page, code))
  await count(host, '#lobby .status.active', 7)
  await text(host, '#qrCaption', code + ' · 7 / 8 joined')
  assert.ok(await host.isVisible('#qrDialog'))
  await join(guests[6], code)
  await host.locator('#qrDialog').waitFor({state:'hidden'})
  await all([host,...guests], async page => {
    await count(page, '#lobby .status.active', 8)
    assert.equal(await page.locator('#lobby .player').count(), 8)
    assert.equal((await page.textContent('#roomCode')).trim(), code)
    assert.ok(!await page.isVisible('#showQr') || await page.isDisabled('#showQr'))
  })
  await join(spare, code)
  await spare.locator('#toast').filter({hasText:/full/i}).waitFor()
  assert.ok(await spare.isVisible('#rooms'))
  assert.ok(!await spare.isVisible('#lobby'))
  await screenshot(guests[0], mode + '-lobby')
  console.log(mode, 'eight connected, room full and ninth player rejected')
}

async function squad(page, players) {
  await count(page, members, players.length - 1)
  const rows = page.locator(members)
  const labels = await rows.allTextContents()
  const me = await page.textContent('#me')
  assert.ok(players.includes(me))
  for (const name of players) {
    assert.equal(labels.filter(row => row.includes(name)).length, name === me ? 0 : 1, name)
  }
}

async function press(page, selector) {
  const button = page.locator(selector + ':enabled')
  await button.waitFor()
  const rect = await button.boundingBox()
  await page.mouse.move(rect.x + rect.width/2, rect.y + rect.height/2)
  await page.mouse.down()
}

async function cover(page) {
  await press(page, '#cover')
  await page.locator('#game.covered').waitFor()
  assert.ok(await page.isDisabled('#fire'))
}

async function firstAttack(phones, mode) {
  const [host, guest] = phones
  await all(phones, active)
  await cover(host)
  await all(phones, async page => {
    await squad(page, names.slice(0,8))
    assert.equal(await page.isVisible('#game.zombie-mode'), mode === 'zombies')
    assert.equal(await page.textContent('#round'), 'Wave 1')
    assert.equal(await page.textContent('#score'), '0 kills')
    assert.equal(await page.textContent('#hp'), '100')
    await count(page, '#droneHud [data-drone]', 9)
  })
  await screenshot(guest, mode + '-portrait')
  // Host blocks the first strike. The second targets the next player to join.
  const hp = mode === 'coop' ? 84 : 82
  await text(guest, '#hp', hp)
  await all(phones.filter(page => page !== guest), page =>
    page.locator(members).filter({hasText:'Jet'}).locator('.mate-hp').filter({hasText:String(hp)}).waitFor({state:'attached'}))
  assert.equal(await host.textContent('#hp'), '100')
  await host.mouse.up()
  await active(host)
  await host.locator(members).nth(6).waitFor()
  await screenshot(host, mode)
  const compact = phones[7]
  if (await compact.isVisible('.squad-toggle')) {
    await compact.tap('.squad-toggle')
    await compact.locator(members).nth(6).waitFor()
    await screenshot(compact, mode + '-compact')
    await compact.tap('.squad-toggle')
  }
  console.log(mode, 'cover and synchronized teammate health passed')
}

// Sweep if no marker is visible, then drag the nearest enemy onto the reticle.
async function fire(page, direction) {
  const {width,height} = page.viewportSize()
  const x = width/2, y = height/2
  for (let i = 0; i < 14; i++) {
    if (await page.isVisible('#reticle.locked')) {
      await page.tap('#fire')
      return
    }
    const targets = await page.locator('#droneHud [data-drone]:visible').evaluateAll((nodes,[x,y]) =>
      nodes.map(node => {
        const rect = node.getBoundingClientRect()
        const dx = rect.x + rect.width/2 - x, dy = rect.y + rect.height/2 - y
        return {dx,dy,distance:Math.hypot(dx,dy)}
      }).sort((a,b) => a.distance - b.distance), [x,y])
    const {dx,dy} = targets[0] ?? {dx:direction * width * .4,dy:0}
    await swipeAim(page,dx,dy)
    await delay(65)
  }
  throw new Error('Could not center a target')
}

async function wave(phones, mode) {
  // Local runs have already cleared the first target in the rematch.
  for (let i = server ? 1 : 0; i < 9; i++) {
    const page = phones[i%2 ? 2 : 0]
    await fire(page, i%2 ? -1 : 1)
    await all(phones, other => text(other, '#score', i ? (i+1) + ' kills' : '1 kill'))
    await delay(300)
  }
  await all(phones, page => text(page, '#round', 'Wave 2'))
  assert.equal(await phones[0].textContent('#ammo'), '1')
  assert.equal(await phones[2].textContent('#ammo'), server ? '1' : '2')
  console.log(mode, 'both shooters and all eight scoreboards reached wave 2')
}

// A brief curtain can disappear between Playwright assertions. Include old
// attribute values to catch show/hide pairs within the same observer batch.
async function watchGame(page) {
  await page.evaluate(() => {
    const seen = window.interruptions = []
    const observer = new MutationObserver(records => {
      for (const {target, oldValue} of records) {
        if (oldValue === null || !target.hidden) seen.push(target.id)
      }
    })
    for (const id of ['paused', 'counting']) {
      const element = document.getElementById(id)
      if (!element.hidden) seen.push(id)
      observer.observe(element, {attributeFilter:['hidden'],attributeOldValue:true})
    }
  })
}

async function uninterrupted(page) {
  const seen = await page.evaluate(() => window.interruptions)
  assert.deepEqual(seen, [], (await page.textContent('#me')) + ' saw ' + JSON.stringify(seen))
}

async function settings(page) {
  await page.tap('#pause')
  await page.locator('#modal[open]').waitFor()
  await page.locator('#matchLive').waitFor()
  assert.ok(!await page.isVisible('#paused') && !await page.isVisible('#counting'))
}

async function quit(page) {
  await page.tap('#quit')
  await page.locator('#rooms').waitFor()
}

// Only an accepted shot changes the ammo readout. The three fresh shooters
// share a centered wave-two target (42 HP), so the third shot earns a kill.
async function shot(page) {
  await active(page)
  await page.locator('#reticle.locked').waitFor()
  const ammo = Number(await page.textContent('#ammo'))
  await page.tap('#fire')
  await text(page, '#ammo', ammo - 1)
}

async function outage(page, check) {
  if (!process.env.WEBKIT) {
    await page.context().setOffline(true)
    try { await check() }
    finally { await page.context().setOffline(false) }
  } else {
    // On WebKit a reload closes the actual socket. Hold the new socket's
    // config request until the other players have verified the offline seat.
    let release
    const gate = new Promise(resolve => { release = resolve })
    await page.route('**/config.json', async route => { await gate; await route.continue() }, {times:1})
    await page.reload({waitUntil:'commit'})
    try { await check() }
    finally { release() }
  }
}

async function continuity(phones, mode) {
  const [host, survivor, reconnecting, leaver, first, second, third] = phones
  await all(phones, active)
  await all(phones.filter(page => page !== reconnecting), watchGame)

  await settings(leaver)
  await shot(first)
  await leaver.tap('#close')
  await active(leaver)
  await settings(leaver)
  await uninterrupted(leaver)
  await quit(leaver)
  const connected = phones.filter(page => page !== leaver)
  await all(connected, page => squad(page, names.slice(0,8).filter(name => name !== 'Atlas')))

  const offline = survivor.locator(members + '.offline').filter({hasText:'Lyra'})
  await outage(reconnecting, async () => {
    await offline.waitFor({state:'attached'})
    await shot(second)
    assert.equal(await offline.count(), 1)
    await uninterrupted(survivor)
  })
  await offline.waitFor({state:'detached'})
  await all(connected, active)
  assert.equal(await reconnecting.textContent('#ammo'), server ? '1' : '2')
  await watchGame(reconnecting)

  await settings(host)
  await uninterrupted(host)
  await quit(host)
  const remaining = connected.slice(1)
  await all(remaining, page => squad(page, names.slice(1,8).filter(name => name !== 'Atlas')))
  await shot(third)
  await all(remaining, async page => {
    await text(page, '#score', '10 kills')
    assert.equal(await page.textContent('#round'), 'Wave 2')
    await uninterrupted(page)
  })
  console.log(mode, 'combat continued through personal settings, a guest exit, offline recovery and host exit')
  return remaining
}

async function revive(remaining, mode) {
  // Orion joined last. Rescue must work when the first teammate is healthy.
  const down = remaining.at(-1), helper = remaining[1]
  const others = remaining.filter(page => page !== down && page !== helper)
  await all([helper,...others], cover)
  // Fast-forward only idle attacks, only on the ephemeral server.
  const timer = setInterval(() => { offset += 480 }, 45)
  try { await down.locator('#downed').waitFor({timeout:40_000}) }
  finally { clearInterval(timer) }
  assert.equal(await down.textContent('#hp'), '0')
  assert.ok(await down.isDisabled('#fire'))
  await helper.mouse.up()
  await text(helper, '#revive .revive-name', 'Orion')
  await press(helper, '#revive')
  try {
    await helper.locator('#fire:disabled').waitFor({timeout:2_000})
    await delay(350)
    assert.ok(await helper.isDisabled('#fire'), 'Revive should continue with another teammate healthy')
    await screenshot(down, mode + '-revive')
    await text(down, '#hp', 40)
  } finally { await helper.mouse.up() }
  await active(down)
  await all(others, page => page.mouse.up())
  console.log(mode, 'local down and 40 HP revive passed')
}

async function lastSurvivor([survivor,...others], mode) {
  await all(others, settings)
  await all(others, uninterrupted)
  await all(others, quit)
  await active(survivor)
  await count(survivor, '#ally:not([hidden]), #squad:not([hidden])', 0)
  const ammo = Number(await survivor.textContent('#ammo'))
  await fire(survivor, 1)
  await text(survivor, '#ammo', ammo - 1)
  assert.equal(await survivor.textContent('#round'), 'Wave 2')
  assert.equal(await survivor.textContent('#score'), '10 kills')
  await uninterrupted(survivor)
  await settings(survivor)
  await quit(survivor)
  console.log(mode, 'last surviving pilot kept playing and could exit')
}

// Complete a full squad round on the local server, with real controls and
// server-side attacks. Only idle time before the defeat is accelerated.
async function rematch(team, mode) {
  const timer = setInterval(() => { offset += 550 }, 55)
  try { await all(team, p => p.locator('#result').waitFor({timeout:40_000})) }
  finally { clearInterval(timer) }
  await all(team, async p => {
    await count(p, '#squadResults li', 8)
    assert.equal(await p.textContent('#hp'), '0')
    assert.ok(await p.isDisabled('#fire'))
  })
  const [host,...guests] = team
  await all(guests, p => p.tap('#again'))
  await count(host, '#squadResults li i:not([hidden])', 7)
  await screenshot(host, mode + '-results')
  await host.tap('#again')
  await all(team, active)
  await all(team, async p => {
    assert.equal(await p.textContent('#round'), 'Wave 1')
    assert.equal(await p.textContent('#hp'), '100')
    assert.equal(await p.textContent('#ammo'), '6')
    assert.equal(await p.textContent('#score'), '0 kills')
  })
  await all(team, p => p.tap('#fire'))
  await all(team, async p => {
    await text(p, '#ammo', 5)
    await text(p, '#score', '1 kill')
  })
  // The next sweep begins with a pilot who just fired in this volley.
  await delay(WEAPONS.heavy.interval + 30)
  console.log(mode, 'eight-player defeat, results, rematch and simultaneous fire passed')
}

async function shortRoom(host, guest, mode) {
  await host.check(mode === 'coop' ? '#modeCoop' : '#modeZombies')
  await host.selectOption('#maxPlayers','4')
  await host.tap('#create')
  await host.locator('#roomCode').waitFor()
  await join(guest, (await host.textContent('#roomCode')).trim())
  await count(host, '#lobby .status.active', 2)
  await all([host,guest], ready)
  await host.locator('#startTeam:enabled').waitFor()
  assert.ok(!await guest.isVisible('#startTeam'))
  await host.tap('#startTeam')
  await all([host,guest], active)
  // A room that actually started with two pilots retains shared pause.
  await host.tap('#pause')
  await guest.locator('#paused').waitFor()
  await guest.tap('#paused [data-leave]')
  await host.tap('#lobby [data-leave]')
  await all([host,guest], page => page.locator('#rooms').waitFor())
  console.log(mode, 'host started a partially filled room')
}

async function play(mode) {
  const phones = await all(names, phone)
  const team = phones.slice(0,8)
  try {
    await lobby(phones, mode)
    await all(team, ready)
    await firstAttack(team, mode)
    if (server) await rematch(team, mode)
    await wave(team, mode)
    const remaining = await continuity(team, mode)
    if (server) await revive(remaining, mode)
    await lastSurvivor(remaining, mode)
    if (server) await shortRoom(phones[0], phones[8], mode)
    assert.deepEqual(errors, [])
  } catch (error) {
    console.error(mode, errors, await all(team, page => page.evaluate(() => ({
      player:document.querySelector('#me').textContent, screen:document.querySelector('#home').dataset.view,
      wave:document.querySelector('#round').textContent, score:document.querySelector('#score').textContent,
      hp:document.querySelector('#hp').textContent, ammo:document.querySelector('#ammo').textContent
    }))))
    throw error
  } finally { await all(phones, page => page.close()) }
}

try {
  await mkdir('test-results', {recursive:true})
  const mode = process.env.TEAM_MODE
  if (mode) assert.ok(['coop','zombies'].includes(mode))
  if (!url) {
    server = createGameServer({env:{}, now:() => performance.now() + offset})
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    url = 'http://127.0.0.1:' + server.address().port
  }
  browser = process.env.WEBKIT ? await webkit.launch() : await chromium.launch({
    executablePath:process.env.CHROME_PATH || undefined,
    args:['--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-renderer-backgrounding']
  })
  if (!mode || mode === 'coop') await play('coop')
  if (!mode || mode === 'zombies') await play('zombies')
} finally {
  await browser?.close()
  if (server) await new Promise(resolve => server.close(resolve))
}
