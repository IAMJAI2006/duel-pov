// node tests/hosted-rewards.js starts a temporary local game.
// BASE_URL=https://your-host.example node tests/hosted-rewards.js checks a deployed game.
import assert from 'node:assert/strict'
import { on, once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { WebSocket } from 'ws'
import { createGameServer } from '../server/index.js'

let server, origin, endpoint
const sockets = new Set()

async function connect(name, token) {
  const ws = new WebSocket(endpoint, { origin, handshakeTimeout: 20000 })
  sockets.add(ws)
  await once(ws, 'open')
  const messages = on(ws, 'message', { close: ['close'] })
  const send = (type, fields) => ws.send(JSON.stringify({ type, ...fields }))
  const ping = setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) send('ping', { time: Date.now() })
  }, 2600)
  ws.once('close', () => {
    clearInterval(ping)
    sockets.delete(ws)
  })

  let status = 'signing in'
  async function next(type, match = () => true, label = type) {
    const timer = setTimeout(() => ws.terminate(), 30000)
    try {
      for (;;) {
        const { value, done } = await messages.next()
        if (done) throw new Error(name + ' disconnected or timed out waiting for ' + label + ' (' + status + ')')
        const message = JSON.parse(value[0])
        if (message.type === 'state') {
          const { mode, phase, wave, kills } = message.room
          status = [mode, phase, 'wave ' + wave, kills + ' kills'].join(', ')
        }
        if (message.type === type && match(message)) return message
        if (message.type === 'error') throw new Error(name + ' received ' + message.code + ' awaiting ' + label)
      }
    } finally {
      clearTimeout(timer)
    }
  }
  send('login', token ? { token } : { name })
  const session = await next('session')
  assert.ok(session.id && session.token, 'Missing guest credentials')
  return {
    send, next, session,
    drop: () => ws.terminate(),
    async state(phase, predicate = () => true) {
      return (await next('state', m => m.room.phase === phase && predicate(m.room), phase)).room
    },
    async leave() { send('leave'); await next('left') }
  }
}

async function stateForAll(players, phase, predicate) {
  const rooms = await Promise.all(players.map(p => p.state(phase, predicate)))
  for (const room of rooms.slice(1)) assert.deepEqual(room, rooms[0])
  return rooms[0]
}

async function action(players, actor, target, pulse = false) {
  const { yaw: x, pitch: y } = target
  actor.send('aim', { x, y })
  actor.send(pulse ? 'grenade' : 'fire')
  const shots = await Promise.all(players.map(p => p.next('shot')))
  const shot = shots[0]
  for (const other of shots.slice(1)) assert.deepEqual(other, shot)
  assert.equal(shot.by, actor.session.id)
  assert.equal(shot.hit, true)
  if (pulse) {
    assert.equal(shot.grenade, true)
    assert.deepEqual([shot.x, shot.y], [x, y])
  } else {
    assert.equal(shot.droneId, target.id)
    assert.equal(shot.grenade, undefined)
  }
  // Each server shot is immediately followed by its committed snapshot.
  const room = await stateForAll(players, 'active')
  return { room, shot }
}

const balances = room => room.players.map(p => [p.score, p.points, p.earned])
async function checkDeleted(guest, code) {
  guest.send('join', { code })
  assert.equal((await guest.next('error')).code, 'NOT_FOUND')
}

async function teamRun(mode, host, guest) {
  const team = [host, guest]
  host.send('create', { mode, maxPlayers: 2 })
  const { code } = await host.state('lobby')
  guest.send('join', { code })
  const lobby = await stateForAll(team, 'lobby', r => r.players.length === 2)
  assert.equal(lobby.mode, mode)
  assert.deepEqual(balances(lobby), [[0, 0, 0], [0, 0, 0]])
  assert.ok(lobby.players.every(p => p.connected))
  host.send('ready', { weapon: 'heavy' })
  guest.send('ready', { weapon: 'pistol' })
  await stateForAll(team, 'countdown')
  let room = await stateForAll(team, 'active')
  assert.equal(room.drones.length, 3)

  // The guest tags the first enemy for 10 HP, leaving the host to finish it.
  room = (await action(team, guest, room.drones[0])).room
  assert.equal(room.drones[0].hp, 10)
  assert.deepEqual(balances(room), [[0, 0, 0], [0, 0, 0]])
  for (let i = 1; i <= 3; i++) {
    if (i > 1) await delay(630)
    room = (await action(team, host, room.drones[0])).room
    assert.equal(room.wave, 1)
    assert.equal(room.kills, i)
    assert.deepEqual(balances(room), [[i, 100 * i, 100 * i], [0, 25, 25]])
  }
  console.log(mode, 'both players confirmed three kills and a 25-point assist')

  room = await stateForAll(team, 'active', r => r.wave === 2)
  assert.equal(room.drones.length, 4)
  const front = room.drones.slice(0, 3).map(d => d.id)
  host.send('reload')
  const blast = await action(team, host, { yaw: 0, pitch: 0 }, true)
  assert.deepEqual(blast.shot.affected, front)
  assert.equal(blast.room.drones.length, 1)
  assert.equal(blast.room.kills, 6)
  assert.deepEqual(balances(blast.room), [[6, 0, 300], [0, 25, 25]])
  const buyer = blast.room.players[0]
  assert.ok(buyer.reloadMs > 0 && buyer.ammo === 3, 'Pulse must work while the heavy blaster reloads')
  assert.ok(Math.abs(buyer.grenadeMs - 4000) <= 1)
  assert.equal(blast.room.players[1].grenadeMs, 0)
  console.log(mode, 'both players confirmed one paid pulse, three explosive kills and unchanged earnings')

  host.drop()
  await guest.state('paused', r => !r.players[0].connected)
  const resumed = await connect('Returning host', host.session.token)
  assert.equal(resumed.session.id, host.session.id)
  assert.equal(resumed.session.room, code)
  assert.equal(resumed.session.name, host.session.name)
  const recovered = [resumed, guest]
  await stateForAll(recovered, 'countdown')
  const active = await stateForAll(recovered, 'active')
  assert.deepEqual(balances(active), balances(blast.room))
  assert.equal(active.wave, 2)
  assert.equal(active.kills, 6)
  assert.equal(active.players[0].ammo, 6)
  await guest.leave()
  const reset = await resumed.state('lobby')
  assert.deepEqual(balances(reset), [[0, 0, 0]])
  assert.equal(reset.kills, 0)
  await resumed.leave()
  await checkDeleted(guest, code)
  console.log(mode, 'verified guest recovery, run reset and empty room removal')
  return resumed
}

async function soloRun(host, guest) {
  host.send('create', { mode: 'solo' })
  const { code } = await host.state('lobby')
  guest.send('join', { code })
  assert.equal((await guest.next('error')).code, 'ROOM_FULL')
  host.send('ready', { weapon: 'heavy' })
  let room = await host.state('active')
  assert.deepEqual(balances(room), [[0, 0, 0]])
  // Solo starts with two 20 HP enemies. The third kill takes two heavy hits.
  for (let wave = 1; wave <= 2; wave++) {
    if (wave === 2) room = await host.state('active', r => r.wave === 2)
    room = (await action([host], host, room.drones[0])).room
    await delay(630)
    room = (await action([host], host, room.drones[0])).room
  }
  assert.deepEqual(balances(room), [[3, 300, 300]])
  const target = room.drones[0]
  const blast = await action([host], host, target, true)
  assert.deepEqual(blast.shot.affected, [target.id])
  assert.deepEqual(balances(blast.room), [[4, 0, 300]])
  assert.equal(blast.room.kills, 4)
  await host.leave()
  await checkDeleted(guest, code)
  console.log('solo verified three earned kills, a noncentral pulse and room removal')
}

try {
  if (process.env.BASE_URL) origin = new URL(process.env.BASE_URL).origin
  else {
    server = createGameServer({ env: {} })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    origin = 'http://127.0.0.1:' + server.address().port
  }
  endpoint = new URL('/api/ws', origin)
  endpoint.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:'
  console.log('Checking survival rewards on', origin)
  let host = await connect('Nova')
  const guest = await connect('Jet')
  for (const mode of ['coop', 'zombies']) host = await teamRun(mode, host, guest)
  await soloRun(host, guest)
} finally {
  for (const ws of sockets) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'leave' }))
      ws.close()
      setTimeout(() => ws.terminate(), 2000).unref()
    } else ws.terminate()
  }
  if (server) await new Promise(resolve => server.close(resolve))
}
