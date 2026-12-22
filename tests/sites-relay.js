// Match a group from the Sites relay with the original client in a single room.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { WebSocket } from 'ws'

const site = 'https://duel-pov.chauhanjai838.chatgpt.site'
const original = 'https://rift-rush-ar.vercel.app'
const sockets = new Set()
let failure

async function until(predicate, label) {
  const start = Date.now()
  while (!predicate()) {
    if (failure) throw failure
    if (Date.now() - start > 20000) throw Error('Timed out waiting for ' + label)
    await delay(30)
  }
  if (failure) throw failure
}

async function login(origin,name) {
  const ws = new WebSocket(origin.replace('https:', 'wss:') + '/api/ws', {origin,handshakeTimeout:15000})
  sockets.add(ws)
  const client = { send(type, fields) { ws.send(JSON.stringify({type,...fields})) } }
  ws.on('error',err=>{ failure ??= err })
  ws.on('message',data=>{
    const event = JSON.parse(data)
    if (event.type==='error') failure ??= Error(name +' '+event.code)
    if (event.type==='session') client.id=event.id
    if (event.type==='left') client.left=true
    if (event.type==='state') {
      if(client.playing && event.room.phase!=='active') failure ??= Error('Interrupted '+name)
      if(event.room.phase==='active') client.playing=true
      client.room=event.room
    }
  })
  await once(ws,'open')
  const timer=setInterval(()=>{if(ws.readyState===1) client.send('ping',{time:Date.now()})},2700)
  ws.once('close',()=>clearInterval(timer))
  client.send('login',{name})
  await until(()=>client.id, 'guest on ' + origin)
  return client
}

async function play(mode) {
  const group=await Promise.all(Array.from({length:8},(_,i)=>login(i%2===0?site:original,'Pilot '+(i+1))))
  const [host,...others]=group
  try {
    host.send('create',{mode,maxPlayers:8})
    await until(()=>host.room?.phase==='lobby','create')
    const code=host.room.code
    for(const guest of others) guest.send('join',{code})
    await until(()=>group.every(c=>c.room?.players.length===8 && c.room.code===code),'eight seats')
    for(const client of group) client.send('ready',{weapon:'heavy'})
    await until(()=>group.every(c=>c.room.phase==='active' && c.room.squad),'start')
    let kills=0
    async function shoot(shooter,team) {
      const d=shooter.room.drones[0]
      shooter.send('aim',{x:d.yaw,y:d.pitch})
      shooter.send('fire')
      kills++
      await until(()=>team.every(c=>c.room.kills===kills),'kill '+kills)
      for(const client of team) {
        const player=client.room.players.find(p=>p.id===shooter.id)
        assert.equal(player.points,100)
        assert.equal(player.ammo,5)
        assert.equal(client.room.wave,1)
      }
    }
    await shoot(host,group)
    host.send('leave')
    await until(()=>host.left && others.every(c=>c.room.players.length===7),'host exit')
    await shoot(others[0],others)
    await shoot(others[1],others)
    console.log(mode,'eight players across both domains, shared kills, points and post-host combat passed')
  } finally {
    for(const c of group) if(!c.left) c.send('leave')
    await until(()=>group.every(c=>c.left),'cleanup')
  }
}
try {
  for(const mode of ['coop','zombies']) await play(mode)
} finally {
  for(const ws of sockets) {
    if(ws.readyState===1) ws.close()
    setTimeout(()=>ws.terminate(),1500).unref()
  }
}
