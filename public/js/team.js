import { audio } from './audio.js'
import { icon } from './icons.js'

const get = id => document.getElementById(id)
const rows = new Map()
let chosen, target, summary

function text(el, value) {
  if (el.textContent !== String(value)) el.textContent = value
}

function progress(el,ms) {
  const ratio = ms > 0 ? Math.min(1,Math.max(0,1-ms/2500)) : 0
  el.querySelector('.rescue-meter > *').style.transform = 'scaleX('+ratio+')'
}

function action(player) {
  return player.connected === false ? 'Offline' : !player.hp ? 'Down' :
    player.reviveMs > 0 ? 'Reviving' : player.cover ? 'Cover' : player.reloadMs > 0 ? 'Reload' : ''
}

function expand(open) {
  get('squad').classList.toggle('expanded',open)
  summary.setAttribute('aria-expanded',String(open))
}

function setupRoster(players) {
  // Keep the same touch targets between snapshots. Never reorder teammates
  // while aiming or when a revive is claimed by a different player.
  if (summary && players.length === rows.size && players.every(p => rows.has(p.id))) return
  rows.clear()
  const squad = get('squad')
  squad.innerHTML = '<button type="button" class="squad-toggle" aria-controls="mateList"><i></i><b></b><span></span></button>' +
    '<div class="mate-list" id="mateList" role="group" aria-label="Teammates"></div>'
  summary = squad.querySelector('button')
  icon(summary.querySelector('i'),'team')
  summary.onclick = () => expand(!squad.classList.contains('expanded'))
  expand(false)
  for (const player of players) {
    const el = document.createElement('button')
    el.type = 'button'
    el.dataset.player = player.id
    el.innerHTML = '<b class="mate-name"></b><strong class="mate-hp"></strong>' +
      '<span class="mate-action"></span><span class="mate-kills"><i></i><span></span></span>' +
      '<span class="mate-track"><i></i></span>'
    icon(el.querySelector('.mate-kills i'),'focus')
    rows.set(player.id,{
      el, name:el.querySelector('b'), hp:el.querySelector('strong'),
      status:el.querySelector('.mate-action'), kills:el.querySelector('.mate-kills span'),
      meter:el.querySelector('.mate-track i')
    })
    get('mateList').append(el)
  }
}

// The hold control reads the current choice at pointer-down. A change of
// selection never starts healing and never transfers an in-progress hold.
export function reviveTarget() {
  return target?.id
}

function showRevive(me,many) {
  const button = get('revive')
  button.hidden = !target
  button.disabled = !target || me.cover
  let name = button.querySelector('.revive-name')
  if (many && !name) {
    name = document.createElement('b')
    name.className = 'revive-name'
    get('reviveLabel').after(name)
  }
  if (name) {
    name.hidden = !many
    text(name,target?.name || '')
  }
  const label = me.cover ? 'Release cover' :
    me.reviveMs > 0 ? 'Reviving '+(me.reviveMs/1000).toFixed(1)+'s' : 'Hold to revive'
  text(get('reviveLabel'),label)
  button.setAttribute('aria-label',label+' '+(target?.name || 'teammate'))
  progress(button,me.reviveMs)
}

function updateRoster(players,me,helpers,available) {
  setupRoster(players)
  const offline = players.filter(p => !p.connected).length
  const down = players.filter(p => p.connected && !p.hp).length
  text(summary.querySelector('b'),'Squad')
  text(summary.querySelector('span'),down ? down+' down' : offline ? offline+' offline' : players.length+' up')
  summary.classList.toggle('alert',!!down)
  for (const p of players) {
    const {el,name,hp,status,kills,meter} = rows.get(p.id)
    const helper = helpers.get(p.id)
    const free = available.includes(p)
    const selected = target?.id === p.id
    const state = helper ? 'Aid '+(helper.reviveMs/1000).toFixed(1)+'s' :
      selected ? 'Selected' : free ? 'Tap to select' : action(p)
    const points = p.score ?? 0
    el.classList.toggle('offline',!p.connected)
    el.classList.toggle('fallen',p.connected && !p.hp)
    el.classList.toggle('receiving',!!helper)
    el.classList.toggle('low-health',p.hp > 0 && p.hp < 25)
    el.disabled = !free || me.reviveMs > 0
    el.setAttribute('aria-pressed',String(selected))
    el.setAttribute('aria-label',[p.name,p.hp+' health',points+(points===1?' kill':' kills'),
      helper ? helper.name+' is reviving '+p.name : state,p.connected && !p.hp && !helper && state !== 'Down' ? 'Down' : ''].filter(Boolean).join(', '))
    text(name,p.name)
    text(hp,p.connected ? p.hp : '—')
    text(status,state)
    text(kills,points)
    meter.style.transform = 'scaleX('+(!p.connected ? 0 : helper ? 1-helper.reviveMs/2500 : p.hp/100)+')'
    el.onclick = () => {
      if (el.disabled || get('revive').classList.contains('pressed')) return
      chosen = p.id
      target = p
      updateRoster(players,me,helpers,available)
      showRevive(me,true)
      expand(false)
      audio.play('tap')
    }
  }
}

export function syncTeam(room,me,ally,previous) {
  const active = room.phase === 'active'
  const down = !me.hp && active
  const mates = room.players.filter(p => p.id !== me.id)
  const many = mates.length > 1
  if (active && previous?.phase === 'active') {
    // A teammate who leaves the room has not been knocked down.
    const before = new Map(previous.players.map(p => [p.id,p.hp]))
    if (room.players.some(p => p.hp > 0 && before.get(p.id) === 0)) audio.play('revive')
    if (room.players.some(p => !p.hp && before.get(p.id) > 0)) audio.play('down')
  }

  const helpers = new Map()
  for (const player of room.players) {
    if (player.reviveMs > 0 && player.hp) {
      const id = player.reviveTargetId ?? (!many ? (player.id === me.id ? ally?.id : me.id) : undefined)
      if (id != null) helpers.set(id,player)
    }
  }
  const available = active && !down ? mates.filter(p =>
    !p.hp && p.connected !== false && (!helpers.has(p.id) || helpers.get(p.id).id === me.id)) : []
  if (!available.some(p => p.id === chosen)) chosen = undefined
  const activeId = me.reviveMs > 0 ? me.reviveTargetId : undefined
  target = available.find(p => p.id === (activeId ?? chosen)) ?? available[0]

  get('game').classList.toggle('squad-play',many)
  get('squad').hidden = !many
  get('ally').hidden = many || !ally
  if (many) {
    updateRoster(mates,me,helpers,available)
    if (!active) expand(false)
  } else if (summary) {
    rows.clear()
    summary = undefined
    get('squad').replaceChildren()
  }
  if (!many && ally) {
    const offline = room.squad && !ally.connected
    get('ally').classList.toggle('fallen',!offline && !ally.hp)
    get('ally').classList.toggle('offline',!!offline)
    text(get('allyName'),ally.name)
    text(get('allyHp'),offline ? '—' : ally.hp)
    get('allyLife').style.width = (offline ? 0 : ally.hp)+'%'
    text(get('allyAction'),action(ally))
  }

  showRevive(me,many)
  const panel = get('downed')
  panel.hidden = !down
  get('game').classList.toggle('downed',down)
  if (down) {
    const helper = helpers.get(me.id)
    text(get('rescueHint'),helper ? helper.name+' is reviving you' :
      many || !ally ? 'A teammate can revive you. Clearing the wave also brings you back.' :
      'Return when '+ally.name+' revives you or clears the wave.')
    panel.querySelector('.rescue-meter').hidden = !helper
    progress(panel,helper?.reviveMs)
  }
}

export function teamResults(room,me) {
  const board = get('squadResults')
  const many = room.players.length > 2
  document.querySelector('.podium').hidden = many
  board.hidden = !many
  if (!many) return
  const entries = [...room.players].sort((a,b) => b.score-a.score)
  board.innerHTML = '<div class="squad-heading"><span>Squad</span><span>Kills</span></div>'
  const list = document.createElement('ol')
  for (const p of entries) {
    const row = document.createElement('li')
    row.classList.toggle('self',p.id === me.id)
    row.classList.toggle('offline',!p.connected)
    row.innerHTML = '<b></b><small>You</small><i></i><strong></strong>'
    text(row.querySelector('b'),p.connected ? p.name : p.name+' · Offline')
    row.querySelector('small').hidden = p.id !== me.id
    const tick = row.querySelector('i')
    tick.hidden = !p.ready || !p.connected
    if (!tick.hidden) {
      icon(tick,'check')
      tick.setAttribute('aria-label','Ready')
      tick.setAttribute('role','img')
    }
    text(row.querySelector('strong'),p.score ?? 0)
    list.append(row)
  }
  board.append(list)
}

export function clearTeam() {
  get('ally').hidden = get('downed').hidden = get('revive').hidden = true
  get('cover').disabled = false
  get('game').classList.remove('coop-mode','downed','zombie-mode','squad-play')
  get('squad').hidden = get('squadResults').hidden = true
  get('squad').replaceChildren()
  get('squadResults').replaceChildren()
  document.querySelector('.podium').hidden = false
  rows.clear()
  chosen = target = summary = undefined
}
