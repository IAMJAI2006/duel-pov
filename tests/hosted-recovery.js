// BASE_URL=https://your-host.example node tests/hosted-recovery.js
import assert from 'node:assert/strict'
import { on, once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { WebSocket } from 'ws'

if (!process.env.BASE_URL) throw new Error('Set BASE_URL to the hosted game origin.')
const { origin } = new URL(process.env.BASE_URL)
const endpoint = new URL('/api/ws', origin)
endpoint.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:'
const sockets = new Set()

async function connect(name, token) {
  const ws = new WebSocket(endpoint, { origin, handshakeTimeout: 15_000 })
  sockets.add(ws)
  await once(ws, 'open')
  const messages = on(ws, 'message', { close: ['close'] })
  const send = (type, fields) => ws.send(JSON.stringify({ type, ...fields }))

  // Keep the surviving clients active exactly as in the mobile browser.
  const ping = setInterval(()=>{ if (ws.readyState === 1) send('ping', {time:Date.now()}) },2800)
  ws.once('close',()=>clearInterval(ping))
  async function next(type, phase) {
    const label = name + ' awaiting ' + (phase || type)
    const timer = setTimeout(() => ws.terminate(), 25_000)
    try {
      while (true) {
        const { done, value } = await messages.next()
        if (done) throw new Error(label + ': timed out or disconnected')
        let event
        try {
          event = JSON.parse(value[0])
        } catch {
          throw new Error(label + ': invalid message')
        }
        if (event.type === type && (!phase || event.room?.phase === phase)) return event
        if (event.type === 'error') throw new Error(label + ': ' + event.code)
      }
    } finally {
      clearTimeout(timer)
    }
  }

  send('login', token ? { token } : { name })
  const session = await next('session')
  assert.ok(session.id && session.token, 'Missing guest credentials')
  return {
    ws, send, next, session,
    async room(phase) { return (await next('state', phase)).room },
    async leave() { send('leave'); await next('left') }
  }
}

async function start(client, hp) {
  const countdown = await client.room('countdown')
  assert.ok(countdown.countdown > 0)
  assert.deepEqual(countdown.players.map(p => p.hp), hp)
  const active = await client.room('active')
  assert.equal(active.round, 1)
  assert.deepEqual(active.players.map(p => p.connected), [true, true])
  assert.deepEqual(active.players.map(p => p.hp), hp)
  return active
}

try {
  console.log('Checking recovery on', origin)
  const [host, guest, third] = await Promise.all([connect('Nova'), connect('Jet'), connect('Iris')])
  host.send('create')
  const { code } = await host.room('lobby')
  assert.match(code, /^[A-HJ-NP-Z2-9]{6}$/)
  guest.send('join', { code })
  for (const client of [host, guest]) {
    const lobby = await client.room('lobby')
    assert.deepEqual(lobby.players.map(p => p.name), ['Nova', 'Jet'])
    assert.ok(lobby.players.every(p => p.connected))
  }
  third.send('join', { code })
  assert.equal((await third.next('error')).code, 'ROOM_FULL')
  console.log('Two guests connected. Third player correctly rejected.')

  host.send('ready')
  guest.send('ready')
  await Promise.all([start(host, [100, 100]), start(guest, [100, 100])])

  // First aim off target, then aim at the drone. The server must ignore
  // client-supplied hit flags, damage, shot coordinates, and target identity.
  let beforeDrop
  for (const hit of [false, true]) {
    host.send('aim', { x: hit ? 0 : .4, y: 0 })
    host.send('fire', { ammo: 99, hit: !hit, damage: 999, target: host.session.id, x: 0, y: 0 })
    for (const client of [host, guest]) {
      const shot = await client.next('shot')
      assert.equal(shot.by, host.session.id)
      assert.equal(shot.hit, hit)
      beforeDrop = await client.room('active')
      assert.deepEqual(beforeDrop.players.map(p => p.hp), [100, hit ? 90 : 100])
      assert.equal(beforeDrop.winner, null)
      assert.deepEqual(beforeDrop.players.map(p=>p.ammo),[hit ? 10 : 11,12])
    }
    if (!hit) await delay(380)
  }
  console.log('Countdown and server-authoritative miss and 10 HP hit verified.')

  guest.ws.terminate()
  const paused = await host.room('paused')
  assert.deepEqual(paused.players.map(p => p.connected), [true, false])
  assert.deepEqual(paused.players.map(p => p.hp), [100, 90])
  host.send('fire')
  const resumed = await connect('Returning guest', guest.session.token)
  assert.equal(resumed.session.id, guest.session.id)
  assert.equal(resumed.session.name, 'Jet')
  assert.equal(resumed.session.room, code)
  const active = await Promise.all([start(host, [100, 90]), start(resumed, [100, 90])])
  const publicStats = room => room.players.map(({ id, name, score, hp, ammo, x, y }) => [id, name, score, hp, ammo, x, y])
  for (const room of active) {
    assert.equal(room.code, code)
    assert.deepEqual(publicStats(room), publicStats(beforeDrop))
  }
  console.log('Abrupt disconnect paused play. Session, score, positions, ammo and HP survived resumption.')

  host.send('reload',{reloadDuration:0,ammo:99})
  const swap=await host.room('active')
  assert.equal(swap.players[0].ammo,10)
  assert.equal(swap.players[0].reloadMs,1600)
  host.send('fire',{ammo:12,hit:true})
  const loaded=await host.room('active')
  assert.equal(loaded.players[0].ammo,12)
  assert.equal(loaded.players[0].reloadMs,0)
  assert.equal(loaded.players[1].hp,90)
  console.log('Hosted magazine swap finished and rejected fire during reload.')

  await resumed.leave()
  assert.equal((await host.room('lobby')).players.length, 1)
  third.send('join', { code })
  for (const client of [host, third]) {
    const lobby = await client.room('lobby')
    assert.deepEqual(lobby.players.map(p => p.name), ['Nova', 'Iris'])
    assert.deepEqual(lobby.players.map(p => p.hp), [100, 100])
  }
  await third.leave()
  await host.leave()
  resumed.send('join', { code })
  assert.equal((await resumed.next('error')).code, 'NOT_FOUND')
  console.log('Replacement seat, reset health and empty room removal verified.')
} finally {
  for (const ws of sockets) ws.terminate()
}
