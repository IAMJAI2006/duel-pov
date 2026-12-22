import { createEmitter } from './emitter.js'
import { audio } from './audio.js'
import { WEAPONS } from './weapons.js'

const get = id => document.getElementById(id)
const clamp = (n,lo,hi) => Math.max(lo,Math.min(n,hi))

// The launch flash and tracer are local for immediate input feedback. This
// effect is independent of the camera, target detection and hit confirmation.
function bolt(ctx, origin, width, height, age, reduced) {
  if (!origin || age < 0 || age >= 300) return
  const unit = clamp(Math.min(width,height)/390,.73,1.65)
  const dx = width/2-origin.x, dy = height/2-origin.y
  const distance = Math.hypot(dx,dy)
  const t = clamp(age/190,0,1)
  ctx.save()
  ctx.translate(origin.x,origin.y)
  if (!reduced) {
    // A faint ion trail curls up from the aperture as the pulse cools.
    const lift = age/300
    ctx.save()
    ctx.scale(unit,unit)
    ctx.globalAlpha = .33*Math.sin(Math.PI*lift)
    ctx.lineWidth = 1.8
    ctx.strokeStyle = '#c3fbff'
    ctx.beginPath()
    ctx.moveTo(-10*lift,-13*lift)
    ctx.bezierCurveTo(-33*lift,-36*lift,12*lift,-44*lift,-28*lift,-76*lift)
    ctx.stroke()
    ctx.restore()
  }
  if (t < 1) {
    ctx.rotate(Math.atan2(dy,dx))
    const project = p => distance * (1.66*p / (1+.66*p))
    const head = project(t)
    const tail = project(Math.max(0,t-.46))
    const size = unit*(1-.53*t)
    const opacity = (reduced ? .52 : 1)*Math.min(1,(1-t)*4)
    ctx.lineCap = 'round'
    const streak = (color,weight,alpha) => {
      const gradient = ctx.createLinearGradient(tail-1,0,head+1,0)
      gradient.addColorStop(0,color+'00')
      gradient.addColorStop(.72,color+'cc')
      gradient.addColorStop(1,color+'ff')
      ctx.lineWidth = weight * size
      ctx.globalAlpha = opacity*alpha
      ctx.strokeStyle = gradient
      ctx.beginPath()
      ctx.moveTo(tail,0)
      ctx.lineTo(head,0)
      ctx.stroke()
    }
    streak('#0fdae8',14,.3)
    streak('#55ffff',6,.95)
    streak('#ffffff',2.4,1)
    if (!reduced) {
      const radius = size * 18
      const glow = ctx.createRadialGradient(head,0,0,head,0,radius)
      glow.addColorStop(0,'#ffffe1')
      glow.addColorStop(.34,'#6bfaffb8')
      glow.addColorStop(1,'#38eeff00')
      ctx.fillStyle = glow
      ctx.fillRect(head-radius,-radius,radius*2,radius*2)
    }
    ctx.fillStyle='#fffbe4'
    ctx.beginPath()
    ctx.ellipse(head,0,6.8*size,2.6*size,0,0,Math.PI*2)
    ctx.fill()
  }
  ctx.restore()
}

export function createPistol(canvas, weapon = 'pistol') {
  const model = createEmitter(canvas, weapon)
  const { capacity, reload:duration } = WEAPONS[weapon]
  const ctx = canvas.getContext('2d')
  const stage = get('game'), button = get('reload'), progress = get('reloadProgress')
  let count, end, cycle, origin, round, fired = -Infinity
  let active = false

  function sync(room, me) {
    const ammo = me.ammo
    const swapping = room.phase === 'active' && me.reloadMs > 0
    if (round !== room.round || room.phase !== 'active') {
      fired = -Infinity
      round = room.round
    }
    if (swapping) {
      // Animate between snapshots. A new observation can advance the clock
      // but a late packet must not reverse the magazine or replay the sound.
      const deadline = performance.now()+me.reloadMs
      if (!active) {
        end = deadline
        const elapsed = duration-me.reloadMs
        cycle = elapsed >= duration*.84 ? 3 : elapsed >= duration*.6 ? 2 : 1
        if (elapsed < 200) audio.play('reload')
      } else end = Math.min(end,deadline)
    } else if (active) {
      progress.style.transform = 'scaleX(0)'
    }
    if (count > ammo && ammo === 3 && room.phase === 'active') audio.play('lowAmmo')
    active = swapping
    count = ammo
    stage.classList.toggle('reloading',active)
    stage.classList.toggle('low-ammo',count <= 3)
    const label = active ? 'Reloading' : 'Reload'
    const fields = {ammo:count,capacity,reloadText:label}
    for (const [key,value] of Object.entries(fields)) {
      if (get(key).textContent !== String(value)) get(key).textContent = value
    }
    button.setAttribute('aria-busy', String(active))
    button.setAttribute('aria-label',label+', '+count+' of '+capacity+' rounds')
  }
  function draw({time, aiming, reduced, covered}) {
    let reload = null
    if (active) {
      const elapsed = Math.max(0,duration-(end-time))
      reload = Math.min(1,elapsed/duration)
      progress.style.transform = 'scaleX('+reload+')'
      if (cycle === 1 && reload >= .6) { cycle = 2; audio.play('insert') }
      if (cycle === 2 && reload >= .84) { cycle = 3; audio.play('charge') }
    }
    model.draw({time,aiming,reduced,covered,reload,ammo:count,capacity})
    if (time-fired < 300) {
      const w = canvas.clientWidth, h = canvas.clientHeight
      if (!w || !h) return
      ctx.save()
      ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0)
      bolt(ctx,origin,w,h,Math.max(0,time-fired),reduced)
      ctx.restore()
    }
  }
  return {
    sync,draw,
    trigger() {
      fired = performance.now()
      origin = model.muzzle && {...model.muzzle}
      model.shoot()
      audio.play(weapon === 'pistol' ? 'fire' : weapon)
    },
    dispose() {
      model.dispose()
      stage.classList.remove('reloading','low-ammo')
      progress.style.transform = 'scaleX(0)'
    }
  }
}
