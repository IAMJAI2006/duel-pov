import { createPistol } from './pistol.js'
import { audio } from './audio.js'
import { bindControls } from './controls.js'
import { createRenderer } from './renderer.js'
import { createSwarm } from './swarm.js'
import { MODE_NAMES, teamMode, survivalMode } from './modes.js'
import { syncTeam, clearTeam, teamResults, reviveTarget } from './team.js'
import { WEAPONS } from './weapons.js'
import { combatHud } from './combat-hud.js'
import { createShield } from './shield.js'
import { tracker, hint } from './tag-camera.js'
import { useFeed } from './camera.js'

const get = id => document.getElementById(id)
const game = get('game')
const tag = get('enemy')
const controlsArea = get('controls')
const clamp = (n,min,max) => Math.max(min, Math.min(max,n))

function animate(el, frames, duration) {
  el.getAnimations().forEach(anim => anim.cancel())
  el.animate(frames, {duration,easing:'ease-out'})
}

export function makeGame({ aim, send, settings, pause, recover }) {
  let room, me, enemy, ally, renderer, raf, lastTime = 0, fx = 0, fy = 0
  let online = true, current, pistol, aiming = false, lastAllySound = -Infinity
  const isDuo = () => room?.mode === 'duo'
  const isSolo = () => room?.mode === 'solo'
  const isSurvival = () => survivalMode(room?.mode)
  const isCoop = () => teamMode(room?.mode)
  const weapon = player => WEAPONS[player.weapon] || WEAPONS.pistol
  const roundLabel = () => isSurvival() ? 'Wave '+room.wave : 'Round '+room.round
  const killCount = () => room.kills+(room.kills===1 ? ' kill' : ' kills')
  const isTag = () => isDuo() || room?.mode === 'tag'
  const hud = combatHud(settings)
  const canSee = () => canAct() && !enemy.cover && !me.cover && enemy.connected && enemy.hp > 0
  const readShield = () => tracker.read(get('feed'),isDuo() ? null : room.badges[room.players.indexOf(enemy)],
    game.clientWidth,game.clientHeight)
  // Recheck the latest worker result at input time, between displayed frames.
  const tagShot = () => canSee() && current?.locked && tracker.shot(readShield())
  const canAim = () => online && !get('modal').open && ['active','countdown'].includes(room?.phase)
  const canAct = () => canAim() && room.phase === 'active' && me.hp > 0
  const controls = bindControls({
    aim, send, canAct, canAim, pause, settings, isTag, isSurvival, tagShot, reviveTarget,
    interval: () => weapon(me).interval,
    trigger: () => pistol.trigger(),
    recenter: () => { aim.recenter(); hud.centered(); audio.play('tap') }
  })

  get('reload').onclick = () => {
    if (!canAct() || me.reviveMs || me.reloadMs > 0 || me.ammo >= weapon(me).capacity) return
    controls.stopFiring()
    send('reload')
  }
  function sights(value) {
    aiming = value
    game.classList.toggle('aiming',value)
    get('sight').setAttribute('aria-pressed',String(value))
  }
  get('sight').onclick = () => {
    if (isTag() && canAct() && !me.cover && !me.reloadMs) sights(!aiming)
  }
  function tagFrame(time) {
    const open = canSee()
    current = open ? readShield() : null
    if (current?.status === 'error' || (open && get('feed').hidden)) recover()

    const visible = !!current?.quad, locked = !!current?.locked
    pistol.draw({time,aiming,reduced:settings.reduced,covered:me.cover})
    renderer.draw({visible,quad:current?.quad,locked,time,reduced:settings.reduced})
    tag.hidden = !visible || (isDuo() && !current.stable)
    const scan = get('scan')
    scan.hidden = !open || (aiming && locked)
    if (!scan.hidden) {
      const badge = isDuo() ? null : room.badges[room.players.indexOf(enemy)]
      const text = locked ? 'On target' : hint(current.status,badge)
      if (scan.textContent !== text) scan.textContent = text
    }
    scan.classList.toggle('locked',locked)
    get('reticle').classList.toggle('locked',locked)
  }

  function frame(time) {
    if (isTag()) {
      tagFrame(time)
      raf = requestAnimationFrame(frame)
      return
    }
    const dt = clamp(time - lastTime, 0, 100)
    lastTime = time
    const {x:aimX,y:aimY} = controls.sample(dt)
    const w = game.clientWidth, h = game.clientHeight
    const unit = Math.min(w,h)
    const reduced = settings.reduced
    if (get('feed').hidden) {
      const turn = isSurvival() ? Math.sin(aimX) : aimX
      const px = clamp(-turn * .55 - me.x * .22,-.13,.13) * unit
      const py = clamp(-aimY * .55,-.13,.13) * unit
      get('arena').style.transform = reduced ? '' : 'translate3d('+px+'px,'+py+'px,0)'
    }
    if (isSurvival()) {
      const locked = renderer.draw({time,dt,w,h,aimX,aimY,reduced})
      get('reticle').classList.toggle('locked',locked)
      pistol.draw({time,aiming:false,reduced,covered:me.cover || !!me.reviveMs})
      raf = requestAnimationFrame(frame)
      return
    }
    // Ease snapshots at the display rate. Both pilots face the same virtual lane.
    const t = 1 - Math.exp(-dt/38)
    fx += (-(me.x+enemy.x) - fx) * t
    fy += (enemy.y - fy) * (1 - Math.exp(-dt/85))
    const dx = (fx-aimX)*unit, dy = (fy-aimY)*unit
    const x = w/2+dx, y = h/2+dy
    const inFrame = x > 0 && x < w && y > 0 && y < h
    const exposed = !enemy.cover && !me.cover && enemy.connected && enemy.hp > 0
    const visible = inFrame && exposed
    renderer.draw({ x,y,visible,aimY,time,reduced })
    pistol.draw({time,aiming:false,reduced,covered:me.cover})
    tag.hidden = !visible || !canAct()
    if (!tag.hidden) {
      const top = y - unit * .15 - 50
      const ty = top < 68 ? y + unit * .15 : top
      const tx = clamp(x,tag.offsetWidth/2+8,w-tag.offsetWidth/2-8)
      tag.style.transform = 'translate3d('+tx+'px,'+ty+'px,0) translateX(-50%)'
    }
    const marker = get('direction')
    marker.hidden = !canAct() || inFrame || !exposed
    if (!marker.hidden) {
      marker.style.transform = 'translate(-50%,-50%) rotate('+Math.atan2(dy,dx)+'rad) translateX('+unit*.34+'px)'
    }
    raf = requestAnimationFrame(frame)
  }

  function teamPauseMessage() {
    const offline = room.players.filter(p => !p.connected)
    if (offline.length) return 'Waiting for '+offline.map(p=>p.name).join(', ')+' to reconnect…'
    if (me.paused) return 'Ready to rejoin your team?'
    const paused = room.players.find(p => p.paused)
    return (paused?.name || 'A teammate')+' paused the game.'
  }

  function drawStatus() {
    if (!room) return
    // Free shots consume rounds even without a camera lock.
    get('fire').disabled = !canAct() || !!me.reviveMs || me.cover || me.reloadMs > 0 || me.ammo === 0 || !!room.nextWaveMs
    get('reload').disabled = !canAct() || !!me.reviveMs || me.reloadMs > 0 || me.ammo >= weapon(me).capacity
    get('cover').disabled = !!me.reviveMs
    get('sight').disabled = !canAct() || me.cover || me.reloadMs > 0
    hud.status(room,me,canAct())
    controlsArea.hidden = !canAct()
    get('paused').hidden = online && room.phase !== 'paused'
    get('paused').querySelector('h2').textContent = !online ? 'Reconnecting' : isSurvival() ? 'Survival paused' : 'Duel paused'
    get('paused').querySelector('p').textContent = !online ? 'Trying to restore your connection…' :
      isSolo() ? 'Resume when you’re ready for the next attack.' :
      isCoop() ? teamPauseMessage() :
      !enemy.connected ? 'Waiting for your opponent to reconnect…' :
      me.paused ? 'Ready to return to the duel?' : 'Your opponent has paused the duel.'
    get('resume').hidden = !online || !me.paused
    get('counting').hidden = !online || room.phase !== 'countdown'
  }

  function results() {
    get('again').firstChild.textContent = 'Play again'
    if (isCoop()) {
      get('endRound').textContent = MODE_NAMES[room.mode]+' · '+roundLabel()
      get('outcome').textContent = 'Team eliminated'
      teamResults(room,me)
      if (room.players.length <= 2) document.querySelectorAll('.podium > div').forEach((el,i) => {
        const player = i ? ally : me
        el.querySelector('.label').textContent = !player ? 'Team kills' : i ? 'Teammate' : 'You'
        el.querySelector('b').hidden = !player
        el.querySelector('b').textContent = player?.name ?? ''
        el.querySelector('strong').textContent = player?.score ?? room.kills
      })
      get('again').disabled = me.ready || !online
      const voters = room.squad ? room.players.filter(p=>p.connected).length : room.players.length
      const ready = room.players.filter(p=>p.ready && p.connected).length
      const alone = room.squad && voters === 1
      if (alone) get('again').firstChild.textContent = 'Back to lobby'
      get('againHint').textContent = killCount()+' · '+(me.earned ?? 0)+' pts earned'+(alone ? '' : ' · '+ready+'/'+voters+' ready')
      return
    }
    const won = room.winner === me.id
    get('endRound').textContent = isSolo() ? 'Drone survival' : roundLabel()+' complete'
    get('outcome').textContent = won ? 'You win!' : 'You were eliminated'
    const podium = document.querySelectorAll('.podium > div')
    const order = won ? [me,enemy] : [enemy,me]
    podium.forEach((el,i) => {
      const player = order[i]
      el.querySelector('.label').textContent = isSolo() ? ['Wave reached','Drones down'][i] : ['Winner','Eliminated'][i]
      el.querySelector('b').hidden = isSolo()
      if (!isSolo()) el.querySelector('b').textContent = player.name + (player === me ? ' (you)' : '')
      el.querySelector('strong').textContent = isSolo() ? [room.wave,room.kills][i] : player.score
    })
    get('again').disabled = me.ready || !online
    get('againHint').textContent = isSolo() ? (me.earned ?? 0)+' pts earned · Start again at wave 1' : me.ready ? 'Waiting for your opponent…' :
      enemy.ready ? enemy.name + ' wants a rematch.' : 'Match score · First to zero HP loses.'
  }
  get('resume').onclick = () => send('pause',{value:false})
  get('again').onclick = () => {
    if (isTag() && !tracker.ready) return recover()
    send('ready',isTag() ? {consent:true} : {})
  }

  function update(next, id) {
    const previous = room
    const oldHP = me?.hp
    room = next
    me = room.players.find(p => p.id === id)
    const other = room.players.find(p => p.id !== id)
    ally = isCoop() ? other : null
    enemy = isCoop() ? null : other
    if (!previous) {
      game.hidden = false
      const laser = isTag()
      const zombies = room.mode === 'zombies'
      game.classList.toggle('tag-mode',laser)
      game.classList.toggle('solo-mode',isSolo())
      game.classList.toggle('coop-mode',isCoop())
      game.classList.toggle('zombie-mode',zombies)
      get('wallet').hidden = get('grenade').hidden = !isSurvival()
      get('lookPad').hidden = laser || aim.tracking
      game.setAttribute('aria-label',MODE_NAMES[room.mode])
      tag.style.transform = ''
      pistol = createPistol(get('emitter'),me.weapon)
      get('tagScene').hidden = !laser
      get('arena').hidden = laser
      get('scene').hidden = laser || zombies
      get('zombieScene').hidden = !zombies
      get('direction').hidden = get('scan').hidden = true
      renderer = laser ? createShield(get('tagScene')) : isSurvival() ?
        createSwarm(get(zombies ? 'zombieScene' : 'scene'),zombies) : createRenderer(get('scene'))
      if (enemy) { fx = -me.x-enemy.x; fy = enemy.y }
      useFeed(true)
      window.scrollTo(0,0)
    }
    const { phase } = room
    if (phase !== 'active' || (oldHP && !me.hp)) controls.release()
    pistol.sync(room,me)
    if (isCoop()) {
      syncTeam(room,me,ally,previous)
      controls.checkRevive()
    }
    if (isSurvival()) {
      renderer.sync(room,me)
      hud.rewards(room,me,previous)
      const attack = room.lastAttack
      if (attack && (isSolo() || attack.targetId === me.id) && previous && previous.round === room.round && attack.sequence !== previous.lastAttack?.sequence) {
        if (attack.hit && oldHP > me.hp) damaged(oldHP-me.hp)
        else if (!attack.hit) audio.play('shield')
      }
    }
    if (aiming && (phase !== 'active' || me.cover || me.reloadMs)) sights(false)
    if (isTag() && (phase !== previous?.phase || enemy.cover || me.cover)) {
      tracker.reset()
      current = null
      if (me.cover) controls.stopFiring()
      tag.hidden = get('scan').hidden = true
      get('reticle').classList.remove('locked')
      renderer.draw({visible:false})
    }
    if (phase === 'countdown' && (previous?.phase !== phase || room.countdown !== previous.countdown)) {
      get('counting').querySelector('p').textContent = isTag() ? 'Stay still · Center the shield' :
        (isCoop() ? MODE_NAMES[room.mode] : 'Stay still')+' · '+(aim.tracking ? 'Turn to aim' : 'Swipe the Aim pad')
      if (previous?.phase !== phase) {
        aim.recenter()
        if (enemy) { fx = -me.x-enemy.x; fy = enemy.y }
      }
      get('counting').querySelector('.label').textContent = roundLabel()
      get('counting').querySelector('strong').textContent = room.countdown
      audio.play('count')
    }
    if (phase === 'active' && previous?.phase === 'countdown') audio.play('go')
    get('round').textContent = roundLabel()
    get('score').textContent = isSurvival() ? killCount() : me.score+' – '+enemy.score
    get('hp').textContent = me.hp
    get('life').style.width = me.hp+'%'
    get('wounds').style.opacity = (1-me.hp/100).toFixed(2)
    game.classList.toggle('critical',me.hp < 25)
    const oldCover = game.classList.contains('covered')
    game.classList.toggle('covered',me.cover)
    if (!oldCover && me.cover) audio.play('cover')
    get('coverMessage').hidden = !(me.cover || enemy?.cover)
    get('coverMessage').textContent = me.cover ?
      (controls.tilted ? 'In cover · Lift phone to aim' : 'In cover · Release to aim') : 'Opponent in cover'
    get('low').hidden = me.hp >= 25 || me.hp === 0
    if (me.hp < 25 && oldHP >= 25) audio.play('low')
    if (enemy) {
      get('enemyName').textContent = enemy.name
      get('enemyHp').textContent = enemy.hp
      tag.querySelector('.enemy-bar div').style.width = enemy.hp+'%'
    }
    if (!enemy || enemy.cover || me.cover) tag.hidden = true
    drawStatus()
    get('result').hidden = phase !== 'finished'
    if (phase === 'finished') {
      results()
      if (previous?.phase !== phase) audio.play(me.id === room.winner ? 'win' : 'lose')
    }
    updateLoop()
  }

  function updateLoop() {
    if (canAim() && !raf) {
      lastTime = performance.now()
      raf = requestAnimationFrame(frame)
    } else if (!canAim()) {
      cancelAnimationFrame(raf)
      raf = null
    }
  }

  function damaged(amount) {
    renderer.damage()
    audio.play(room.mode === 'zombies' ? 'claw' : 'damage')
    if (settings.vibration) navigator.vibrate?.(60)
    if (!settings.reduced) animate(get('flash'),[{opacity:.88},{opacity:0}],320)
    const damage = get('feedback')
    damage.textContent = '−'+amount
    animate(damage,[{opacity:1},{opacity:1,offset:.6},{opacity:0,transform:settings.reduced?'none':'translateY(-30px)'}],560)
  }

  function shot(event) {
    if (!renderer || !me) return
    const {by,hit,droneId} = event
    if (event.grenade && isSurvival()) {
      renderer.grenade(event)
      if (by === me.id) hud.blast(event.affected.length)
      return
    }
    if (by === me.id) {
      renderer.shoot(hit,droneId)
      if (hit) {
        audio.play('hit')
        get('hitMark').textContent = '−'+weapon(me).dmg
        animate(get('hitMark'),[{opacity:1},{opacity:1,offset:.55},
          {opacity:0,transform:settings.reduced?'translate(-50%,-50%)':'translate(-50%,calc(-50% - 26px))'}],440)
      }
    } else if (isCoop()) {
      // Several teammates may hold the trigger at once. Leave room in the
      // mix for incoming attack cues and the local player's weapon.
      const now = performance.now()
      if (now - lastAllySound >= 135) {
        audio.play('allyFire')
        lastAllySound = now
      }
      if (hit) renderer.assist(droneId,settings.reduced)
    } else if (hit) damaged(weapon(enemy).dmg)
    else if (me.cover) audio.play('shield')
    else {
      renderer.incoming?.()
      audio.play('flyby')
    }
  }

  return {
    update,shot,
    refreshView() {
      drawStatus()
      updateLoop()
    },
    get active() { return !!room },
    release:controls.release,
    status(value) {
      online = value
      if (!value) {
        controls.release()
        get('latency').querySelector('small').textContent = '—'
      }
      drawStatus()
    },
    stop() {
      controls.release()
      hud.clear()
      cancelAnimationFrame(raf)
      raf = null
      current = null
      get('reticle').classList.remove('locked')
      get('scan').hidden = tag.hidden = true
      room = me = enemy = ally = null
      clearTeam()
      game.hidden = true
      game.classList.remove('solo-mode')
      sights(false)
      pistol?.dispose()
      pistol = undefined
      renderer?.dispose()
      renderer = null
    }
  }
}
