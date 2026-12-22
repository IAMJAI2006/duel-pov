// Run with node tests/tag-browser.js for badges, DUO=1 node tests/tag-browser.js
// for the default badge-free mode. LANDSCAPE=1 uses wide cameras and displays.
// CHROME_PATH and BASE_URL are optional.
// Only the camera input is synthetic. Both clients use the real vision pipeline,
// WebSocket connection, shield geometry checks and authoritative game state.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'
import { createGameServer } from '../server/index.js'

const { BASE_URL, CHROME_PATH } = process.env
const duo = process.env.DUO === '1'
const landscape = process.env.LANDSCAPE === '1'
const mode = duo ? 'duo' : 'tag'
const errors = [], pages = []
const sockets = new WeakMap()
let browser, server, automaticReloads = 0
let url = BASE_URL
const both = fn => Promise.all(pages.map(fn))
const visible = (page, selector) => page.locator(selector).waitFor()
const display = (page, badge) => page.evaluate(id => window.showBadge(id), badge)
const scene = (page, name) => page.evaluate(name => window.showScene(name), name)
const crowdDetected = (page, selector) =>
  page.locator(selector).filter({hasText: /one player in view only/i}).waitFor()
const hpIs = (page, hp) => page.waitForFunction(value =>
  document.getElementById('hp').textContent === String(value), hp)
const ammoIs = (page, count) => page.waitForFunction(value =>
  document.getElementById('ammo').textContent.trim() === String(value), count, {timeout: 5000})
const wounds = page => page.locator('#wounds').evaluate(el => Number(el.style.opacity))

async function phone(name, width, height, scale) {
  const context = await browser.newContext({
    viewport: {width, height}, deviceScaleFactor: scale, hasTouch: true, isMobile: true,
    permissions: ['camera', 'accelerometer', 'gyroscope', 'magnetometer']
  })
  if (process.env.TAG_MAIN_THREAD && name === 'Nova') {
    await context.addInitScript(()=>{ window.Worker = undefined })
  }
  await context.addInitScript(({duo, landscape}) => {
    if (window !== window.top || !navigator.mediaDevices) return
    const canvas = document.createElement('canvas')
    canvas.width = landscape ? 800 : duo ? 450 : 480
    canvas.height = landscape ? 450 : 800
    const ctx = canvas.getContext('2d', {alpha: false})
    // Exercise the common 9:16 input size that requires alignment inside the tracker.
    const width = landscape ? 800 : 480, height = canvas.height
    ctx.scale(canvas.width / width, 1)
    const badgeCanvas = document.createElement('canvas')
    let badge, picture, drawBadge, size, scene = 'single'
    function portrait(x, h, mirror = false) {
      const w = landscape ? h * picture.naturalWidth / picture.naturalHeight : h * 0.6
      ctx.save()
      if (scene === 'bright') ctx.filter = 'brightness(120%)'
      ctx.translate(x, height / 2)
      if (mirror) ctx.scale(-1, 1)
      ctx.drawImage(picture, -w / 2, -h / 2, w, h)
      ctx.restore()
    }
    function render() {
      ctx.fillStyle = '#777'
      ctx.fillRect(0, 0, width, height)
      if (scene === 'blank') return
      if (scene === 'crowd') {
        portrait(landscape ? 260 : 120, 400)
        portrait(landscape ? 540 : 360, 400, landscape)
        return
      }
      if (scene === 'shifted') portrait(width * 0.71, height * 0.82)
      else portrait(width / 2, height)
      if (scene === 'covered') {
        ctx.fillStyle = '#aaa'
        ctx.fillRect(0, height * 345 / 800, width, height * 115 / 800)
      }
      if (badge) ctx.drawImage(badgeCanvas, width / 2 - size / 2, Math.round(height * 345 / 800) - size / 2, size, size)
    }
    window.prepareCamera = async () => {
      if (!duo) drawBadge = (await import(new URL('/js/badge.js', location.href).href)).drawBadge
      picture = new Image()
      picture.src = '/art/calibration.png'
      await picture.decode()
      render()
    }
    window.showScene = name => {
      if (!['single', 'blank', 'crowd', 'covered', 'shifted', 'bright'].includes(name)) throw new Error('Unknown camera scene')
      scene = name
      badge = null
      render()
      return performance.now()
    }
    window.showBadge = (id, pixels = landscape ? 54 : 90) => {
      size = pixels
      badge = id
      if (id) drawBadge(badgeCanvas, id, 10)
      render()
    }
    navigator.mediaDevices.getUserMedia = async ({video, audio}) => {
      if (!video || audio) throw new Error('Expected a video-only camera request')
      const stream = canvas.captureStream(24)
      const timer = setInterval(() => stream.active ? render() : clearInterval(timer), 1000 / 24)
      render()
      return stream
    }
  }, {duo, landscape})
  const page = await context.newPage()
  pages.push(page)
  page.setDefaultTimeout(30_000)
  page.on('websocket', socket => sockets.set(page, socket))
  page.on('pageerror', err => errors.push(name + ': ' + err.message))
  page.on('console', msg => {
    if (msg.type() === 'error' || msg.text().includes('Camera request failed')) console.error(name, msg.text())
  })
  page.on('response', res => {
    if (res.status() >= 400) console.warn(name, res.status(), new URL(res.url()).pathname)
  })
  await page.goto(url, {timeout: 60_000})
  await page.evaluate(() => window.prepareCamera())
  await page.fill('#name', name)
  await page.tap('#play')
  await visible(page, '#rooms')
  return page
}

async function myBadge(page) {
  await page.waitForFunction(() => document.querySelectorAll('#lobby .status.active').length === 2)
  if (duo) {
    assert.ok(await page.locator('#badgePanel').isHidden(), 'Duo must not require a badge')
    return
  }
  await visible(page, '#badgePanel')
  await page.waitForFunction(() => Number(document.querySelector('#myBadge')?.dataset.id) > 0)
  const id = Number(await page.getAttribute('#myBadge', 'data-id'))
  assert.ok(Number.isInteger(id) && id >= 1 && id <= 1022)
  return id
}

async function preview(page) {
  await page.tap('#setup')
  await visible(page, '#safety')
  assert.ok(await page.isDisabled('#continue'))
  await page.check('#safe')
  assert.ok(await page.isDisabled('#continue'))
  await page.check('#consent')
  await page.tap('#continue')
  await page.tap('#useCamera')
  await page.locator('#ready').waitFor({timeout: 60_000})
  await page.waitForFunction(([width, height]) => {
    const video = document.querySelector('#preview')
    return video.readyState >= 2 && video.videoWidth === width && video.videoHeight === height && video.currentTime > 1
  }, landscape ? [800, 450] : [duo ? 450 : 480, 800])
  assert.ok(await page.isDisabled('#readyUp'), 'Missing or ambiguous target must block readiness')
}

async function centerSingle(page) {
  const since = await scene(page, 'single')
  const elapsed = await page.waitForFunction(start => {
    if (document.querySelector('#readyUp').disabled) return false
    return performance.now() - start
  }, since, {timeout: 60_000})
  assert.ok(await elapsed.jsonValue() >= 250, 'Ready must wait for a stable 250 ms lock')
}

async function tracked(page) {
  // Confirmation is only allowed during the initial ready check.
  assert.equal(await page.locator('#relock').count(), 0)
  await visible(page, '#fire:enabled')
  await visible(page, '#enemy')
  await visible(page, '#reticle.locked')
}

async function checkWideView(page, ready) {
  const layer = ready ? '#testShield' : '#tagScene'
  // Check the rendered shield, independently of the target and HUD labels.
  await page.waitForFunction(selector => {
    const canvas = document.querySelector(selector)
    const {width, height} = canvas
    return width && height && canvas.getContext('2d').getImageData(width / 2, height / 2, 1, 1).data[3] > 0
  }, layer)
  const items = ready ? [layer, '#readyUp'] :
    [layer, '#hp', '#life', '#enemy', '#reticle', '#fire', '#cover', '#sight', '#pause', '#score', '#latency', '#ammo', '#reload']
  const {width, height} = page.viewportSize()
  for (const selector of items) {
    const b = await page.locator(selector).boundingBox()
    assert.ok(b && b.width > 0 && b.height > 0 && b.x >= -1 && b.y >= -1 &&
      b.x + b.width <= width + 1 && b.y + b.height <= height + 1,
    selector + ' must fit the landscape viewport: ' + JSON.stringify(b))
    if (selector === '#reticle') {
      assert.ok(Math.abs(b.x + b.width / 2 - width / 2) < 2)
      assert.ok(Math.abs(b.y + b.height / 2 - height / 2) < 2)
    }
  }
}

async function startRound(round) {
  await both(page => page.tap(round === 1 ? '#readyUp' : '#again'))
  await both(async page => {
    await visible(page, '#counting')
    await tracked(page)
    await page.waitForFunction(() => document.querySelector('#feed').srcObject?.active === true)
    assert.equal(await page.textContent('#round'), 'Round ' + round)
    assert.equal(await page.textContent('#hp'), '100')
    await ammoIs(page, 12)
    assert.ok(await page.isDisabled('#reload'), 'A full magazine cannot be reloaded')
    assert.equal(await wounds(page), 0, 'Wounds must reset at the start of each round')
  })
  console.log('Round', round, 'active. Both shields tracked.')
}

async function checkReload(page, automatic, started = performance.now()) {
  if (!automatic) {
    await visible(page, '#reload:enabled')
    await page.tap('#reload')
  }
  await visible(page, '#game.reloading')
  assert.ok(await page.isDisabled('#fire'))
  assert.ok(await page.isDisabled('#reload'))
  if (automatic) {
    automaticReloads++
    if (landscape && automaticReloads === 1) {
      await delay(700)
      await page.screenshot({path: 'test-results/duo-reload-wide.png'})
    }
  }
  await page.locator('#game.reloading').waitFor({state: 'hidden', timeout: 6000})
  await ammoIs(page, 12)
  assert.ok(performance.now() - started >= 1300, 'A 1600 ms magazine swap must not finish early')
  assert.ok(await page.isDisabled('#reload'))
  await visible(page, '#fire:enabled')
}

async function fire(page) {
  // A public shot event confirms the result, including shots without a lock.
  const before = Number(await page.textContent('#ammo'))
  assert.ok(before >= 1 && before <= 12)
  const started = performance.now()
  const [frame] = await Promise.all([
    sockets.get(page).waitForEvent('framereceived', {
      predicate: ({payload}) => JSON.parse(payload).type === 'shot', timeout: 10_000
    }),
    page.tap('#fire')
  ])
  await ammoIs(page, before - 1)
  if (duo && before === 1) await checkReload(page, true, started)
  return JSON.parse(frame.payload).hit
}

async function freeMiss(host, guest, offCenter = false) {
  await visible(host, '#reticle:not(.locked)')
  if (!offCenter) await host.locator('#enemy').waitFor({state: 'hidden'})
  await delay(400) // exceed both the observation lifetime and fire cooldown
  assert.equal(await host.isVisible('#enemy'), offCenter)
  assert.ok(await host.isEnabled('#fire'), 'An untracked or covered opponent must not disable the trigger')
  assert.equal(await fire(host), false, 'The server must confirm a miss without a valid lock')
  assert.equal(await guest.textContent('#hp'), '100')
  assert.equal(await wounds(guest), 0)
}

async function testCover(host, guest) {
  const box = await guest.locator('#cover').boundingBox()
  await guest.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await guest.mouse.down()
  try {
    await visible(guest, '#game.covered')
    await visible(host, '#coverMessage')
    assert.ok(await guest.isDisabled('#fire'))
    await freeMiss(host, guest)
  } finally {
    await guest.mouse.up()
  }
  await both(page => tracked(page))
}

async function checkDuo(host, guest) {
  // Reload while the camera is empty. The next four misses and eight
  // confirmed hits naturally exercise the automatic swap at 20 HP.
  await scene(host, 'blank')
  // Observe just the transparent foreground layer near the aim point. It
  // should show the bolt in flight even though there is no tracked shield.
  await host.evaluate(() => {
    const canvas = document.querySelector('#emitter')
    const ctx = canvas.getContext('2d')
    const size = Math.round(Math.min(canvas.width,canvas.height)*.12)
    const lit = () => ctx.getImageData((canvas.width-size)/2,(canvas.height-size)/2,size,size)
      .data.some((v,i)=> i%4===3 && v>80)
    window.trailSeen = false
    document.querySelector('#fire').addEventListener('pointerdown', () => {
      const start = performance.now()
      const observe = () => {
        if (lit()) window.trailSeen = true
        else if (performance.now()-start<400) requestAnimationFrame(observe)
      }
      if (!lit()) requestAnimationFrame(observe)
    }, {once:true})
  })
  await freeMiss(host, guest)
  await host.waitForFunction(()=>window.trailSeen,null,{timeout:3000})
  console.log('A missed shot produced a visible tracer without a target.')
  await checkReload(host, false)
  await scene(host, 'single')
  await tracked(host)
  await scene(host, 'covered')
  await freeMiss(host, guest)
  // Recover into a brighter view, so a cached lock cannot pass this check.
  await scene(host, 'bright')
  await tracked(host)
  await scene(host, 'single')
  await delay(350)
  await tracked(host)
  console.log('A central obstruction stopped the lock. Tracking recovered across a 20% exposure change.')
  await scene(host, 'shifted')
  await visible(host, '#reticle:not(.locked)')
  await visible(host, '#enemy')
  await freeMiss(host, guest, true)
  await scene(host, 'single')
  await tracked(host)

  await scene(host, 'crowd')
  await crowdDetected(host, '#scan')
  await freeMiss(host, guest)
  await scene(host, 'single')
  await tracked(host)
  await testCover(host, guest)
  console.log('Blank view, obstruction, off-center aim, crowd and cover allowed misses without damage.')
}

async function checkBadges(host, guest, nova, jet) {
  await display(host, null)
  await freeMiss(host, guest)
  await display(host, jet)
  await visible(host, '#enemy')
  await display(host, nova)
  await freeMiss(host, guest)
  await display(host, jet)
  await visible(host, '#enemy')
  await testCover(host, guest)
  await display(host, null)
  await freeMiss(host, guest)
  await host.evaluate(id => window.showBadge(id, 36), jet)
  await tracked(host)
  await display(host, jet)
  console.log('Smaller badge at 36 camera pixels detected.')
  console.log('Loss of badge, wrong badge and manual cover prevented damage.')
}

async function checkSight(page) {
  const aligned = zoomed => page.waitForFunction(zoomed => {
    const feed = document.querySelector('#feed')
    const shield = document.querySelector('#tagScene')
    const a = getComputedStyle(feed), b = getComputedStyle(shield)
    if (a.transform !== b.transform || a.transformOrigin !== b.transformOrigin) return false
    return [feed, shield].every(el => {
      const rect = el.getBoundingClientRect()
      const centered = Math.abs(rect.left + rect.width / 2 - innerWidth / 2) < 1 &&
        Math.abs(rect.top + rect.height / 2 - innerHeight / 2) < 1
      return centered && (zoomed ? rect.width > innerWidth + 1 && rect.height > innerHeight + 1 :
        Math.abs(rect.width - innerWidth) < 1 && Math.abs(rect.height - innerHeight) < 1)
    })
  }, zoomed)
  await tracked(page)
  await page.tap('#sight')
  await visible(page, '#game.aiming')
  await aligned(true)
  await visible(page, 'canvas#emitter')
  await page.waitForFunction(() => {
    const sample = document.createElement('canvas')
    sample.width = sample.height = 96
    const ctx = sample.getContext('2d')
    ctx.drawImage(document.querySelector('#emitter'), 0, 0, 96, 96)
    return ctx.getImageData(0, 0, 96, 96).data.some((v, i) => i % 4 === 3 && v > 0)
  })
  if (landscape) {
    await delay(320)
    await page.screenshot({path: 'test-results/' + mode + '-sight.png',scale:'css'})
  }
  await page.tap('#sight')
  await visible(page, '#game:not(.aiming)')
  await aligned(false)
  await tracked(page)
  console.log('Sight zoom stayed centered on the shield, drew the emitter and exited without reconfirmation.')
}

try {
  await mkdir('test-results', {recursive: true})
  if (!url) {
    server = createGameServer({env: {}})
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    url = 'http://127.0.0.1:' + server.address().port
  }
  browser = await chromium.launch({
    executablePath: CHROME_PATH || undefined,
    args: ['--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding']
  })
  const [host, guest] = await Promise.all(landscape
    ? [phone('Nova', 854, 390, 2), phone('Jet', 812, 375, 1)]
    : [phone('Nova', 414, 854, 2), phone('Jet', 390, 844, 1)])
  assert.ok(await host.isChecked('#modeDuo'), 'Badge-free mode should be the default')
  if (!duo) await host.check('#modeTag')
  assert.ok(await host.isChecked(duo ? '#modeDuo' : '#modeTag'))
  await host.tap('#create')
  await visible(host, '#roomCode')
  const code = (await host.textContent('#roomCode')).trim()
  await guest.fill('#code', code)
  await guest.tap('#join button')
  const [nova, jet] = await Promise.all([myBadge(host), myBadge(guest)])
  if (duo) {
    await Promise.all([scene(host, 'blank'), scene(guest, 'crowd')])
  } else {
    assert.notEqual(nova, jet)
    // Nova initially sees no marker. Jet sees Jet's own marker, which cannot qualify.
    await display(guest, jet)
  }
  await both(preview)
  if (duo) {
    await crowdDetected(guest, '#aimHint')
    await both(async page => assert.ok(await page.isDisabled('#readyUp')))
    await both(centerSingle)
    console.log('Safety, consent, blank scene, two-person rejection and stable single-person locks passed.')
  } else {
    await Promise.all([display(host, jet), display(guest, nova)])
    await both(page => page.locator('#readyUp:enabled').waitFor({timeout: 60_000}))
    console.log('Safety and consent gates, missing badge, wrong badge and correct scans passed.')
  }
  if (landscape) {
    await both(page => checkWideView(page, true))
    await host.screenshot({path: 'test-results/' + mode + '-ready-wide.png'})
  }
  await startRound(1)
  if (landscape) await both(page => checkWideView(page, false))
  if (duo) await checkDuo(host, guest)
  else await checkBadges(host, guest, nova, jet)
  await checkSight(host)
  if (landscape && duo) {
    const size=host.viewportSize()
    if (await host.isVisible('#fullscreen')) {
      if (await host.evaluate(()=>!!document.fullscreenElement)) {
        await host.tap('#fullscreen')
        await host.waitForFunction(()=>!document.fullscreenElement)
      }
      await host.tap('#fullscreen')
      await host.waitForFunction(()=>!!document.fullscreenElement)
      await host.tap('#fullscreen')
      await host.waitForFunction(()=>!document.fullscreenElement)
    }
    for (const viewport of [{width:390,height:854},{width:568,height:320},size]) {
      await host.setViewportSize(viewport)
      await delay(350)
      await tracked(host)
      if (viewport.width>viewport.height) await checkWideView(host,false)
    }
    console.log('Fullscreen, portrait fallback, compact landscape and return retained the pairing.')
  }

  // Tracking may legitimately expire between a rendered frame and a tap.
  // Retry only an explicitly confirmed miss, never a late health update.
  let previousWounds = 0
  for (let hp = 90; hp >= 0; hp -= 10) {
    let hit = false
    for (let attempt = 0; attempt < 5 && !hit; attempt++) {
      await delay(380)
      await visible(host, '#fire:enabled')
      await visible(host, '#reticle.locked')
      hit = await fire(host)
    }
    assert.ok(hit, 'Expected a confirmed shield hit')
    if (hp === 70) await host.screenshot({path: 'test-results/' + mode + (landscape ? '-wide' : '-match') + '.png'})
    await hpIs(guest, hp)
    if (hp === 90) {
      await host.waitForFunction(() => /[-−]\s*10/.test(document.querySelector('#hitMark').textContent))
      await guest.waitForFunction(() => /[-−]\s*10/.test(document.querySelector('#feedback').textContent))
      await host.waitForFunction(() => document.querySelector('#enemyHp').textContent === '90')
    }
    if (hp > 0) {
      const amount = await wounds(guest)
      assert.ok(amount >= previousWounds && amount <= 1, 'Wound opacity must increase with damage')
      if (hp === 70 || hp === 20) assert.ok(amount > previousWounds, 'Wounds must deepen at ' + hp + ' HP')
      previousWounds = amount
    }
    if (hp === 20) {
      await visible(guest, '#low')
      if (duo && landscape) {
        await delay(450)
        await guest.screenshot({path: 'test-results/duo-low-wide.png'})
      }
    }
  }
  if (duo) assert.ok(automaticReloads >= 1, 'Emptying the magazine must trigger an automatic reload')
  await both(page => visible(page, '#result'))
  assert.equal(await host.textContent('#outcome'), 'You win!')
  assert.equal(await guest.textContent('#outcome'), 'You were eliminated')
  assert.ok(await guest.isDisabled('#fire'))
  await startRound(2)
  assert.match(await host.textContent('#score'), /1.*0/)
  await host.reload()
  await visible(host, '#tagRestore')
  await visible(guest, '#paused')
  await host.evaluate(() => window.prepareCamera())
  if (duo) await scene(host, 'single')
  else await display(host, jet)
  await host.tap('#restoreCamera')
  await both(page => tracked(page))
  assert.match(await host.textContent('#score'), /1.*0/)
  console.log('Camera recovery after reload preserved the score and restored tracking.')
  await host.tap('#pause')
  await visible(guest, '#paused')
  await host.tap('#quit')
  await visible(guest, '#lobby')
  await guest.tap('#lobby [data-leave]')
  await both(page => visible(page, '#rooms'))
  assert.deepEqual(errors, [])
  console.log('Ten confirmed hits, damage feedback, elimination, rematch and cleanup passed.')
} catch (error) {
  if (errors.length) console.error(errors)
  await Promise.allSettled(pages.map(async (page, i) => {
    console.error('Phone', i + 1, await page.locator('body').innerText({timeout: 2000}))
    await page.screenshot({path: 'test-results/' + mode + (landscape ? '-wide' : '') + '-failure-' + (i + 1) + '.png', timeout: 5000})
  }))
  throw error
} finally {
  await browser?.close()
  if (server) await new Promise(resolve => server.close(resolve))
}
