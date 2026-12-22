// A WebSocket may live on any Vercel instance. Each connection uses a direct
// PostgreSQL session so LISTEN remains attached to the right backend. Updates
// take a row lock per duel. PostgreSQL delivers notifications only after commit.
import { createHash, randomUUID } from 'node:crypto'
import pg from 'pg'
import { waitUntil } from '@vercel/functions'
import { GuestBook } from './auth.js'
import { Duel } from './duel.js'
import { WAVE_TICK_MS } from './combat.js'
import { cancelQueuedRevive } from './coop.js'
import { isTeamMode, isWaveMode } from './waves.js'
import { newCode, openSockets, send, creationError, entryError } from './multiplayer.js'

const grace = 60_000
const hash = value => createHash('sha256').update(value).digest('hex')
const userChannel = id => 'pilot_' + hash(id).slice(0,32)
const roomChannel = code => 'duel_' + code.toLowerCase()
const findSeat = (game, id) => game?.players.find(p => p.id === id)
let initialized = false

async function initialize(db) {
  if (initialized) return
  await db.query('BEGIN')
  try {
    await db.query('SELECT pg_advisory_xact_lock(169349561)')
    await db.query(`CREATE TABLE IF NOT EXISTS rr_pilots (
      id text PRIMARY KEY, name text NOT NULL, digest text UNIQUE NOT NULL,
      lease text NOT NULL, code text, seen bigint NOT NULL
    )`)
    await db.query(`CREATE TABLE IF NOT EXISTS rr_games (
      code text PRIMARY KEY, state jsonb NOT NULL, changed bigint NOT NULL
    )`)
    await db.query('COMMIT')
    initialized = true
  } catch (e) {
    await db.query('ROLLBACK')
    throw e
  }
}

async function lockGame(db, code) {
  const result = await db.query('SELECT state FROM rr_games WHERE code=$1 FOR UPDATE',[code])
  const data = result.rows[0]?.state
  if (!data) return null
  // Old rows inherit arena mode. Badge IDs, consent and cooldowns come from
  // the committed server state, never from a new random pair on each request.
  return Duel.restore(data)
}

async function saveGame(db, game, shot, publish = true) {
  if (game.players.length === 0) {
    await db.query('DELETE FROM rr_games WHERE code=$1',[game.code])
    return
  }
  const values = [game.code, JSON.stringify(game), Date.now()]
  let sql = 'UPDATE rr_games SET state=$2, changed=$3 WHERE code=$1'
  if (publish) {
    const moving = game.players.some(p => p.dir !== 0)
    const payload = JSON.stringify({ room:game.snapshot(), shot, moving })
    sql += ' RETURNING pg_notify($4,$5)'
    values.push(roomChannel(game.code),payload)
  }
  await db.query(sql,values)
}

// A stopped arena and both camera modes normally sleep while active. Wake
// the driver on the first reload deadline without continual database polls.
export function simulationInterval(room,moving) {
  if (room.squad && room.phase === 'paused') return Infinity
  let cadence = Infinity
  if (room.phase === 'countdown') cadence = 125
  else if (room.phase === 'active' && isWaveMode(room.mode)) cadence = WAVE_TICK_MS
  else if (room.phase === 'active' && moving) cadence = 50
  return Math.min(cadence, ...room.players.map(p =>
    Math.min(p.reloadMs || Infinity, p.reviveMs || Infinity, p.grenadeMs || Infinity)))
}

function handleConnection(ws,connectionString) {
  // The platform can suspend a socket handler immediately on disconnect.
  // Keep it alive through the final COMMIT and connection shutdown.
  const shutdown = Promise.withResolvers()
  waitUntil(shutdown.promise)
  const lease = randomUUID()
  let db, user, aim = {x:0,y:0}, tail = Promise.resolve()
  let failures = false, windowStart = Date.now(), messages = 0, queued = 0
  let tickTimer, tickPending = false, lastPing = Date.now()
  const error = (code,message) => send(ws,{type:'error',code,message})
  function enqueue(fn) {
    if (failures) return
    queued++
    tail = tail.then(async () => {
      queued--
      if (!failures) await fn()
    }).catch(err => {
      failures = true
      console.error('Duel connection failed',err.code || err.name)
      ws.close(1011,'Reconnecting')
    })
  }

  async function tx(fn) {
    await db.query('BEGIN')
    try {
      const value = await fn()
      await db.query('COMMIT')
      return value
    } catch (e) {
      await db.query('ROLLBACK').catch(()=>{})
      throw e
    }
  }

  function schedule(room,moving) {
    clearInterval(tickTimer)
    if (ws.readyState !== 1) return
    const connected = room.players.filter(p => p.connected)
    const survivor = isTeamMode(room.mode) && connected.find(p => p.hp)
    const driver = survivor || connected[0]
    let ms = simulationInterval(room,moving)
    if (driver?.id !== user.id) {
      // If an instance disappears without a close event, the other phones
      // shouldn't wait for the seat timeout. Every ordinary broadcast resets
      // this backup timer, so only the driver ticks during normal play.
      if (!room.squad || !['active','countdown'].includes(room.phase)) return
      const rank = connected.filter(p => p !== driver).findIndex(p => p.id === user.id)
      if (rank < 0) return
      ms = (room.phase === 'countdown' ? 1200 : 480) + rank * 320
    }
    if (Number.isFinite(ms)) tickTimer = setInterval(() => {
      if (tickPending) return
      tickPending = true
      enqueue(async () => {
        try { await update({type:'tick'}) } finally { tickPending = false }
      })
    },ms)
  }

  function notified({channel,payload}) {
    if (!user) return
    if (channel === userChannel(user.id)) {
      if (payload !== lease) ws.close(4001,'Session resumed elsewhere')
      return
    }
    if (!user.code || channel !== roomChannel(user.code)) return
    const {room,shot,moving} = JSON.parse(payload)
    if (!findSeat(room,user.id)) return
    if (shot) send(ws,shot)
    send(ws,{type:'state',room})
    schedule(room,moving)
  }
  async function login(event) {
    if (user) return error('SIGNED_IN','Already signed in.')
    if (!db) {
      const direct = new URL(connectionString)
      direct.searchParams.set('sslmode','verify-full')
      db = new pg.Client({connectionString:direct.href,connectionTimeoutMillis:8000,keepAlive:true,
        application_name:'rift-rush',query_timeout:6500})
      db.on('notification',notified)
      db.on('error',()=>ws.close(1011,'Reconnecting'))
      await db.connect()
      // Bound locks in PostgreSQL itself even if the function is interrupted.
      await db.query(`SET idle_in_transaction_session_timeout = '3s';
        SET lock_timeout = '4s'; SET statement_timeout = '5s'`)
      await initialize(db)
    }
    const now = Date.now()
    // Remove abandoned rooms and credentials on subsequent visits.
    await db.query(`DELETE FROM rr_pilots WHERE id IN
      (SELECT id FROM rr_pilots WHERE seen < $1 LIMIT 50 FOR UPDATE SKIP LOCKED)`,[now-2*grace])
    await db.query(`DELETE FROM rr_games WHERE code IN
      (SELECT code FROM rr_games WHERE changed < $1 LIMIT 50 FOR UPDATE SKIP LOCKED)`,[now-2*grace])
    let token = event.token
    if (token) {
      if (typeof token !== 'string') return error('INVALID_SESSION','Session expired.')
      const result = await db.query(`UPDATE rr_pilots SET lease=$1,seen=$2
        WHERE digest=$3 AND seen >= $4 RETURNING id,name,code`,[lease,now,hash(token),now-grace])
      user = result.rows[0]
      if (!user) return error('INVALID_SESSION','Session expired. Sign in again.')
    } else {
      const account = new GuestBook().login({name:event.name})
      if (account.error) return error('INVALID_NAME',account.error)
      const {id,name} = account.guest
      token = account.token
      await db.query('INSERT INTO rr_pilots (id,name,digest,lease,seen) VALUES ($1,$2,$3,$4,$5)',
        [id,name,hash(token),lease,now])
      user = {id,name,code:null}
    }
    await db.query('LISTEN '+userChannel(user.id))
    await db.query('SELECT pg_notify($1,$2)',[userChannel(user.id),lease])
    if (user.code) {
      await db.query('LISTEN '+roomChannel(user.code))
      await tx(async () => {
        const game = await lockGame(db,user.code)
        const player = findSeat(game,user.id)
        if (!player) {
          await db.query('UPDATE rr_pilots SET code=NULL WHERE id=$1 AND lease=$2',[user.id,lease])
          user.code = null
        } else {
          user.mode = game.mode
          // A fast reload can arrive before the former socket closes.
          if (player.connected && !game.squad) game.connection(user.id,false,Date.now())
          player.lease = lease
          player.seen = Date.now()
          game.connection(user.id,true,Date.now())
          send(ws,{type:'session',id:user.id,name:user.name,room:user.code,token})
          await saveGame(db,game)
        }
      })
      if (user.code) return
    }
    send(ws,{type:'session',id:user.id,name:user.name,room:null,token})
  }

  async function enter(event) {
    if (user.code) return error('IN_ROOM','Leave the current room first.')
    const creating = event.type === 'create'
    const invalid = creating && creationError(event)
    if (invalid) return error(...invalid)
    const code = creating ? newCode() : String(event.code || '').trim().toUpperCase()
    if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) return error('NOT_FOUND','Room not found. Check the code and try again.')
    await tx(async () => {
      let game
      if (creating) {
        game = new Duel(code,user,event.mode,event.maxPlayers)
        const inserted = await db.query('INSERT INTO rr_games VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
          [code,JSON.stringify(game),Date.now()])
        if (!inserted.rowCount) return error('RETRY','Try creating the room again.')
      } else {
        game = await lockGame(db,code)
        const invalid = entryError(game)
        if (invalid) return error(...invalid)
        if (!game.add(user)) return error('ROOM_FULL','Unable to take a seat in this room.')
      }
      const player = findSeat(game,user.id)
      player.lease = lease
      player.seen = Date.now()
      const changed = await db.query('UPDATE rr_pilots SET code=$1 WHERE id=$2 AND lease=$3',[code,user.id,lease])
      if (!changed.rowCount) throw new Error('Expired connection')
      user.code = code
      user.mode = game.mode
      aim = {x:0,y:0}
      await db.query('LISTEN '+roomChannel(code))
      await saveGame(db,game)
    })
  }

  async function update(event,receivedAt) {
    if (!user?.code) return
    await tx(async () => {
      const game = await lockGame(db,user.code)
      const player = findSeat(game,user.id)
      if (!player || player.lease !== lease) {
        ws.close(4001,'Session resumed elsewhere')
        return
      }
      const now = Date.now()
      // A timer or queued movement is not proof the device is still present.
      if (event.type === 'tick' && (!player.connected || now-lastPing > 10500)) {
        clearInterval(tickTimer)
        return
      }
      player.seen = lastPing
      if (event.type === 'disconnect') {
        player.seen = now
        game.connection(user.id,false,now)
        await db.query('UPDATE rr_pilots SET seen=$1 WHERE id=$2 AND lease=$3',[now,user.id,lease])
        return saveGame(db,game)
      }
      if (event.type === 'leave') {
        await db.query('UNLISTEN '+roomChannel(user.code))
        game.remove(user.id,now)
        await db.query('UPDATE rr_pilots SET code=NULL WHERE id=$1 AND lease=$2',[user.id,lease])
        user.code = null
        user.mode = null
        aim = {x:0,y:0}
        clearInterval(tickTimer)
        return saveGame(db,game)
      }
      const interrupted = isTeamMode(game.mode) && cancelQueuedRevive(game,user.id,event,receivedAt)
      let publish = game.tick(now) || interrupted
      if (!player.connected) { game.connection(user.id,true,now); publish = true }
      if (event.type === 'heartbeat') {
        // Sweep all seats. A healthy player near the start of the roster
        // must not mask a dropped phone later in the list.
        for (const other of [...game.players]) {
          if (other.id === user.id) continue
          if (now-other.seen > grace) {
            game.remove(other.id,now)
            publish = true
          } else if (other.connected && now-other.seen > 10500) {
            game.connection(other.id,false,now)
            publish = true
          }
        }
        return saveGame(db,game,null,publish)
      }
      if (event.type === 'tick' && !publish) return
      if ((event.type === 'fire' || event.type === 'grenade') && !game.tracked) {
        game.input(user.id,{type:'aim',...aim},now)
      }
      const result = game.input(user.id,event,now,receivedAt)
      if (result?.type === 'error') return send(ws,result)
      const shot = result?.type === 'shot' ? result : null
      // A move-start still needs to wake up the room's single simulation timer.
      publish ||= !!result || event.type === 'move'
      if (publish) await saveGame(db,game,shot)
    })
  }

  async function handle(event,receivedAt) {
    if (event.type === 'login') return login(event)
    if (!user) return error('SIGN_IN','Sign in first.')
    if (event.type === 'create' || event.type === 'join') return enter(event)
    if (event.type === 'leave') {
      await update(event)
      return send(ws,{type:'left'})
    }
    if (user.mode !== 'arena' && event.type === 'move') return
    if (event.type === 'aim') {
      if (user.mode !== 'arena' && !isWaveMode(user.mode)) return
      if (Number.isFinite(event.x) && Number.isFinite(event.y)) aim = {x:event.x,y:event.y}
      return
    }
    if (['revive','start'].includes(event.type) && !isTeamMode(user.mode)) return
    if (event.type === 'grenade' && !isWaveMode(user.mode)) return
    if (['cover','move','pause','fire','grenade','reload','ready','revive','start'].includes(event.type)) await update(event,receivedAt)
  }

  const heartbeat = setInterval(() => {
    if (Date.now()-lastPing > 23000) return ws.terminate()
    if (user && Date.now()-lastPing < 7500) enqueue(async () => {
      const result = await db.query('UPDATE rr_pilots SET seen=$1 WHERE id=$2 AND lease=$3',[lastPing,user.id,lease])
      if (!result.rowCount) return ws.close(4001,'Session resumed elsewhere')
      await update({type:'heartbeat'})
    })
  },5000)

  ws.on('error',()=>ws.terminate())
  ws.on('message',(data,binary)=>{
    if (Date.now()-windowStart>=1000) { windowStart = Date.now(); messages = 0 }
    if (++messages>120 || queued>80) return ws.close(1008,'Slow down')
    let event
    try { if (!binary) event = JSON.parse(data) } catch {}
    if (typeof event?.type !== 'string') return error('BAD_REQUEST','Invalid event.')
    // Include time spent queued and waiting for the row lock in tag freshness.
    const receivedAt = Date.now()
    lastPing = receivedAt
    if (event.type === 'ping') return send(ws,{type:'pong',time:event.time})
    enqueue(()=>handle(event,receivedAt))
  })
  ws.on('close',()=>{
    clearInterval(heartbeat)
    clearInterval(tickTimer)
    enqueue(()=>update({type:'disconnect'}))
    tail.finally(()=>db?.end().catch(()=>{})).finally(shutdown.resolve)
  })
}

export function attachCloud(server,connectionString) {
  const sockets = openSockets(server,[])
  sockets.on('connection',ws=>handleConnection(ws,connectionString))
}
