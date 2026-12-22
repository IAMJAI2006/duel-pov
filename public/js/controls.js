const get = id => document.getElementById(id)

// Each pointer owns just one action. Capturing lets the other thumb aim
// independently and releases the action even if a finger slides off a button.
export function bindControls({ aim, send, canAct, canAim, pause, recenter, settings, isTag, isSurvival, tagShot, trigger, interval, reviveTarget }) {
  let drag, fireTimer, moveTimer, rescueId, lastFire = -Infinity
  let tilted = false
  const held = new Set(), arrows = new Set()
  const target = get('lookPad')
  const stage = get('game')
  // Some Safari versions still recognize rapid taps despite touch-action.
  // These controls respond to pointerdown/up. Suppress only the native
  // touch-end gesture, leaving pointer capture and both thumbs independent.
  const directInput = '#touch, #lookPad, #fire, #cover, #revive, #left, #right'
  stage.addEventListener('touchend', e => {
    if (e.cancelable && e.target.closest(directInput)) e.preventDefault()
  }, {capture:true,passive:false})
  stage.addEventListener('dblclick', e => {
    if (e.cancelable && !e.target.closest('.curtain')) e.preventDefault()
  }, {capture:true})
  const unit = () => Math.min(stage.clientWidth,stage.clientHeight) || 1
  let lastAim = {x:0,y:0}
  let latestSent = -Infinity, previous = {}
  function transmit(force) {
    if (!canAim()) return
    const now = performance.now()
    if (!force && (now - latestSent < 42 || Math.hypot(lastAim.x - previous.x,lastAim.y - previous.y) < .002)) return
    send('aim',lastAim)
    previous = lastAim
    latestSent = now
  }
  function fire() {
    if (!canAct() || tilted || held.has('cover') || held.has('revive') || get('fire').disabled) return
    const now = performance.now()
    if (now - lastFire < interval()) return
    // A trigger pull is always a shot. Only a valid observation sent with
    // this particular shot can score in an AR room.
    let data
    if (isTag()) {
      const observation = tagShot()
      if (observation) data = {observation}
    } else {
      lastAim = aim.sample(0)
      transmit(true)
    }
    if (send('fire',data)) {
      lastFire = now
      trigger()
    }
  }
  function move() {
    clearInterval(moveTimer)
    const dir = Number(held.has('right')) - Number(held.has('left'))
    send('move',{dir})
    if (dir) moveTimer = setInterval(() => send('move',{dir}),235)
  }
  function action(id, on) {
    if ((isTag() || isSurvival()) && (id === 'left' || id === 'right')) return
    if ((on && (!canAct() || get(id).disabled || get(id).hidden)) || held.has(id) === on) return
    if (on && id === 'revive') {
      if (tilted || held.has('cover')) return
      rescueId = reviveTarget()
      if (!rescueId) return
      action('fire',false)
    }
    if (on && held.has('revive')) return
    if (on) held.add(id)
    else held.delete(id)
    get(id).classList.toggle('pressed',on)
    if (id === 'fire') {
      clearInterval(fireTimer)
      if (on) {
        fire()
        fireTimer = setInterval(fire,interval() + 25)
      }
    } else if (id === 'cover') send('cover',{value:on || tilted})
    else if (id === 'revive') {
      send('revive',{value:on,targetId:rescueId})
      if (!on) rescueId = undefined
    }
    else move()
  }
  for (const id of ['left','right','fire','cover','revive']) {
    const el = get(id)
    let pointer
    el.onpointerdown = e => {
      if (e.button !== 0 || held.has(id)) return
      e.preventDefault()
      pointer = e.pointerId
      el.setPointerCapture(pointer)
      action(id,true)
    }
    el.onpointercancel = el.onpointerup = el.onlostpointercapture = e => {
      if (pointer === e.pointerId) { action(id,false); pointer = null }
    }
    // Accessibility tools can activate a button without a pointer.
    el.onclick = e => {
      if (e.detail || held.has(id)) return
      action(id,true)
      setTimeout(() => action(id,false),id === 'revive' ? 2800 : id === 'fire' ? 50 : 450)
    }
  }
  // Only the pad owns touch aiming. Holding a drone, the gun, or the
  // reticle cannot start a drag, even if the finger slides onto the pad.
  function releasePad() {
    drag = null
    target.classList.remove('pressed')
    arrows.clear()
  }
  target.onpointerdown = e => {
    if (isTag() || drag || !canAim() || aim.tracking || e.button !== 0) return
    e.preventDefault()
    target.classList.add('pressed')
    target.setPointerCapture(e.pointerId)
    drag = e
  }
  target.onpointermove = e => {
    if (drag?.pointerId !== e.pointerId) return
    if (!canAim() || aim.tracking) return releasePad()
    // Small amounts of finger jitter during a hold should not turn the view.
    const dx = e.clientX - drag.clientX, dy = e.clientY - drag.clientY
    if (Math.hypot(dx,dy) < 1.5) return
    aim.pan(dx*2.4/unit(),dy*2.4/unit())
    drag = e
  }
  target.onpointerup = target.onpointercancel = target.onlostpointercapture = e => {
    if (drag?.pointerId === e.pointerId) releasePad()
  }
  function calibrate() {
    if (!canAct() || isTag()) return
    releasePad()
    recenter()
    lastAim = aim.sample(0)
    transmit(true)
  }
  function grenade() {
    if (!canAct() || !isSurvival() || get('grenade').disabled || tilted ||
        held.has('cover') || held.has('revive')) return
    lastAim = aim.sample(0)
    transmit(true)
    send('grenade')
  }
  get('grenade').onclick = grenade
  const keys = { Space:'fire',KeyA:'left',KeyD:'right',KeyC:'cover',KeyE:'revive' }
  document.addEventListener('keydown', e => {
    if (!canAim() || e.altKey || e.metaKey || e.ctrlKey) return
    if (e.code in keys || e.code.startsWith('Arrow')) e.preventDefault()
    if (e.repeat || (isTag() && !['Space','KeyC','KeyR','KeyP'].includes(e.code))) return
    if (e.code in keys) action(keys[e.code],true)
    else if (e.code.startsWith('Arrow') && !aim.tracking) arrows.add(e.code)
    else if (e.code === 'KeyR') get('reload').click()
    else if (e.code === 'KeyF') calibrate()
    else if (e.code === 'KeyG') grenade()
    else if (e.code === 'KeyP') pause()
  })
  document.addEventListener('keyup', e => {
    if (e.code in keys) action(keys[e.code],false)
    arrows.delete(e.code)
  })
  function release() {
    if (tilted) {
      tilted = false
      send('cover',{value:false})
    }
    for (const id of [...held]) action(id,false)
    releasePad()
    previous = {}
    lastFire = -Infinity
  }
  window.addEventListener('blur',release)
  get('recenter').onclick = calibrate
  get('pause').onclick = pause
  get('game').oncontextmenu = e => e.preventDefault()

  return {
    release,
    checkRevive() {
      if (rescueId && rescueId !== reviveTarget()) action('revive',false)
    },
    stopFiring() { action('fire',false) },
    get tilted() { return tilted },
    sample(dt) {
      if (target.hidden !== aim.tracking) {
        releasePad()
        target.hidden = aim.tracking
      }
      // Separate on/off thresholds prevent sensor jitter from pulsing cover.
      const next = canAct() && !held.has('revive') && settings.tilt && aim.downAngle > (tilted ? .33 : Math.PI/6)
      if (next !== tilted) {
        tilted = next
        send('cover',{value:tilted || held.has('cover')})
      }
      if (arrows.size) {
        const direction = name => Number(arrows.has('Arrow'+name)) * dt * (isSurvival() ? .0016 : .00068)
        aim.pan(direction('Right')-direction('Left'),direction('Down')-direction('Up'))
      }
      lastAim = aim.sample(dt)
      transmit(false)
      return lastAim
    }
  }
}
