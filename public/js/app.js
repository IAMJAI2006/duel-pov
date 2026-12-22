import { startLandscape, leaveLandscape } from './landscape.js'
import { gameLink, showCode } from './invite.js'
import { drawBadge } from './badge.js'
import { tracker, hint } from './tag-camera.js'
import { createShield } from './shield.js'
import { icon } from './icons.js'
import { connect } from './connection.js'
import { audio } from './audio.js'
import { makeAim, stopCamera, enableCamera, useFeed, cameraActive } from './camera.js'
import { makeGame } from './game.js'
import { selectedWeapon } from './armory.js'
import { MODE_NAMES, teamMode, survivalMode } from './modes.js'
import { roomFull, showPlayers, updateInviteCount } from './lobby.js'

const get = id => document.getElementById(id)
const home = get('home'), modal = get('modal')
let invite = new URL(location.href).searchParams.get('room')?.toUpperCase()
let session, room, online = false, toastTimer, pausedHere = false
const aim = makeAim()
const isDuo = () => room?.mode === 'duo'
const isSolo = () => room?.mode === 'solo'
const isCoop = () => teamMode(room?.mode)
const isSurvival = () => survivalMode(room?.mode)
const isTag = () => isDuo() || room?.mode === 'tag'
const seat = () => room.players.findIndex(p=>p.id===session.id)
let previewFrame, previewShield, badgeLink, cameraAttempt = 0
function stopScan() {
  cancelAnimationFrame(previewFrame)
  previewShield?.dispose()
  previewShield = undefined
  tracker.reset()
}
function endTracking() {
  leaveLandscape()
  cameraAttempt++
  stopScan()
  tracker.dispose()
  get('tagRestore').hidden = true
  stopCamera()
}
const settings = {
  reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
  contrast:false, vibration:true, motion:true, tilt:true, volume:65
}
try {
  const saved = JSON.parse(localStorage.getItem('rr.preferences'))
  if (saved) for (const key of Object.keys(settings)) {
    if (typeof saved[key] === typeof settings[key]) settings[key] = saved[key]
  }
} catch {}
function preferences() {
  audio.setVolume(settings.volume / 100)
  get('volume').value = settings.volume
  for (const key of ['reduced','contrast','vibration','motion','tilt']) get(key).checked = settings[key]
  get('tilt').disabled = !settings.motion
  get('game').classList.toggle('contrast',settings.contrast)
  icon(get('sound'),settings.volume ? 'sound' : 'muted')
  const title = settings.volume ? 'Mute sound' : 'Enable sound'
  get('sound').setAttribute('aria-label',title)
  get('sound').title = title
  try { localStorage.setItem('rr.preferences', JSON.stringify(settings)) } catch {}
}
function toast(message) {
  clearTimeout(toastTimer)
  get('toast').hidden = false
  get('toast').textContent = message
  toastTimer = setTimeout(() => { get('toast').hidden = true },3500)
}
function show(name) {
  home.hidden = false
  if (home.dataset.view === name) return
  if (name === 'lobby' && home.dataset.view === 'rooms') get('toast').hidden = true
  if (home.dataset.view === 'ready') stopScan()
  home.dataset.view = name
  document.querySelectorAll('main > section').forEach(section => { section.hidden = section.id !== name })
  window.scrollTo(0,0)
}
function send(type, data) {
  if (!online || !link.send(type,data)) {
    if (!['aim','move','fire','cover'].includes(type)) toast('Reconnecting. Please try again in a moment.')
    return false
  }
  return true
}
function openModal(help = false) {
  const live = game.active && room?.squad
  get('matchLive').hidden = !live
  // Keep the exit within reach on short landscape screens during live play.
  get(live ? 'matchLive' : 'preferences').append(get('quit'))
  get('how').hidden = !help
  get('preferences').hidden = help
  get('quit').hidden = !game.active
  for (const id of ['motion','tilt']) get(id).parentElement.hidden = isTag()
  get('motionHint').hidden = isTag()
  get('cameraOption').hidden = isTag() || !game.active || !navigator.mediaDevices?.getUserMedia
  get('cameraToggle').checked = cameraActive()
  get('motionHint').textContent = motionHelp()
  get('modalName').textContent = help ? 'How to play' : !game.active || live ? 'Settings' : isSurvival() ? 'Survival paused' : 'Duel paused'
  modal.showModal()
}
function pause() {
  if (modal.open || !game.active || !online) return
  game.release()
  pausedHere = !room.squad && send('pause',{value:true})
  openModal()
}
function closeModal() {
  modal.close()
}
modal.onclose = () => {
  if (pausedHere && game.active && get('tagRestore').hidden) send('pause',{value:false})
  if (room?.squad && game.active) game.refreshView()
  pausedHere = false
}
const game = makeGame({aim,send,settings,pause,recover})
function motionHelp() {
  if (!settings.motion) return 'Swipe the Aim pad to turn. Tap Recalibrate to face forward.'
  return 'Turn your phone to aim. If motion is unavailable, use the Aim pad.' +
    (settings.tilt ? ' Tilt down 30° for cover.' : '')
}
const link = connect(message, status)
preferences()
get('sound').onclick = () => {
  settings.volume = settings.volume ? 0 : 65
  preferences()
  audio.play('tap')
}
get('volume').oninput = e => {
  settings.volume = Number(e.target.value)
  preferences()
}
get('volume').onchange = () => audio.play('tap')
for (const key of ['reduced','contrast','vibration','motion','tilt']) {
  get(key).onchange = async e => {
    settings[key] = e.target.checked
    preferences()
    if (key === 'tilt') get('motionHint').textContent = motionHelp()
    if (key !== 'motion') return
    if (!settings.motion) aim.disable()
    else if (game.active && !await aim.enable()) {
      get('motionHint').textContent = 'Motion unavailable. Swipe the Aim pad to aim.'
      return
    }
    get('motionHint').textContent = motionHelp()
  }
}
get('settings').onclick = () => openModal()
get('cameraToggle').onchange = async e => {
  const box = e.target
  if (!box.checked) return stopCamera()
  box.disabled = true
  try {
    await enableCamera(() => {
      box.checked = false
      get('motionHint').textContent = 'Camera disconnected. Using the virtual arena.'
    }, true)
  } catch {
    stopCamera()
    get('motionHint').textContent = 'Camera unavailable. Allow camera access and try again.'
  } finally {
    box.checked = cameraActive()
    box.disabled = false
  }
}
get('guide').onclick = () => openModal(true)
get('close').onclick = get('gotIt').onclick = get('done').onclick = closeModal
document.addEventListener('pointerdown', () => audio.unlock(),{capture:true,passive:true})
document.addEventListener('keydown', () => audio.unlock(),{capture:true})
document.addEventListener('click', e => {
  const btn = e.target.closest('button')
  if (btn && !btn.closest('#game') && btn.id !== 'sound') audio.play('tap')
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden && online && ['active','countdown'].includes(room?.phase)) {
    game.release()
    if (!room.squad) send('pause',{value:true})
  } else if (!document.hidden && game.active) useFeed(true)
  else if (!document.hidden && home.dataset.view === 'ready') useFeed(false)
})

function status(value) {
  online = value
  get('network').textContent = online ? 'Online' : 'Reconnecting'
  document.querySelector('.online').classList.toggle('on',value)
  document.body.classList.toggle('offline',!value)
  get('play').disabled = !value
  game.status(value)
  if (room?.phase === 'lobby' && !isSolo()) lobby()
}
function clearRoom() {
  get('qrDialog').close()
  room = null
  game.stop()
  aim.disable()
  aim.setSurvival(false)
  endTracking()
  pausedHere = false
  if (modal.open) closeModal()
  get('safe').checked = false
  get('continue').disabled = true
  get('manualCopy').hidden = true
  get('code').value = ''
}
function message(event) {
  switch (event.type) {
    case 'pong': {
      const ms = Math.max(1,Math.round(performance.now()-event.time))
      get('latency').querySelector('small').textContent = ms+' ms'
      break
    }
    case 'error':
      if (event.code === 'INVALID_SESSION') {
        session = null
        clearRoom()
        show('signin')
      }
      get('play').disabled = !online
      toast(event.message)
      break
    case 'session':
      session = event
      get('me').textContent = session.name
      if (!session.room) {
        clearRoom()
        show('rooms')
        if (invite) {
          get('code').value = invite
          send('join',{code:invite})
          invite = ''
          history.replaceState({},'',location.pathname)
        }
      }
      break
    case 'left':
      clearRoom()
      show('rooms')
      break
    case 'state': {
      const previous = room
      room = event.room
      if (!previous || previous.mode !== room.mode) {
        aim.setSurvival(isSurvival())
        get('armory').close()
        document.querySelectorAll('[data-back]').forEach(button => {
          button.lastChild.textContent = isSolo() ? 'Back to modes' : 'Back to lobby'
        })
        document.querySelectorAll('#game [data-leave], #quit').forEach(button => {
          button.textContent = isSolo() ? 'Exit survival' : 'Leave room'
        })
      }
      if (room.phase === 'lobby') {
        if (game.active) {
          game.stop()
          endTracking()
          aim.disable()
          pausedHere = false
          if (modal.open) closeModal()
        }
        if (isSolo()) {
          if (!previous || previous.phase !== 'lobby') setup()
          break
        }
        const arrived = previous && room.players.length > previous.players.length
        if (arrived) {
          if (roomFull(room)) get('qrDialog').close()
          audio.play('join')
        }
        const left = previous?.players.find(p => !room.players.some(player => player.id === p.id))
        if (left) {
          toast(isCoop() ? left.name+' left the room.' : 'Your opponent left the room.')
          if (isTag()) { endTracking(); aim.disable(); show('lobby') }
        }
        if (!previous || previous.phase !== 'lobby' || !['safety','camera','ready'].includes(home.dataset.view)) show('lobby')
        lobby()
      } else {
        if (!previous || previous.phase === 'lobby' || previous.squad !== room.squad) {
          const menu = get('pause')
          icon(menu,room.squad ? 'settings' : 'pause')
          menu.setAttribute('aria-label',room.squad ? 'Settings and leave room' : 'Pause and settings')
        }
        if (isCoop() && previous && previous.players.length > room.players.length) {
          const left = previous.players.find(p => !room.players.some(player => player.id === p.id))
          if (left) toast(left.name+' left the team.')
        }
        if (get('qrDialog').open) get('qrDialog').close()
        if (modal.open && (!game.active || room.phase === 'finished')) closeModal()
        home.hidden = true
        game.update(room,session.id)
        if (isTag() && (!cameraActive() || !tracker.ready)) recover()
      }
      break
    }
    case 'shot': game.shot(event); break
  }
}
function lobby() {
  const self = room.players.find(p => p.id === session.id)
  const other = room.players.find(p => p.id !== session.id)
  get('roomCode').textContent = room.code
  get('lobbyTitle').textContent = MODE_NAMES[room.mode]
  showPlayers(room,self,online)
  get('duoPanel').hidden = !isDuo()
  get('badgePanel').hidden = room.mode !== 'tag'
  if (isCoop()) return
  if (room.mode === 'tag') {
    const index = seat(), mine = room.badges[index]
    const canvas = get('myBadge')
    if (canvas.dataset.id !== String(mine)) {
      drawBadge(canvas,mine)
      canvas.dataset.id = mine
    }
    get('badgeName').textContent = 'Player '+(index+1)+' · Badge #'+mine
    get('printBadges').href = '/badge.html?a='+room.badges[0]+'&b='+room.badges[1]
    badgeLink = location.origin+'/badge.html?a='+mine+'&p='+(index+1)
  }
  get('setup').disabled = self.ready || !online || (isTag() && !other?.connected)
  get('setup').firstChild.textContent = self.ready ? 'Ready' : 'Set up game'
  get('lobbyHint').textContent = !other ? 'Invite a friend with the QR code or link.' :
    self.ready ? 'Waiting for your opponent to ready up…' :
    other.ready ? 'Your partner is ready. Set up to start.' : 'The countdown starts when both players are ready.'
}

const first = ['Neon','Comet','Sky','Turbo','Orbit','Ember','Nova','Flux','Echo','Pixel']
const last = ['Fox','Scout','Ace','Dash','Finch','Jet','Hawk','Racer','Bolt','Lynx']
const choose = items => items[Math.floor(Math.random()*items.length)]
function randomName() { return choose(first) + choose(last) + Math.floor(Math.random()*90+10) }
get('roll').onclick = () => { get('name').value = randomName() }
get('play').disabled = true
get('login').onsubmit = e => {
  e.preventDefault()
  const name = get('name').value.trim() || randomName()
  get('name').value = name
  if (send('login',{name})) get('play').disabled = true
}
get('edit').onclick = () => {
  session = null
  link.signOut()
  show('signin')
}
const chosenMode = () => document.querySelector('input[name=mode]:checked').value
get('create').onclick = () => {
  const mode = chosenMode()
  send('create',teamMode(mode) ? {mode,maxPlayers:Number(get('maxPlayers').value)} : {mode})
}
get('startTeam').onclick = () => send('start')
function modeChanged() {
  const solo = get('modeSolo').checked
  get('sizePicker').hidden = !teamMode(chosenMode())
  get('create').firstChild.textContent = solo ? 'Play solo' : 'Create room'
  icon(get('create').querySelector('i'),solo ? 'right' : 'plus')
}
document.querySelector('.modes').onchange = modeChanged
window.addEventListener('pageshow',modeChanged)
get('code').oninput = e => { e.target.value = e.target.value.replace(/[^a-z0-9]/gi,'').toUpperCase() }
get('join').onsubmit = e => {
  e.preventDefault()
  const code = get('code').value.trim()
  if (code.length !== 6) return toast('Enter a six-character room code.')
  send('join',{code})
}
document.querySelectorAll('[data-leave]').forEach(btn => {
  btn.onclick = () => {
    if (!online) {
      clearRoom()
      session = null
      show('signin')
      link.signOut()
      return
    }
    pausedHere = false
    if (modal.open) closeModal()
    send('leave')
  }
})
async function copy(value, label) {
  try {
    await navigator.clipboard.writeText(value)
    toast(label+' copied')
  } catch {
    const input = get('manualCopy')
    input.hidden = false
    input.value = value
    input.select()
    toast('Select and copy the highlighted text.')
  }
}
get('invite').onclick = () => copy(gameLink(room.code),'Invite link')
get('showQr').onclick = () => { showCode(room.code); updateInviteCount(room) }
get('showPlayQr').onclick = () => showCode()
get('copy').onclick = () => copy(room.code,'Room code')
get('badgeLink').onclick = () => copy(badgeLink,'Badge link for a spare screen')
function setup() {
  get('safe').checked = get('consent').checked = false
  get('consent').parentElement.hidden = !isTag()
  get('continue').disabled = true
  show('safety')
}
get('setup').onclick = setup
document.querySelectorAll('[data-back]').forEach(btn => {
  btn.onclick = () => {
    if (isSolo()) return get('quit').click()
    endTracking()
    aim.disable()
    show('lobby')
  }
})
const agreed = () => get('safe').checked && (!isTag() || get('consent').checked)
get('safe').onchange = get('consent').onchange = () => { get('continue').disabled = !agreed() }
function cameraChoice() {
  cameraAttempt++
  stopCamera()
  const supported = !!(isSecureContext && navigator.mediaDevices?.getUserMedia)
  get('useCamera').disabled = !supported
  get('cameraHint').hidden = supported
  get('cameraHint').textContent = (isSecureContext ? 'No camera support here.' :
    'Camera access needs HTTPS or localhost.') + (isTag() ? ' Leave the room and choose Remote duel to play without a camera.' : ' Try the virtual arena.')
  get('laserInstructions').hidden = !isTag()
  get('useArena').hidden = isTag()
  get('remoteInstructions').hidden = room.mode !== 'arena'
  get('soloInstructions').hidden = !isSolo()
  get('teamInstructions').hidden = !isCoop()
  if (isCoop()) {
    get('teamGoal').textContent = room.mode === 'zombies' ?
      'Stop the robotic zombies together before they get close enough to strike.' :
      'Clear the skies together. Take out drones before they fire at your team.'
  }
  get('tagInstructions').hidden = room.mode !== 'tag'
  get('duoInstructions').hidden = !isDuo()
  get('viewTitle').textContent = isDuo() ? 'Camera setup' : isTag() ? 'Scan your rival' : isSurvival() ? MODE_NAMES[room.mode] : 'Choose your view'
  show('camera')
}
get('continue').onclick = () => { if (agreed()) cameraChoice() }
get('changeView').onclick = cameraChoice
function ready(virtual) {
  const laser = isTag()
  const duo = isDuo()
  const canvas = get('testShield')
  canvas.hidden = !laser
  canvas.parentElement.classList.remove('locked')
  canvas.parentElement.classList.toggle('tracking',laser)
  get('readyTitle').textContent = duo ? 'Confirm partner' : laser ? 'Shield check' : isCoop() ? 'Survive together' : isSolo() ? 'Survive the waves' : 'Ready check'
  get('readyUp').firstChild.textContent = duo ? 'Confirm & ready' : isSolo() ? 'Start wave 1' : "I'm ready"
  get('readyUp').disabled = laser
  get('readyHint').textContent = duo ? 'Check that the shield is on '+room.players[1-seat()].name+' alone. Confirm once for this room. Tracking resumes automatically.' :
    laser ? 'Keep your partner’s shoulders, badge and hips visible. Center their shield until it turns green.' :
    isCoop() ? 'Orange means take cover. Blue marks a threat to a teammate. Tap a downed teammate and hold Revive for 2.5 seconds, or clear the wave.' :
    isSolo() ? 'Hold Cover for orange attacks. Each drone earns 100 points. Tap Grenade to spend 300 points and blast a group.' :
    'Stay in place. Face a clear spot and center your aim when the countdown starts.'
  show('ready')
  if (!laser) {
    get('aimHint').textContent = (virtual ? 'Virtual arena' : 'Camera AR') +
      ' · ' + (aim.tracking ? 'Turn to aim' : settings.motion ? 'Turn or swipe the Aim pad' : 'Swipe the Aim pad') + '.'
    return
  }
  useFeed(false)
  const badge = duo ? null : room.badges[1-seat()]
  const video = get('preview')
  previewShield = createShield(canvas)
  const tick = time => {
    const frame = tracker.read(video,badge,canvas.clientWidth,canvas.clientHeight)
    if (frame.status === 'error') {
      cameraChoice()
      cameraError(true)
      return
    }
    previewShield.draw({quad:frame.quad,visible:!!frame.quad,time,locked:frame.locked,preview:true})
    get('readyUp').disabled = !frame.locked || !frame.stable || !online || !room.players[1-seat()]?.connected
    const message = frame.locked ? (duo ? 'Shield ready' : 'Shield detected · #'+badge) : hint(frame.status,badge)
    if (get('aimHint').textContent !== message) get('aimHint').textContent = message
    canvas.parentElement.classList.toggle('locked',!!frame.locked)
    previewFrame = requestAnimationFrame(tick)
  }
  previewFrame = requestAnimationFrame(tick)
}
function cameraError(tracking) {
  get('cameraHint').hidden = false
  get('useCamera').disabled = false
  get('cameraHint').textContent = tracking ?
    'Tracking couldn’t start. Retry with a current browser and a stable connection, or create a Remote duel.' :
    'Camera unavailable. Allow access in your browser settings and retry' + (isTag() ? '.' : ', or use the virtual arena.')
}
function cameraLost() {
  if (!isTag()) {
    toast('Camera disconnected. Using the virtual arena.')
    if (home.dataset.view === 'ready' && !home.hidden) ready(true)
  } else if (game.active) recover()
  else if (home.dataset.view === 'lobby') toast('Camera disconnected. Restore it when the match starts.')
  else { cameraChoice(); cameraError(false) }
}
get('useCamera').onclick = async () => {
  const attempt = ++cameraAttempt
  const laser = isTag()
  get('useCamera').disabled = true
  get('cameraHint').textContent = 'Waiting for camera permission…'
  get('cameraHint').hidden = false
  if (!laser && settings.motion) aim.enable()
  let tracking = false
  try {
    if (!await enableCamera(cameraLost)) return
    if (laser) {
      tracking = true
      get('cameraHint').textContent = 'Loading on-device body tracking…'
      await tracker.load()
    }
    if (attempt === cameraAttempt) ready(false)
  } catch (error) {
    if (attempt !== cameraAttempt) return
    console.warn('Camera request failed',error.name,error.message)
    stopCamera()
    cameraError(tracking)
  }
}
get('useArena').onclick = () => {
  if (isTag()) return
  cameraAttempt++
  stopCamera()
  if (settings.motion) aim.enable()
  ready(true)
}
get('readyUp').onclick = () => {
  if (isDuo()) {
    const canvas = get('testShield')
    const frame = tracker.read(get('preview'),null,canvas.clientWidth,canvas.clientHeight)
    if (!room.players[1-seat()]?.connected || !tracker.confirmPartner(frame)) return
  }
  if (!agreed() || (isTag() && (!tracker.ready || !cameraActive())) ||
      !send('ready',{weapon:selectedWeapon(),consent:isTag()})) return
  startLandscape()
  audio.play('ready')
  if (!isSolo()) show('lobby')
}
function recover() {
  if (!game.active || !isTag() || !get('tagRestore').hidden) return
  game.release()
  tracker.reset()
  get('tagRestore').hidden = false
  get('restoreHint').textContent = 'Stay in a safe, open area. Enable your camera to resume laser tag with your opponent.'
  if (modal.open) closeModal()
  if (room.phase !== 'finished') send('pause',{value:true})
}
get('restoreCamera').onclick = async () => {
  const attempt = ++cameraAttempt
  const button = get('restoreCamera')
  button.disabled = true
  get('restoreHint').textContent = 'Restoring camera and shield tracking…'
  try {
    if (!await enableCamera(cameraLost,true)) return
    await tracker.load()
    if (attempt !== cameraAttempt) return
    get('tagRestore').hidden = true
    if (room.phase !== 'finished') send('pause',{value:false})
  } catch {
    if (attempt !== cameraAttempt) return
    stopCamera()
    get('restoreHint').textContent = 'Check camera permission and your connection, then try again.'
  } finally { button.disabled = false }
}
