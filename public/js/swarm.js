import { audio } from './audio.js'
import { createRenderer } from './renderer.js'
import { createZombieRenderer } from './zombies.js'
import { createBlasts } from './blast.js'

const get = id => document.getElementById(id)
const wrap = angle => Math.atan2(Math.sin(angle),Math.cos(angle))
const clamp = (x,min,max) => Math.max(min,Math.min(max,x))

// A full circle of bearings about the starting camera direction. Only the
// display interpolates. The server determines all hits and advances the clock.
export function createSwarm(canvas,zombies=false) {
  const view = zombies ? createZombieRenderer(canvas) : createRenderer(canvas)
  const blasts = createBlasts(canvas)
  const hud = get('droneHud')
  const alert = get('waveAlert')
  const tracks = new Map()
  const marker = get('direction')
  let warning, room, me, boost = 0
  let lastGrenade = -Infinity, lastKill = -Infinity
  hud.hidden = false
  function grenade(shot) {
    const {x,y,by} = shot
    if (!me || !Number.isFinite(x) || !Number.isFinite(y)) return
    const now = performance.now()
    blasts.grenade(shot,by === me.id)
    if (now-lastGrenade >= 160) {
      audio.play('grenade')
      lastGrenade = now
    }
  }
  function sync(next,player) {
    const previous = room
    room = next
    me = player
    const {drones,nextWaveMs,phase,wave} = room
    const active = phase === 'active'
    const now = performance.now()
    const sameWave = active && previous?.phase === 'active' &&
      wave === previous.wave && room.round === previous.round
    if (!sameWave) blasts.reset()
    if (active && previous?.phase === 'active') {
      if (wave > previous.wave) audio.play('wave')
      if (nextWaveMs && !previous.nextWaveMs) boost = me.hp - previous.players.find(p => p.id === me.id).hp
    }
    for (const [id,track] of tracks) {
      if (!drones.some(d => d.id === id)) {
        if (sameWave) {
          blasts.destroy(track,zombies,now)
          // A simultaneous group kill gets a single destruction sound.
          if (now-lastKill >= 125) {
            audio.play(zombies ? 'crush' : 'destroy')
            lastKill = now
          }
        }
        track.el.remove()
        tracks.delete(id)
      }
    }
    const charging = drones.find(d => d.windup != null)
    const assist = !!charging?.targetId && charging.targetId !== me.id
    const ally = assist && room.players.find(p => p.id === charging.targetId)
    if (active && charging && warning !== charging.id && !me.cover && !assist) audio.play(zombies ? 'growl' : 'warning')
    warning = active ? charging?.id : null
    alert.hidden = !active || !me.hp || (!nextWaveMs && (!warning || (me.cover && !assist)))
    alert.classList.toggle('danger',!!warning && !assist)
    alert.classList.toggle('assist',assist)
    if (!alert.hidden) {
      const label = nextWaveMs ?
        'Wave '+wave+' clear'+(boost > 0 ? ' · +'+boost+' HP' : '')+' · Next in '+Math.ceil(nextWaveMs/1000) :
        assist ? 'Protect '+(ally?.name || 'your teammate') : me.reviveMs ? 'Exposed during revive' :
          zombies ? 'Lunge · Hold cover' : 'Incoming · Hold cover'
      if (alert.textContent !== label) alert.textContent = label
    }
    for (const drone of drones) {
      if (!tracks.has(drone.id)) {
        const el = document.createElement('div')
        el.dataset.drone = drone.id
        el.innerHTML = '<span><i></i></span>'
        el.hidden = true
        hud.append(el)
        tracks.set(drone.id,{el,yaw:drone.yaw,pitch:drone.pitch,approach:drone.approach || 0})
      }
      const track = tracks.get(drone.id)
      track.drone = drone
      track.el.querySelector('i').style.transform = 'scaleX(' + drone.hp/drone.maxHp + ')'
      track.el.classList.toggle('charging',drone.windup != null)
      track.el.classList.toggle('assist',drone.windup != null && assist)
      track.deadline = drone.windup != null ? now + drone.windup : 0
    }
  }

  // A teammate's confirmed shot comes from the side of the view. Never
  // treat another player's shot as incoming damage or a local hit marker.
  function assist(id,reduced) {
    const track = tracks.get(id)
    if (reduced || !track || track.el.hidden || !Number.isFinite(track.x)) return
    const {x,y} = track
    const w = canvas.clientWidth, h = canvas.clientHeight
    const fromX = x > w/2 ? w : 0, fromY = h*.76
    const beam = document.createElement('div')
    beam.className = 'ally-bolt'
    const angle = Math.atan2(y-fromY,x-fromX)
    beam.style.width = Math.hypot(x-fromX,y-fromY)+'px'
    beam.style.transform = 'translate('+fromX+'px,'+fromY+'px) rotate('+angle+'rad)'
    hud.append(beam)
    const shot = beam.animate([
      {clipPath:'inset(0 90% 0 0)',opacity:0},
      {clipPath:'inset(0 0 0 35%)',opacity:1,offset:.65},
      {clipPath:'inset(0 0 0 97%)',opacity:0}
    ],{duration:210,easing:'ease-out'})
    shot.onfinish = () => beam.remove()
  }

  // Trace the last part of the charge toward the camera. This animation
  // does not apply damage. A successful block can occur until impact.
  function inbound(x,y,w,h,unit,ms,covered) {
    if (ms <= 0 || ms > 420) return null
    const age = 1 - ms/420, p = age*age
    const dx = w/2 - x, dy = h/2 - y + unit*(covered ? .18 : .075)
    const scale = 1 + p*4
    return {x:x+dx*p,y:y+dy*p,angle:Math.atan2(dy,dx),
      w:Math.hypot(dx,dy)*p*.45+unit*.044*scale,h:unit*.035*scale,alpha:Math.min(age*8,1)}
  }

  function draw({time,dt,w,h,aimX,aimY,reduced}) {
    const unit = Math.min(w,h), t = 1-Math.exp(-dt/52)
    const targets = []
    let locked = false, guide, incoming
    for (const track of tracks.values()) {
      const {el,drone,deadline} = track
      track.yaw = wrap(track.yaw + wrap(drone.yaw-track.yaw)*t)
      track.pitch += (drone.pitch-track.pitch)*t
      const dx = wrap(track.yaw-aimX), dy = track.pitch-aimY
      const x = w/2 + dx*unit, y = h/2 + dy*unit
      track.x = x
      track.y = y
      if (zombies) track.approach += (drone.approach - track.approach)*t
      const span = (.15 + .15*track.approach)*unit
      const distance = Math.hypot(dx,dy)
      const charging = !!deadline
      const helping = charging && drone.targetId && drone.targetId !== me.id
      const inView = x>0 && x<w && y>0 && y<h
      const margin = zombies ? span : unit*.16
      if (x > -margin && x < w+margin && y > -2*margin && y < h+margin) {
        targets.push({id:drone.id,x,y,charging,approach:track.approach,windup:charging ? Math.max(0,deadline-time) : null})
      }
      el.hidden = !inView
      if (inView) {
        el.style.transform = 'translate3d('+x+'px,'+y+'px,0) translate(-50%,-50%)'
        if (zombies) el.style.setProperty('--span',span+'px')
        el.classList.toggle('below',y < (zombies ? .78*span : .16*unit))
      } else if (!guide || charging || (!guide.charging && distance < guide.distance)) {
        guide = {dx,dy,distance,charging,helping}
      }
      const radius = zombies ? .085 + .095*drone.approach : .115
      if (distance <= radius && me.hp && !me.cover && !me.reviveMs && room.phase === 'active') locked = true
      if (charging && !reduced && !zombies && !helping) {
        incoming = inbound(clamp(x,0,w),clamp(y,0,h),w,h,unit,deadline-time,me.cover)
      }
    }
    marker.hidden = !guide || room.phase !== 'active' || (targets.some(t => t.x>=0 && t.x<=w && t.y>=0 && t.y<=h) && !guide.charging)
    if (!marker.hidden) {
      marker.style.transform = 'translate(-50%,-50%) rotate('+Math.atan2(guide.dy,guide.dx)+'rad) translateX('+unit*.3+'px)'
      marker.classList.toggle('danger',guide.charging)
      marker.classList.toggle('assist',!!guide.helping)
    }
    view.draw({targets,time,reduced,incoming})
    blasts.draw({time,w,h,aimX,aimY,reduced})
    return locked
  }
  return {
    sync,draw,assist,grenade,shoot:view.shoot,damage:view.damage,
    dispose() {
      blasts.dispose()
      view.dispose()
      hud.replaceChildren()
      hud.hidden = alert.hidden = marker.hidden = true
      marker.classList.remove('danger','assist')
    }
  }
}
