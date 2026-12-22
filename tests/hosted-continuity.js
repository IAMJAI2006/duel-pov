// node tests/hosted-continuity.js
// BASE_URL=https://your-host.example node tests/hosted-continuity.js
// Use the same wire protocol, real-time clocks and cooldowns in both cases.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { WebSocket } from 'ws'
import { createGameServer } from '../server/index.js'

const pilot = (room, client) => room.players.find(p => p.id === client.id)
const all = (clients, run) => Promise.all(clients.map(run))

async function run(origin, mode) {
  const endpoint = new URL('/api/ws', origin)
  endpoint.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:'
  const sockets = new Set()
  let failure, dropped, cleaning = false

  async function connect(name, token) {
    const ws = new WebSocket(endpoint, { origin, handshakeTimeout: 15000 })
    sockets.add(ws)
    const inbox = []
    let waiting, playing = !!token
    const send = (type, data) => ws.send(JSON.stringify({ type, ...data }))
    const notify = () => waiting?.()
    ws.on('error', notify)
    ws.on('close', notify)
    ws.on('message', data => {
      try {
        const event = JSON.parse(data)
        if (event.type === 'error') assert.fail(name+' received '+event.code)
        if (!cleaning && event.type === 'state') {
          const room = event.room
          if (room.phase === 'active') playing = true
          // Inspect every state on arrival, including snapshots between two
          // awaited conditions. Even a one-frame pause must fail the test.
          if (playing) {
            assert.equal(room.phase, 'active', mode+' changed to '+room.phase+' for '+name)
            assert.equal(room.round, 1)
            assert.equal(room.countdown, 0)
            assert.ok(room.players.every(p => !p.paused), name+' saw a paused pilot')
          }
        }
        if (event.type !== 'pong') inbox.push(event)
      } catch (error) {
        failure ??= error
      }
      notify()
    })
    await once(ws, 'open')
    const ping = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) send('ping', { time: Date.now() })
    }, 2800)
    ws.once('close', () => clearInterval(ping))

    async function next(type, matches = () => true) {
      const timeout = setTimeout(() => {
        failure ??= new Error(mode+' '+name+' timed out waiting for '+type)
        notify()
      }, 20000)
      try {
        for (;;) {
          if (failure) throw failure
          while (inbox.length) {
            const event = inbox.shift()
            if (event.type === type && matches(event)) return event
          }
          assert.equal(ws.readyState, WebSocket.OPEN, name+' disconnected awaiting '+type)
          await new Promise(resolve => { waiting = resolve })
        }
      } finally {
        clearTimeout(timeout)
        waiting = undefined
      }
    }

    send('login', token ? { token } : { name })
    const session = await next('session')
    assert.ok(session.token && session.id)
    return {
      id: session.id, session, ws, send, next,
      async state(check) { return (await next('state', e => check(e.room))).room },
      async leave() {
        send('leave')
        await next('left')
        ws.close()
      }
    }
  }

  const shared = async (clients, check) => {
    const rooms = await all(clients, c => c.state(check))
    for (const room of rooms) assert.equal(room.mode, mode)
    return rooms[0]
  }
  async function ignorePause(clients) {
    // A following cover command is an ordered barrier on the same socket.
    const sender = clients[0]
    sender.send('pause', { value: true })
    for (const value of [true, false]) {
      sender.send('cover', { value })
      await shared(clients, room => pilot(room, sender)?.cover === value)
    }
  }
  async function advancing(clients, before) {
    const enemy = before.drones[0]
    return shared(clients, room => room.drones.some(d => d.id === enemy.id && d.yaw !== enemy.yaw))
  }
  async function kill(clients, shooter, before) {
    const enemy = before.drones[0]
    const initial = pilot(before, shooter)
    shooter.send('aim', { x: enemy.yaw, y: enemy.pitch })
    shooter.send('fire')
    await all(clients, async c => {
      const shot = await c.next('shot')
      assert.equal(shot.by, shooter.id)
      assert.equal(shot.hit, true)
      assert.equal(shot.droneId, enemy.id)
    })
    const states = await all(clients, c => c.state(room => room.kills > before.kills))
    for (const state of states) {
      const after = pilot(state, shooter)
      assert.equal(state.kills, before.kills + 1)
      assert.ok(!state.drones.some(d => d.id === enemy.id))
      assert.equal(after.ammo, initial.ammo - 1)
      assert.equal(after.score, initial.score + 1)
      assert.equal(after.points, initial.points + 100)
      assert.equal(after.earned, initial.earned + 100)
    }
    return states[0]
  }

  try {
    const [host, second, last] = await all(['Nova', 'Jet', 'Iris'], name => connect(name))
    const team = [host, second, last]
    host.send('create', { mode, maxPlayers: 3 })
    const { code } = await host.state(room => room.phase === 'lobby')
    for (const client of [second, last]) {
      client.send('join', { code })
      await host.state(room => room.players.some(p => p.id === client.id))
    }
    await shared([second, last], room => room.players.length === 3 && room.players.every(p => p.connected))
    for (const client of team) client.send('ready', { weapon: 'heavy' })
    await shared(team, room => room.phase === 'countdown')
    const initial = await shared(team, room => room.phase === 'active')
    assert.equal(initial.hostId, host.id)
    assert.equal(initial.wave, 1)
    assert.equal(initial.drones.length, 4)
    await ignorePause(team)
    await kill(team, host, initial)

    dropped = host.session.token
    host.ws.terminate()
    const peers = [second, last]
    const offline = await shared(peers, room => pilot(room, host)?.connected === false)
    assert.equal(offline.kills, 1)
    await kill(peers, second, await advancing(peers, offline))
    const resumed = await connect('Returning host', dropped)
    dropped = undefined
    assert.equal(resumed.id, host.id)
    assert.equal(resumed.session.room, code)
    const restored = await shared([resumed, ...peers], room =>
      room.players.length === 3 && room.players.every(p => p.connected))
    assert.equal(restored.kills, 2)
    for (const p of [resumed, second]) {
      const { points, earned, score, ammo } = pilot(restored, p)
      assert.deepEqual([points, earned, score, ammo], [100, 100, 1, 5])
    }
    console.log(mode, 'host disconnect, continuing fire and immediate recovery passed')

    await resumed.leave()
    const pair = await shared(peers, room => room.players.length === 2)
    assert.equal(pair.hostId, second.id)
    assert.equal(pair.kills, 2)
    await ignorePause(peers)
    await kill(peers, last, await advancing(peers, pair))
    await second.leave()
    const alone = await last.state(room => room.players.length === 1)
    assert.equal(alone.hostId, last.id)
    assert.equal(alone.kills, 3)
    assert.equal(pilot(alone, last).points, 100)
    await ignorePause([last])
    await delay(600) // 550 ms heavy blaster cooldown.
    const clear = await kill([last], last, await advancing([last], alone))
    assert.ok(clear.nextWaveMs > 0)
    const wave = await last.state(room => room.wave === 2)
    assert.equal(wave.kills, 4)
    assert.equal(pilot(wave, last).points, 200)
    assert.ok(wave.drones.length > 0)
    await advancing([last], wave)
    await last.leave()
    if (failure) throw failure
    console.log(mode, 'pause ignored, two departures, sole survivor and next wave passed')
  } finally {
    // On failure, release even the abruptly disconnected guest's reserved seat.
    cleaning = true
    if (dropped) {
      failure = undefined
      await connect('Cleanup', dropped).catch(() => {})
    }
    await Promise.allSettled([...sockets].map(async ws => {
      if (ws.readyState !== WebSocket.OPEN) return
      const ack = new Promise(resolve => ws.on('message', data => {
        try { if (JSON.parse(data).type === 'left') resolve() } catch { /* Terminate below. */ }
      }))
      ws.send(JSON.stringify({ type: 'leave' }))
      await Promise.race([ack, delay(2000, undefined, { ref: false })])
    }))
    for (const ws of sockets) ws.terminate()
  }
}

let server
try {
  let origin = process.env.BASE_URL
  if (!origin) {
    server = createGameServer({ env: {} })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    origin = 'http://127.0.0.1:'+server.address().port
  }
  for (const mode of ['coop', 'zombies']) await run(new URL(origin).origin, mode)
} finally {
  if (server?.listening) await new Promise(resolve => server.close(resolve))
}
