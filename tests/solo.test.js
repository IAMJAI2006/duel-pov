import test from 'node:test';
import assert from 'node:assert/strict';
import { Duel } from '../server/duel.js';
import { simulationInterval } from '../server/cloud.js';

const pilot = { id: 'a', name: 'Nova' };
const fire = { type: 'fire', damage: 1000, droneId: 'fake', hit: true, weapon: 'heavy' };
const cover = value => ({ type: 'cover', value });

function active(weapon = 'pistol') {
  const game = new Duel('ABCDEF', pilot, 'solo');
  game.input('a', { type: 'ready', weapon }, 0);
  game.tick(3000);
  return game;
}

function shoot(game, now, drone) {
  game.input('a', { type: 'aim', x: drone.yaw, y: drone.pitch }, now);
  return game.input('a', fire, now);
}

test('solo has one seat, a countdown, bounded aim and one shared hit per accepted shot', () => {
  const game = new Duel('ABCDEF', pilot, 'solo');
  assert.equal(game.add({ id: 'b', name: 'Guest' }), false);
  assert.equal(game.input('b', { type: 'ready' }, 0), false);
  assert.equal(simulationInterval(game.snapshot(), false), Infinity);
  game.input('a', { type: 'ready' }, 0);
  assert.equal(game.phase, 'countdown');
  assert.equal(game.input('a', fire, 2999), false);
  game.tick(3000);
  const room = game.snapshot();
  assert.equal(room.players.length, 1);
  assert.equal(room.mode, 'solo');
  assert.equal(room.wave, 1);
  assert.equal(room.kills, 0);
  assert.equal(room.nextWaveMs, 0);
  assert.equal(room.lastAttack, null);
  assert.equal(room.drones.length, 2);
  const [first, second] = room.drones;
  assert.ok(Math.abs(first.yaw) < .16);
  assert.equal(first.maxHp, 20);
  assert.equal(first.windup, null);
  assert.notEqual(first.id, second.id);
  assert.equal(simulationInterval(room, false), 160);
  assert.equal(game.tick(3159), false);
  assert.equal(game.tick(3160), true);
  assert.notEqual(first.yaw, game.snapshot().drones[0].yaw);
  game.input('a', { type: 'move', dir: 1 }, 3160);
  assert.deepEqual(game.input('a', fire, 3160), { type: 'shot', by: 'a', hit: true, droneId: first.id });
  assert.equal(game.input('a', fire, 3459), false);
  game.input('a', { type: 'aim', x: 100, y: -100 }, 3460);
  game.input('a', { type: 'aim', x: null, y: 0 }, 3460);
  assert.equal(game.players[0].aimX, Math.PI);
  assert.equal(game.players[0].aimY, -.85);
  assert.deepEqual(game.input('a', fire, 3460), { type: 'shot', by: 'a', hit: false });
  game.tick(3760);
  assert.equal(game.players[0].x, 0);
  assert.equal(game.drones[0].hp, 10);
  assert.equal(game.drones[1].hp, 20);
  assert.equal(shoot(game, 3760, first).droneId, first.id);
  assert.equal(game.kills, 1);
  assert.equal(game.players[0].ammo, 9);
});

test('solo resolves the nearest angular target across ±π and rejects an off-center aim', () => {
  const game = active();
  Object.assign(game.drones[0], { yaw: Math.PI - .025, pitch: .2 });
  Object.assign(game.drones[1], { yaw: Math.PI - .05, pitch: .2 });
  assert.equal(shoot(game, 3000, { yaw: -Math.PI + .05, pitch: .2 }).droneId, game.drones[0].id);
  assert.equal(shoot(game, 3300, { yaw: -Math.PI + .091, pitch: .2 }).hit, false);
  assert.equal(shoot(game, 3600, { yaw: Math.PI - .025, pitch: .316 }).hit, false);
  assert.deepEqual(game.drones.map(d => d.hp), [10, 20]);
});

test('solo rooms persisted with the old clock field keep their wave in progress', () => {
  const game = active();
  game.tick(4200);
  const row = JSON.parse(JSON.stringify(game));
  row.soloAt = row.waveAt;
  delete row.waveAt;
  const restored = Object.assign(new Duel(row.code, row.players[0]), row);
  for (const time of [6600, 8000, 8400]) {
    game.tick(time);
    restored.tick(time);
    assert.deepEqual(restored.snapshot(), game.snapshot());
  }
});

test('attacks are warned, blocked by cover, and cancelled when the firing drone dies', () => {
  const game = active('heavy');
  const [first, second] = game.drones;
  game.tick(6600);
  assert.equal(first.windup, 1400);
  assert.equal(second.windup, null);
  game.input('a', cover(true), 6700);
  assert.equal(game.input('a', fire, 6900), false);
  game.tick(8000);
  assert.deepEqual(game.lastAttack, { id: first.id, sequence: 1, hit: false });
  assert.equal(game.players[0].hp, 100);
  game.input('a', cover(false), 8100);
  game.tick(9600);
  assert.equal(second.windup, 1400);
  game.tick(11000);
  assert.deepEqual(game.lastAttack, { id: second.id, sequence: 2, hit: true });
  assert.equal(game.players[0].hp, 92);
  game.tick(12600);
  assert.equal(first.windup, 1400);
  shoot(game, 12600, first);
  game.tick(14000);
  assert.equal(game.lastAttack.sequence, 2);
  shoot(game, 14000, second);
  assert.equal(game.players[0].hp, 100);
  assert.equal(game.nextWaveMs, 2500);
  assert.equal(game.input('a', fire, 15000), false);
  game.tick(16499);
  assert.equal(game.nextWaveMs, 1);
  game.tick(16500);
  const room = game.snapshot();
  assert.equal(room.wave, 2);
  assert.equal(room.kills, 2);
  assert.equal(room.nextWaveMs, 0);
  assert.equal(room.drones.length, 3);
  assert.ok(room.drones.every(d => d.hp > first.maxHp && d.id !== first.id && d.id !== second.id));
  assert.ok(room.drones.some(d => d.yaw < -Math.PI / 2));
  assert.ok(room.drones.some(d => d.yaw > Math.PI / 2));
  game.tick(19850);
  assert.ok(room.drones[0].windup === null && game.drones[0].windup > 0);
  game.tick(21200);
  assert.equal(game.players[0].hp, 90);
});

test('solo pause and reconnect preserve wave, windup, weapon and reload through storage', () => {
  const game = active('carbine');
  game.input('a', fire, 3000);
  game.tick(6600);
  game.input('a', { type: 'reload' }, 6600);
  game.input('a', { type: 'pause', value: true }, 6600);
  assert.equal(simulationInterval(game.snapshot(), false), 2050);
  const row = JSON.parse(JSON.stringify(game));
  const restored = Object.assign(new Duel(row.code, row.players[0]), row);
  restored.connection('a', false, 7000);
  restored.connection('a', true, 27000);
  assert.equal(restored.phase, 'paused');
  assert.equal(restored.players[0].weapon, 'carbine');
  assert.equal(restored.players[0].ammo, 24);
  assert.equal(simulationInterval(restored.snapshot(), false), Infinity);
  restored.input('a', { type: 'pause', value: false }, 28000);
  assert.equal(restored.phase, 'countdown');
  restored.tick(31000);
  assert.deepEqual(restored.snapshot().drones, game.snapshot().drones);
  assert.equal(restored.drones[0].hp, 14);
  restored.tick(32400);
  assert.equal(restored.players[0].hp, 92);
});

test('a late tick always telegraphs before damage, death ends play and a rematch starts clean', () => {
  const game = active('heavy');
  const oldId = game.drones[0].id;
  shoot(game, 3000, game.drones[1]);
  let now = 3000;
  for (let i = 1; i <= 13; i++) {
    game.tick(now += 8000);
    assert.ok(game.drones[0].windup > 0);
    game.tick(now += game.drones[0].windup);
    assert.equal(game.lastAttack.sequence, i);
    assert.equal(game.players[0].hp, Math.max(0, 100 - 8 * i));
  }
  assert.equal(game.phase, 'finished');
  assert.equal(game.winner, null);
  assert.equal(game.kills, 1);
  assert.equal(game.tick(now + 1000), false);
  assert.equal(game.input('a', fire, now + 1000), false);
  game.input('a', { type: 'ready' }, now + 1000);
  assert.equal(game.round, 2);
  assert.equal(game.phase, 'countdown');
  assert.equal(game.wave, 1);
  assert.equal(game.kills, 0);
  assert.equal(game.lastAttack, null);
  assert.notEqual(game.drones[0].id, oldId);
  assert.equal(game.players[0].hp, 100);
  assert.equal(game.players[0].ammo, 6);
});

test('long solo runs keep unique targets, bounded notifications and 20 HP wave recovery', () => {
  const game = active('heavy');
  const ids = new Set();
  let now = 3000;
  game.players[0].hp = 25;
  for (let wave = 1; wave <= 12; wave++) {
    assert.equal(game.wave, wave);
    const room = game.snapshot();
    assert.ok(Buffer.byteLength(JSON.stringify({ room, shot: fire, moving: false })) < 8000);
    assert.ok(room.drones.length <= 7);
    assert.ok(Math.abs(room.drones[0].yaw) <= .16);
    for (const d of room.drones) {
      assert.ok(!ids.has(d.id));
      ids.add(d.id);
    }
    while (game.drones.length) {
      game.input('a', cover(false), now);
      assert.equal(shoot(game, now, game.drones[0]).hit, true);
      game.input('a', cover(true), now);
      if (game.drones.length) game.tick(now += game.players[0].ammo ? 550 : 1900);
    }
    assert.equal(game.kills, ids.size);
    assert.equal(game.players[0].hp, Math.min(100, 25 + 20 * wave));
    game.tick(now += 2500);
  }
});
