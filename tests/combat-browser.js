// Run locally, or pass BASE_URL for a live smoke test. TEAM_MODE=zombies
// switches the team scenario. Everything uses normal player inputs.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { chromium, webkit } from 'playwright'
import { createGameServer } from '../server/index.js'
import { swipeAim } from './pad.js'

let browser, server, url = process.env.BASE_URL
const mode = process.env.TEAM_MODE || 'coop'
const errors = [], clips = new Set()
const shot = (p,name) => p.screenshot({path:'test-results/rewards-'+mode+'-'+name+'.png'})
const number = (p,sel,n) => p.waitForFunction(([sel,n])=>parseInt(document.querySelector(sel).textContent,10)===n,[sel,n])
const wait = (p,sel) => p.locator(sel).waitFor()
const position = (p,sel) => p.locator(sel).first().evaluate(el=>{
  const b=el.getBoundingClientRect()
  return {x:b.x+b.width/2,y:b.y+b.height/2}
})
async function phone(name,heavy) {
  const p = await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,
    permissions:process.env.WEBKIT ? [] : ['accelerometer','gyroscope','magnetometer']})
  p.setDefaultTimeout(15000)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('response', r=>{ if(r.ok() && r.url().includes('/sounds/'))clips.add(new URL(r.url()).pathname) })
  if (process.env.WEBKIT) await p.addInitScript(()=>{
    Object.defineProperty(window.DeviceOrientationEvent,'requestPermission',{value:async ()=>'granted'})
  })
  await p.goto(url,{timeout:60000})
  if (heavy) {
    await p.tap('#chooseWeapon')
    await p.tap('[data-weapon="heavy"]')
  }
  await p.fill('#name',name)
  await p.tap('#play')
  await wait(p,'#rooms')
  return p
}
async function ready(p) {
  await p.tap('#setup')
  await p.check('#safe')
  for(const id of ['continue','useArena','readyUp']) await p.tap('#'+id)
  await wait(p,'#fire:enabled')
}

async function layouts(p) {
  if (await p.evaluate(()=>!!document.fullscreenElement)) {
    await p.tap('#fullscreen')
    await p.waitForFunction(()=>!document.fullscreenElement)
  }
  for(const [width,height] of [[568,214],[640,284],[667,375],[320,568],[390,844],[844,390]]) {
    await p.setViewportSize({width,height})
    await p.waitForFunction(([w,h])=>{
      const game=document.querySelector('#game')
      return game.clientWidth===w && game.clientHeight===h
    },[width,height])
    await p.waitForTimeout(60)
    const boxes = []
    for(const id of ['#pause','#fullscreen','#recenter','#lookPad','#cover','#grenade','#fire','#reload']) {
      const b=await p.locator(id).boundingBox()
      if(!b && id==='#fullscreen')continue
      const info=width+'×'+height+' '+id
      assert.ok(b && b.x>=0 && b.y>=0 && b.x+b.width<=width+1 && b.y+b.height<=height+1,info+' outside viewport')
      for(const [name,a] of boxes)assert.ok(a.x+a.width<=b.x || b.x+b.width<=a.x || a.y+a.height<=b.y || b.y+b.height<=a.y,info+' overlaps '+name)
      boxes.push([id,b])
    }
    await shot(p,'layout-'+width)
  }
}

async function dragDrone(p) {
  const {x,y}=await position(p,'[data-drone]')
  await p.mouse.move(x,y)
  await p.mouse.down()
  await p.waitForTimeout(220)
  await p.mouse.move(x+157,y-65,{steps:6})
  await p.mouse.up()
  const after=await position(p,'[data-drone]')
  assert.ok(Math.hypot(after.x-x,after.y-y)<40,'An enemy followed the drag')
}

async function aimAt(p,id) {
  for(let i=0;i<5;i++) {
    const point=await position(p,'[data-drone="'+id+'"]')
    const dx=point.x-422,dy=point.y-195
    if(Math.hypot(dx,dy)<22)return
    await swipeAim(p,dx,dy)
    await p.waitForTimeout(70)
  }
  throw new Error('Failed to center '+id)
}
async function blastVisible(p) {
  await p.waitForFunction(()=>{
    const c=document.querySelector('#blastScene')
    return c?.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3 && v>80)
  })
}
async function orientation(p,alpha) {
  await p.evaluate(a=>window.dispatchEvent(Object.assign(new Event('deviceorientation'),{alpha:a,beta:90,gamma:0})),alpha)
  await p.waitForTimeout(220)
}
try {
  await mkdir('test-results',{recursive:true})
  if(!url) {
    server=createGameServer({env:{}})
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    url='http://127.0.0.1:'+server.address().port
  }
  browser=process.env.WEBKIT?await webkit.launch():await chromium.launch({
    executablePath:process.env.CHROME_PATH || undefined,
    args:['--enable-unsafe-swiftshader','--disable-renderer-backgrounding','--disable-background-timer-throttling']
  })
  const [host,guest]=await Promise.all([phone('Nova',true),phone('Jet',false)])
  await host.check(mode==='coop'?'#modeCoop':'#modeZombies')
  await host.selectOption('#maxPlayers','2')
  await host.tap('#create')
  await wait(host,'#roomCode')
  await guest.fill('#code',await host.textContent('#roomCode'))
  await guest.tap('#join button')
  await wait(guest,'#lobby')
  await Promise.all([ready(host),ready(guest)])
  await wait(host,'#reticle.locked')
  await layouts(host)
  assert.ok(await host.isDisabled('#grenade'))
  const weapon=p=>p.locator('#emitter').evaluate(el=>el.toDataURL())
  const before=await weapon(host)
  await dragDrone(host)
  await swipeAim(host,101,0)
  await wait(host,'#reticle:not(.locked)')
  assert.ok(before===await weapon(host),'Weapon moved when target passed out of the reticle')
  await host.tap('#recenter')
  await wait(host,'#recenter.calibrated')
  await wait(host,'#reticle.locked')
  console.log(mode,'layout, fixed weapon, ignored target drag, touch aiming and recalibration passed')
  await guest.tap('#fire')
  await number(guest,'#ammo',11)
  await host.tap('#fire')
  await number(host,'#points',100)
  await number(guest,'#points',25)
  await blastVisible(host)
  await host.waitForTimeout(126)
  await shot(host,'destroy')
  for(const i of [2,3]) {
    await host.waitForTimeout(580)
    await aimAt(host,'1-1-'+i)
    await wait(host,'#reticle.locked')
    await host.tap('#fire')
    await number(host,'#points',100*i)
  }
  await host.tap('#recenter')
  await wait(host,'#grenade:enabled')
  await shot(host,'charged')
  await host.tap('#grenade')
  await number(host,'#points',0)
  await blastVisible(host)
  await host.waitForTimeout(270)
  await shot(host,'grenade')
  for(const p of [host,guest])await number(p,'#score',6)
  assert.equal(await guest.textContent('#points'),'25')
  assert.equal(await host.textContent('#ammo'),'3')
  assert.ok(await host.isDisabled('#grenade'))
  console.log(mode,'kill, assist, 300-point grenade and three shared kills passed')
  await orientation(host,0)
  await orientation(host,28)
  await host.locator('#lookPad').waitFor({state:'hidden'})
  const worldX=()=>host.locator('#arena').evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).m41)
  const view=await worldX()
  assert.ok(Math.abs(view)>20)
  await host.mouse.move(422,195)
  await host.mouse.down()
  await host.mouse.move(620,255,{steps:6})
  await host.mouse.up()
  assert.ok(Math.abs((await worldX())-view)<2)
  await host.tap('#recenter')
  await host.waitForTimeout(100)
  // The surviving fourth target is off screen. The bearing reset is visible
  // in the static arena's parallax and calibration confirmation.
  await wait(host,'#recenter.calibrated')
  const matrix=await host.locator('#arena').evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).m41)
  assert.ok(Math.abs(matrix)<1)
  assert.equal(clips.size,6)
  await host.tap('#pause')
  await host.tap('#quit')
  await guest.tap('#lobby [data-leave]')
  assert.deepEqual(errors,[])
  console.log('Motion input isolation, centered origin, sounds and clean exit passed.')
} finally {
  await browser?.close()
  if(server)await new Promise(resolve=>server.close(resolve))
}
