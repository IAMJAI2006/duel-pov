import { icon } from './icons.js'
import { teamMode } from './modes.js'

const get = id => document.getElementById(id)

export function roomFull(room) {
  return room.players.length >= (room.maxPlayers ?? 2)
}

function playerRow(player,self,online,team,isHost) {
  const row = document.createElement('div')
  if (team && !player) {
    row.className = 'open-seat'
    row.textContent = 'Open seat'
    return row
  }
  row.className = 'player'
  row.innerHTML = '<i></i><strong></strong><span class="status"></span>'
  icon(row.querySelector('i'),isHost ? 'crown' : 'player')
  const name = row.querySelector('strong')
  name.textContent = player ? player.name + (player === self ? ' (you)' : '') : 'Waiting for player'
  name.title = name.textContent
  const label = row.querySelector('.status')
  label.classList.toggle('active',!!player?.connected && online)
  const ready = player?.ready && player.connected && online
  row.classList.toggle('ready',!!ready)
  label.textContent = !player ? 'Open' : !online || !player.connected ? 'Reconnecting' :
    ready ? (team ? 'Ready' : 'Connected · Ready') : 'Connected'
  if (isHost) {
    row.classList.add('host')
    const crown = row.querySelector('i')
    crown.title = 'Room host'
    crown.setAttribute('aria-label','Room host')
    crown.setAttribute('role','img')
  }
  return row
}

export function showPlayers(room,self,online) {
  const team = teamMode(room.mode)
  const players = room.players, limit = room.maxPlayers ?? 2
  const full = roomFull(room)
  get('lobby').classList.toggle('team-lobby',team)
  get('teamCount').hidden = get('teamPanel').hidden = !team
  get('lobbyHint').hidden = team
  get('showQr').hidden = full
  get('invite').hidden = team && full
  get('copy').hidden = team && full
  get('setup').hidden = false
  get('startTeam').hidden = true
  const rows = Array.from({length:limit},(_,i) =>
    playerRow(players[i], self, online, team, team && players[i]?.id === room.hostId))
  document.querySelector('.pilots').replaceChildren(...rows)
  if (!team) return

  const n = players.length, ready = players.filter(p => p.ready && p.connected).length
  const isHost = room.hostId === self.id
  const host = players[0]
  const hostStart = self.ready && isHost && n >= 2 && !full
  get('seatsUsed').textContent = n+' / '+limit+' players'
  get('readyCount').textContent = ready+' ready'
  const setup = get('setup')
  setup.hidden = hostStart
  setup.disabled = self.ready || !online
  setup.firstChild.textContent = self.ready ? 'Ready' : 'Set up game'
  const start = get('startTeam')
  start.hidden = !hostStart
  start.disabled = !online || ready !== n
  start.firstChild.textContent = 'Start with '+n+' players'
  const hint = !online ? 'Reconnecting to your room…' :
    n === 1 ? 'Share the QR or link. You can start with 2 or more players.' :
    players.some(p => !p.connected) ? 'Waiting for teammates to reconnect…' :
    full ? 'The countdown starts when everyone is ready.' :
    !isHost ? host.name+' can start when everyone is ready.' :
    ready === n ? 'Start now or invite more friends before the countdown.' :
    'You’re the host. Start once everyone here is ready.'
  if (get('teamPanel').textContent !== hint) get('teamPanel').textContent = hint
  if (get('qrDialog').open) updateInviteCount(room)
}

export function updateInviteCount(room) {
  if (!teamMode(room.mode)) return
  get('qrCaption').textContent = room.code+' · '+room.players.length+' / '+room.maxPlayers+' joined'
}
