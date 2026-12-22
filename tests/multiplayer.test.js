import test from 'node:test';
import assert from 'node:assert/strict';
import { once, on } from 'node:events';
import { WebSocket } from 'ws';
import { createGameServer } from '../server/index.js';

async function setup(t, env = {}) {
  let clock = 0;
  const server = createGameServer({ env, now: () => clock });
  const clients = [];
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    for (const ws of clients) ws.terminate();
    await new Promise(resolve => server.close(resolve));
  });
  const host = '127.0.0.1:' + server.address().port;
  const url = 'ws://' + host + '/ws';
  async function connect(origin = 'http://' + host) {
    const socket = new WebSocket(url, { origin });
    clients.push(socket);
    await once(socket, 'open');
    const messages = on(socket, 'message', { close: ['close'] });
    return {
      socket,
      send(event) { socket.send(JSON.stringify(event)); },
      async next(type, phase) {
        while (true) {
          const message = await messages.next();
          assert.ok(!message.done, 'Connection closed before ' + type);
          const data = JSON.parse(message.value[0]);
          if (data.type === type && (!phase || data.room.phase === phase)) return data;
          if (data.type === 'error') assert.fail(data.message);
        }
      }
    };
  }
  return { connect, url, base: 'http://' + host, advance(ms) { clock += ms; } };
}

test('public config excludes secrets and only configured browser origins can connect', { timeout: 5000 }, async t => {
  const { connect, url, base } = await setup(t, {
    BACKEND_URL: 'wss://game.example/ws', ALLOWED_ORIGINS: 'https://play.example/', AUTH_SECRET: 'example'
  });
  const config = await fetch(base + '/config.json');
  assert.deepEqual(await config.json(), { backendUrl: 'wss://game.example/ws' });
  assert.equal((await fetch(base + '/..%2fserver/index.js')).status, 404);
  assert.equal((await fetch(base + '/.env')).status, 404);
  const blocked = new WebSocket(url, { origin: 'https://elsewhere.example' });
  const [error] = await once(blocked, 'error');
  assert.match(error.message, /403/);
  const player = await connect('https://play.example');
  player.send({ type: 'ping', time: 42 });
  assert.equal((await player.next('pong')).time, 42);
});

test('WebSocket guests join privately, play, reconnect, expire and free a seat', { timeout: 5000 }, async t => {
  const { connect, advance } = await setup(t);
  const a = await connect();
  const b = await connect();
  const c = await connect();
  a.send({ type: 'create' });
  assert.equal((await a.next('error')).code, 'SIGN_IN');
  a.send({ type: 'login', name: 'Nova' });
  const host = await a.next('session');
  a.send({ type: 'create' });
  const lobby = await a.next('state');
  const { code } = lobby.room;
  assert.match(code, /^[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(lobby.room.players.length, 1);
  assert.ok(!JSON.stringify(lobby).includes(host.token));
  b.send({ type: 'login', name: 'Jet' });
  const second = await b.next('session');
  b.send({ type: 'join', code: code.toLowerCase() });
  assert.deepEqual((await a.next('state')).room.players.map(p => p.connected), [true, true]);
  c.send({ type: 'login', token: host.id + '.' + second.token.split('.')[1] });
  assert.equal((await c.next('error')).code, 'INVALID_SESSION');
  c.send({ type: 'login', name: 'Iris' });
  await c.next('session');
  c.send({ type: 'join', code });
  assert.equal((await c.next('error')).code, 'ROOM_FULL');
  a.send({ type: 'ready' });
  b.send({ type: 'ready' });
  await a.next('state', 'countdown');
  advance(3000);
  await b.next('state', 'active');
  a.send({ type: 'fire' });
  assert.deepEqual(await b.next('shot'), { type: 'shot', by: host.id, hit: true });
  assert.equal((await b.next('state')).room.players[1].hp, 90);
  b.socket.terminate();
  const paused = await a.next('state', 'paused');
  assert.equal(paused.room.players[1].connected, false);
  const resumed = await connect();
  resumed.send({ type: 'login', token: second.token, name: 'Impostor' });
  assert.deepEqual(await resumed.next('session'), { ...second, room: code });
  const countdown = await resumed.next('state', 'countdown');
  assert.equal(countdown.room.players[1].hp, 90);
  assert.equal(countdown.room.players[1].connected, true);
  await a.next('state', 'countdown');
  resumed.socket.close();
  await a.next('state', 'paused');
  advance(60_001);
  assert.equal((await a.next('state', 'lobby')).room.players.length, 1);
  const expired = await connect();
  expired.send({ type: 'login', token: second.token });
  assert.equal((await expired.next('error')).code, 'INVALID_SESSION');
  c.send({ type: 'join', code });
  assert.equal((await c.next('state')).room.players.length, 2);
  c.send({ type: 'leave' });
  assert.deepEqual(await c.next('left'), { type: 'left' });
});

test('WebSocket tag mode survives reconnect and leaving resets the new opponent', { timeout: 5000 }, async t => {
  const { connect, advance } = await setup(t);
  const a = await connect();
  const b = await connect();
  a.send({ type: 'login', name: 'Nova' });
  const host = await a.next('session');
  a.send({ type: 'create', mode: 'tag' });
  const { room } = await a.next('state', 'lobby');
  assert.equal(room.mode, 'tag');
  assert.equal(room.badges.length, 2);
  b.send({ type: 'login', name: 'Jet' });
  await b.next('session');
  b.send({ type: 'join', code: room.code, mode: 'arena' });
  const join = await b.next('state', 'lobby');
  assert.equal(join.room.mode, 'tag');
  assert.deepEqual(join.room.badges, room.badges);
  b.send({ type: 'ready' });
  assert.equal((await b.next('error')).code, 'CONSENT_REQUIRED');
  a.send({ type: 'ready', consent: true });
  b.send({ type: 'ready', consent: true });
  await a.next('state', 'countdown');
  advance(3000);
  await b.next('state', 'active');
  a.send({ type: 'fire', observation: {
    badge: room.badges[1], age: 25, confidence: 0.8,
    quad: [[.2, .3], [.8, .3], [.8, .7], [.2, .7]]
  } });
  assert.deepEqual(await b.next('shot'), { type: 'shot', by: host.id, hit: true });
  const after = await b.next('state', 'active');
  assert.equal(after.room.players[1].hp, 90);
  assert.doesNotMatch(JSON.stringify(after), /quad|observation|confidence/);
  a.socket.terminate();
  await b.next('state', 'paused');
  const resumed = await connect();
  resumed.send({ type: 'login', token: host.token });
  const resumedGame = (await resumed.next('state', 'countdown')).room;
  assert.equal(resumedGame.mode, 'tag');
  assert.deepEqual(resumedGame.badges, room.badges);
  assert.equal(resumedGame.players[1].hp, 90);
  resumed.send({ type: 'leave' });
  await resumed.next('left');
  const lobby = (await b.next('state', 'lobby')).room;
  assert.equal(lobby.players.length, 1);
  assert.equal(lobby.players[0].hp, 100);
  assert.equal(lobby.players[0].ready, false);
  assert.equal(lobby.badges[0], room.badges[1]);
  resumed.send({ type: 'create' });
  assert.equal((await resumed.next('state', 'lobby')).room.mode, 'arena');
});

test('WebSocket duo rooms enforce their own tracking rules without publishing badge or tracking data', { timeout: 5000 }, async t => {
  const { connect, advance } = await setup(t);
  const host = await connect();
  const guest = await connect();
  host.send({type: 'login', name: 'Nova'});
  guest.send({type: 'login', name: 'Jet'});
  await host.next('session');
  await guest.next('session');
  host.send({type: 'create', mode: 'unknown'});
  assert.equal((await host.next('error')).code, 'BAD_MODE');
  host.send({type: 'create', mode: 'duo'});
  const {room} = await host.next('state', 'lobby');
  assert.equal(room.mode, 'duo');
  assert.ok(!('badges' in room));
  guest.send({type: 'join', code: room.code, mode: 'tag'});
  assert.equal((await guest.next('state', 'lobby')).room.mode, 'duo');
  guest.send({type: 'ready'});
  assert.equal((await guest.next('error')).code, 'CONSENT_REQUIRED');
  host.send({type: 'ready', consent: true});
  guest.send({type: 'ready', consent: true});
  await host.next('state', 'countdown');
  advance(3000);
  await guest.next('state', 'active');
  const observation = {
    people: 1, stableMs: 300, age: 10, confidence: .9,
    quad: [[.2, .3], [.8, .3], [.8, .7], [.2, .7]]
  };
  host.send({type: 'fire', observation: {...observation, people: 2}, hit: true});
  assert.equal((await guest.next('shot')).hit, false);
  advance(300);
  host.send({type: 'fire', observation});
  assert.equal((await guest.next('shot')).hit, true);
  const result = await guest.next('state', 'active');
  assert.equal(result.room.players[1].hp, 90);
  assert.doesNotMatch(JSON.stringify(result), /badge|people|stableMs|observation|quad|confidence/);
});

test('a solo socket rejects joins, streams drift and restores progress on a page refresh', { timeout: 5000 }, async t => {
  const { connect, advance } = await setup(t);
  const a = await connect();
  const b = await connect();
  a.send({ type: 'login', name: 'Nova' });
  const { id, token } = await a.next('session');
  a.send({ type: 'create', mode: 'solo' });
  const { room } = await a.next('state', 'lobby');
  assert.equal(room.mode, 'solo');
  b.send({ type: 'login', name: 'Jet' });
  await b.next('session');
  b.send({ type: 'join', code: room.code, mode: 'arena' });
  assert.equal((await b.next('error')).code, 'ROOM_FULL');
  a.send({ type: 'ready', weapon: 'heavy' });
  await a.next('state', 'countdown');
  advance(3000);
  const { drones } = (await a.next('state', 'active')).room;
  advance(200);
  const target = (await a.next('state', 'active')).room.drones[1];
  assert.notEqual(target.yaw, drones[1].yaw);
  a.send({ type: 'aim', x: target.yaw, y: target.pitch });
  a.send({ type: 'fire' });
  assert.deepEqual(await a.next('shot'), { type: 'shot', by: id, hit: true, droneId: target.id });
  assert.equal((await a.next('state')).room.kills, 1);

  const resumed = await connect();
  resumed.send({ type: 'login', token });
  assert.equal((await resumed.next('session')).room, room.code);
  const restored = (await resumed.next('state', 'countdown')).room;
  assert.equal(restored.players.length, 1);
  assert.equal(restored.players[0].weapon, 'heavy');
  assert.equal(restored.players[0].ammo, 5);
  assert.equal(restored.kills, 1);
  assert.equal(restored.drones.length, 1);
  resumed.send({ type: 'leave' });
  await resumed.next('left');
  b.send({ type: 'join', code: room.code });
  assert.equal((await b.next('error')).code, 'NOT_FOUND');
});

for (const mode of ['coop', 'zombies']) {
  test(mode + ' accepts eight sockets, blocks a ninth, migrates the host and keeps the run', { timeout: 8000 }, async t => {
    const { connect, advance } = await setup(t);
    const pilots = await Promise.all(Array.from({ length: 9 }, async (_, i) => {
      const client = await connect();
      client.send({ type: 'login', name: 'Pilot ' + i });
      return { ...client, ...await client.next('session') };
    }));
    const host = pilots[0];
    const extra = pilots[8];
    host.send({ type: 'create', mode, maxPlayers: '8' });
    assert.equal((await host.next('error')).code, 'BAD_CAPACITY');
    host.send({ type: 'create', mode });
    const { room } = await host.next('state', 'lobby');
    assert.equal(room.maxPlayers, 8);
    assert.equal(room.hostId, host.id);
    const join = { type: 'join', code: room.code };
    for (let i = 1; i < 8; i++) {
      pilots[i].send(join);
      assert.equal((await pilots[i].next('state', 'lobby')).room.players.length, i + 1);
    }
    extra.send(join);
    assert.equal((await extra.next('error')).code, 'ROOM_FULL');
    const team = pilots.slice(0, 8);
    async function shared(phase) {
      const states = await Promise.all(team.map(p => p.next('state', phase)));
      assert.ok(states.every(s => s.room.phase === phase));
      for (const state of states.slice(1)) assert.deepEqual(state, states[0]);
      return states[0].room;
    }
    for (const pilot of team) pilot.send({ type: 'ready', weapon: 'heavy' });
    assert.equal((await shared('countdown')).players.length, 8);
    advance(3000);
    const initial = await shared('active');
    assert.equal(initial.squad, true);
    assert.equal(initial.drones.length, 9);
    const last = team.at(-1);
    last.send({ type: 'fire' });
    assert.equal((await shared('active')).kills, 1);
    host.send({ type: 'leave' });
    await host.next('left');
    team.shift();
    const migrated = await shared('active');
    assert.equal(migrated.hostId, team[0].id);
    assert.equal(migrated.players.at(-1).score, 1);
    extra.send(join);
    assert.equal((await extra.next('error')).code, 'MATCH_STARTED');

    // Expire a pilot far down the roster without interrupting the squad.
    const dropped = team.splice(-2, 1)[0];
    dropped.socket.terminate();
    const online = await shared('active');
    assert.equal(online.players.find(p => p.id === dropped.id).connected, false);
    assert.ok(online.drones.every(d => d.targetId !== dropped.id));
    advance(60_001);
    const restored = await shared('active');
    assert.equal(restored.players.length, 6);
    assert.equal(restored.countdown, 0);
    const active = await shared('active');
    assert.equal(active.kills, 1);
    assert.equal(active.players.at(-1).score, 1);
    assert.equal(active.drones.length, 8);
    assert.ok(active.drones.every(d => active.players.some(p => p.id === d.targetId)));
  });

  test(mode + ' partial WebSocket teams wait for a ready host launch and then lock seats', { timeout: 5000 }, async t => {
    const { connect, advance } = await setup(t);
    const [a, b, c] = await Promise.all([connect(), connect(), connect()]);
    for (const pilot of [a, b, c]) {
      pilot.send({ type: 'login', name: 'Pilot' });
      await pilot.next('session');
    }
    a.send({ type: 'create', mode, maxPlayers: 5 });
    const { room } = await a.next('state', 'lobby');
    assert.equal(room.maxPlayers, 5);
    b.send({ type: 'join', code: room.code });
    await a.next('state', 'lobby');
    a.send({ type: 'ready' });
    a.send({ type: 'start' });
    assert.equal((await a.next('error')).code, 'TEAM_NOT_READY');
    b.send({ type: 'ready' });
    b.send({ type: 'start' });
    assert.equal((await b.next('error')).code, 'HOST_ONLY');
    assert.ok((await a.next('state', 'lobby')).room.players.every(p => p.ready));
    a.send({ type: 'start' });
    assert.equal((await b.next('state', 'countdown')).room.players.length, 2);
    c.send({ type: 'join', code: room.code });
    assert.equal((await c.next('error')).code, 'MATCH_STARTED');
    advance(3000);
    assert.equal((await a.next('state', 'active')).room.drones.length, 3);
  });

  test(mode + ' sockets share enemy kills, reconnect during windup and survive a wave', { timeout: 9000 }, async t => {
    const { connect, advance } = await setup(t);
    let a = await connect();
    const b = await connect();
    a.send({ type: 'login', name: 'Nova' });
    b.send({ type: 'login', name: 'Jet' });
    const host = await a.next('session');
    await b.next('session');
    a.send({ type: 'create', mode, maxPlayers: 2 });
    const { room } = await a.next('state', 'lobby');
    b.send({ type: 'join', code: room.code });
    assert.equal((await b.next('state', 'lobby')).room.mode, mode);
    async function both(phase = 'active') {
      const first = (await a.next('state', phase)).room;
      const second = (await b.next('state', phase)).room;
      assert.deepEqual(first, second);
      return first;
    }
    for (const player of [a, b]) player.send({ type: 'ready', weapon: 'heavy' });
    await both('countdown');
    advance(3000);
    const initial = await both();
    async function shoot(player, drone) {
      player.send({ type: 'aim', x: drone.yaw, y: drone.pitch });
      player.send({ type: 'fire' });
      const shot = await a.next('shot');
      assert.deepEqual(shot, await b.next('shot'));
      assert.equal(shot.droneId, drone.id);
      return both();
    }
    await shoot(a, initial.drones[1]);
    const two = await shoot(b, initial.drones[2]);
    assert.equal(two.kills, 2);
    assert.deepEqual(two.players.map(p => p.score), [1, 1]);
    advance(mode === 'zombies' ? 4000 : 3400);
    const charging = await both();
    assert.equal(charging.drones[0].windup, 1400);
    a.socket.terminate();
    await b.next('state', 'paused');
    advance(5000);
    a = await connect();
    a.send({ type: 'login', token: host.token });
    assert.equal((await a.next('session')).room, room.code);
    assert.deepEqual((await both('countdown')).drones, charging.drones);
    advance(3000);
    await both();
    advance(1400);
    let state = await both();
    assert.equal(state.lastAttack.targetId, host.id);
    assert.equal(state.players[0].hp, mode === 'zombies' ? 88 : 90);
    if (mode === 'coop') {
      b.send({ type: 'cover', value: true });
      await both();
      for (let strike = 2; strike <= 19; strike++) {
        advance(1100);
        await both();
        advance(1400);
        state = await both();
        assert.equal(state.lastAttack.sequence, strike);
      }
      assert.deepEqual(state.players.map(p => p.hp), [0, 100]);
      b.send({ type: 'cover', value: false });
      await both();
      b.send({ type: 'revive', value: true });
      assert.equal((await both()).players[1].reviveMs, 2500);
      advance(1100);
      await both();
      advance(1400);
      state = await both();
      assert.deepEqual(state.players.map(p => p.hp), [40, 90]);
    }
    const cleared = await shoot(a, state.drones[0]);
    assert.equal(cleared.kills, 3);
    assert.equal(cleared.nextWaveMs, 2500);
    advance(2500);
    assert.equal((await both()).wave, 2);
  });
}

test('a squad rejoins mid-run, then an offline seat is released on a two-player rematch', { timeout: 9000 }, async t => {
  const { connect, advance } = await setup(t);
  const [a, b, c] = await Promise.all([connect(), connect(), connect()]);
  for (const p of [a, b, c]) p.send({ type: 'login', name: 'Pilot' });
  const [host] = await Promise.all([a, b, c].map(p => p.next('session')));
  a.send({ type: 'create', mode: 'coop', maxPlayers: 3 });
  const { code } = (await a.next('state')).room;
  for (const p of [b, c]) {
    p.send({ type: 'join', code });
    await p.next('state', 'lobby');
  }
  for (const p of [a, b, c]) p.send({ type: 'ready', weapon: 'heavy' });
  await Promise.all([a, b, c].map(p => p.next('state', 'countdown')));
  advance(3000);
  await Promise.all([a, b, c].map(p => p.next('state', 'active')));

  async function state(phase = 'active') {
    const room = (await b.next('state')).room;
    assert.equal(room.phase, phase);
    assert.deepEqual((await c.next('state')).room, room);
    return room;
  }
  a.socket.terminate();
  assert.equal((await state()).players[0].connected, false);
  c.send({ type: 'fire' });
  assert.equal((await state()).players[2].points, 100);
  const rejoined = await connect();
  rejoined.send({ type: 'login', token: host.token });
  assert.equal((await rejoined.next('session')).room, code);
  assert.deepEqual((await rejoined.next('state')).room, await state());
  rejoined.socket.terminate();
  assert.equal((await state()).players[0].connected, false);

  // Both remaining pilots fall before the 60-second reconnect grace expires.
  for (let i = 1; i <= 20; i++) {
    advance(i === 1 ? 3400 : 1100);
    assert.ok((await state()).drones.some(d => d.windup === 1400));
    advance(1400);
    assert.equal((await state(i === 20 ? 'finished' : 'active')).lastAttack.sequence, i);
  }
  b.send({ type: 'ready' });
  await state('finished');
  c.send({ type: 'ready' });
  const rematch = await state('countdown');
  assert.equal(rematch.round, 2);
  assert.equal(rematch.squad, false);
  assert.equal(rematch.players.length, 2);
  assert.ok(rematch.players.every(p => p.id !== host.id && p.points === 0));
  const returning = await connect();
  returning.send({ type: 'login', token: host.token });
  const session = await returning.next('session');
  assert.equal(session.id, host.id);
  assert.equal(session.room, null);
  returning.send({ type: 'join', code });
  assert.equal((await returning.next('error')).code, 'MATCH_STARTED');
  returning.send({ type: 'create', mode: 'solo' });
  assert.equal((await returning.next('state')).room.mode, 'solo');
});

test('both sockets see earned rewards, one paid pulse, and the same wallet on reconnect', { timeout: 6000 }, async t => {
  const { connect, advance } = await setup(t);
  const a = await connect();
  const b = await connect();
  a.send({ type: 'login', name: 'Nova' });
  b.send({ type: 'login', name: 'Jet' });
  const host = await a.next('session');
  await b.next('session');
  a.send({ type: 'create', mode: 'coop', maxPlayers: 2 });
  const { room } = await a.next('state', 'lobby');
  b.send({ type: 'join', code: room.code });
  await b.next('state', 'lobby');
  a.send({ type: 'ready', weapon: 'heavy' });
  b.send({ type: 'ready', weapon: 'pistol' });
  await a.next('state', 'countdown');
  advance(3000);
  const initial = (await a.next('state', 'active')).room;
  await b.next('state', 'active');
  async function sharedShot() {
    const shot = await a.next('shot');
    assert.deepEqual(shot, await b.next('shot'));
    const state = await a.next('state');
    assert.deepEqual(state, await b.next('state'));
    return { shot, ...state.room };
  }
  a.send({ type: 'grenade', points: 9999, cost: 0 });
  b.send({ type: 'fire' });
  assert.equal((await sharedShot()).shot.grenade, undefined);
  for (const [i, d] of initial.drones.entries()) {
    if (i) advance(550);
    a.send({ type: 'aim', x: d.yaw, y: d.pitch });
    a.send({ type: 'fire' });
    const next = await sharedShot();
    assert.equal(next.shot.droneId, d.id);
    assert.deepEqual(next.players.map(p => p.points), [100 * (i + 1), 25]);
  }
  advance(2500);
  const wave = (await a.next('state')).room;
  assert.equal(wave.wave, 2);
  await b.next('state');
  a.send({ type: 'reload' });
  await a.next('state');
  await b.next('state');
  a.send({ type: 'aim', x: 0, y: 0 });
  a.send({ type: 'grenade', x: 2, y: -.8, hit: false, damage: 500 });
  const pulse = await sharedShot();
  assert.deepEqual(pulse.shot, {
    type: 'shot', by: host.id, hit: true, grenade: true, x: 0, y: 0,
    affected: wave.drones.slice(0, 3).map(d => d.id)
  });
  assert.equal(pulse.kills, 6);
  assert.equal(pulse.drones.length, 1);
  assert.deepEqual(pulse.players.map(p => [p.earned, p.points, p.grenadeMs]), [[300, 0, 4000], [25, 25, 0]]);
  assert.equal(pulse.players[0].reloadMs, 1900);
  a.socket.terminate();
  await b.next('state', 'paused');
  const resumed = await connect();
  resumed.send({ type: 'login', token: host.token });
  await resumed.next('session');
  const restored = (await resumed.next('state', 'countdown')).room;
  assert.deepEqual(restored.players, pulse.players);
  advance(3000);
  const active = (await resumed.next('state', 'active')).room;
  assert.equal(active.players[0].grenadeMs, 1000);
  assert.equal(active.players[0].ammo, 6);
  assert.equal(active.players[0].earned, 300);
});

test('a stationary camera duel broadcasts reload completion without another client input', { timeout: 5000 }, async t => {
  const { connect, advance } = await setup(t);
  const a = await connect();
  const b = await connect();
  a.send({ type: 'login', name: 'Nova' });
  b.send({ type: 'login', name: 'Jet' });
  await a.next('session');
  await b.next('session');
  a.send({ type: 'create', mode: 'duo' });
  const { room } = await a.next('state', 'lobby');
  assert.equal(room.magazineSize, 12);
  assert.equal(room.reloadDuration, 1600);
  b.send({ type: 'join', code: room.code });
  await b.next('state', 'lobby');
  a.send({ type: 'ready', consent: true });
  b.send({ type: 'ready', consent: true });
  await a.next('state', 'countdown');
  advance(3000);
  await b.next('state', 'active');
  a.send({ type: 'fire', hit: true, ammo: 12 });
  assert.equal((await b.next('shot')).hit, false);
  assert.equal((await b.next('state')).room.players[0].ammo, 11);
  a.send({ type: 'reload', reloadMs: 0 });
  assert.equal((await b.next('state')).room.players[0].reloadMs, 1600);
  advance(1600);
  const complete = (await b.next('state')).room.players[0];
  assert.equal(complete.ammo, 12);
  assert.equal(complete.reloadMs, 0);
});
