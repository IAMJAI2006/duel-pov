import test from 'node:test';
import assert from 'node:assert/strict';
import { Duel } from '../server/duel.js';
import { simulationInterval } from '../server/cloud.js';
import {
  KILL_POINTS, ASSIST_POINTS, GRENADE_COST, GRENADE_RADIUS, GRENADE_DAMAGE, GRENADE_COOLDOWN_MS
} from '../public/js/rewards.js';

const fire = { type: 'fire', points: 99999, damage: 200, earned: 99999, contributors: ['d'] };
const grenade = {
  type: 'grenade', by: 'b', hit: true, affected: ['fake'], points: 900, cost: 0,
  grenadeUntil: 0, x: 2, y: -.8, damage: 500, radius: 5
};
const aim = (x = 0, y = 0) => ({ type: 'aim', x, y });
const wallet = (game, i = 0) => {
  const { points, earned, grenadeMs } = game.snapshot().players[i];
  return [points, earned, grenadeMs];
};
function start(mode, weapons = ['heavy', 'pistol']) {
  const game = new Duel('ABCDEF', { id: 'a', name: 'Nova' }, mode, weapons.length);
  for (const id of ['b', 'c', 'd'].slice(0, weapons.length - 1)) game.add({ id, name: id });
  game.players.forEach((p, i) =>
    game.input(p.id, { type: 'ready', weapon: weapons[i], consent: true, points: 500 }, 0));
  game.tick(3000);
  assert.equal(game.phase, 'active');
  return game;
}
function restored(game) {
  const row = JSON.parse(JSON.stringify(game));
  return Object.assign(new Duel(row.code, row.players[0]), row);
}
function fund(game, points = 300) {
  game.players[0].points = game.players[0].earned = points;
}

test('shared rewards and pulse constants match the authoritative rules', () => {
  assert.deepEqual([KILL_POINTS, ASSIST_POINTS, GRENADE_COST, GRENADE_RADIUS, GRENADE_DAMAGE, GRENADE_COOLDOWN_MS],
    [100, 25, 300, .72, 60, 4000]);
});

for (const mode of ['solo', 'coop', 'zombies']) {
  test(mode + ' three earned kills buy one pulse during reload without spending ammo', () => {
    const game = start(mode);
    assert.deepEqual(wallet(game), [0, 0, 0]);
    assert.equal(game.input('a', grenade, 3000), false);
    let now = 3000;
    while (game.kills < 3) {
      if (game.nextWaveMs) game.tick(now += 2500);
      const d = game.drones[0];
      game.input('a', aim(d.yaw, d.pitch), now);
      assert.deepEqual(game.input('a', fire, now), { type: 'shot', by: 'a', hit: true, droneId: d.id });
      assert.deepEqual(wallet(game), [game.kills * 100, game.kills * 100, 0]);
      if (game.kills < 3) {
        assert.equal(game.input('a', grenade, now), false);
        if (!game.nextWaveMs) now += 550;
      }
    }
    if (game.nextWaveMs) {
      assert.equal(game.input('a', grenade, now + 1000), false);
      game.tick(now += 2500);
      assert.equal(game.input('a', grenade, now, now - 1), false);
    }
    assert.deepEqual(wallet(game), [300, 300, 0]);
    const target = game.drones[0];
    const ammo = game.players[0].ammo;
    game.input('a', aim(target.yaw, target.pitch), now);
    game.input('a', { type: 'reload' }, now);
    const shot = game.input('a', grenade, now);
    assert.deepEqual(shot, { type: 'shot', by: 'a', hit: true, grenade: true,
      x: target.yaw, y: target.pitch, affected: mode === 'solo' ? [target.id] : ['1-2-1', '1-2-2', '1-2-3'] });
    assert.equal(game.kills, 3 + shot.affected.length);
    assert.equal(game.players[0].score, game.kills);
    assert.deepEqual(wallet(game), [0, 300, 4000]);
    assert.equal(game.players[0].ammo, ammo);
    assert.equal(game.snapshot().players[0].reloadMs, 1900);
    assert.equal(game.input('a', grenade, now), false);
    assert.ok(game.players.every(p => p.hp === 100));
  });
}

test('distinct contributors earn one assist each even across a stored game', () => {
  let game = start('coop', ['carbine', 'carbine', 'heavy', 'pistol']);
  game.input('a', fire, 3000);
  game.input('a', fire, 3165);
  game.input('b', fire, 3165);
  assert.equal(game.drones[0].hp, 2);
  assert.doesNotMatch(JSON.stringify(game.snapshot()), /contributors|grenadeUntil/);
  game = restored(game);
  game.input('c', fire, 3200);
  assert.deepEqual(game.players.map(p => [p.score, p.points, p.earned]),
    [[0, 25, 25], [0, 25, 25], [1, 100, 100], [0, 0, 0]]);
  assert.equal(game.kills, 1);
  assert.equal(game.input('d', fire, 3200).hit, false);
  assert.deepEqual(wallet(game, 3), [0, 0, 0]);
});

test('one pulse can clear a wave with no kill or assist rewards and only one heal', () => {
  const game = start('zombies');
  fund(game);
  game.input('b', fire, 3000);
  game.players[0].hp = 30;
  game.players[1].hp = 0;
  game.tick(7000);
  assert.equal(game.drones[0].windup, 1400);
  const ids = game.drones.map(d => d.id);
  assert.deepEqual(game.input('a', grenade, 7000).affected, ids);
  assert.equal(game.kills, 3);
  assert.equal(game.drones.length, 0);
  assert.equal(game.nextWaveMs, 2500);
  assert.deepEqual(game.players.map(p => [p.hp, p.score, p.points, p.earned]), [[50, 3, 0, 300], [40, 0, 0, 0]]);
  game.tick(9500);
  assert.equal(game.wave, 2);
  assert.equal(game.lastAttack, null);
});

test('wrapped aim and pitch define the pulse radius with 60 damage and no friendly damage', () => {
  const game = start('coop', ['pistol', 'heavy', 'heavy']);
  fund(game);
  const [a, b, c, d] = game.drones;
  const x = Math.PI - .05;
  Object.assign(a, { yaw: -Math.PI + .04, pitch: .1, hp: 80, maxHp: 80 });
  Object.assign(b, { yaw: x, pitch: .72 });
  Object.assign(c, { yaw: x, pitch: .7201 });
  Object.assign(d, { yaw: x - .6, pitch: .6 });
  game.input('a', aim(x, 0), 3000);
  assert.deepEqual(game.input('a', grenade, 3000).affected, [a.id, b.id]);
  assert.deepEqual(game.drones.map(target => target.hp), [20, 20, 20]);
  assert.deepEqual(game.players.map(p => p.hp), [100, 100, 100]);
  assert.equal(game.players[0].score, 1);
  assert.deepEqual(wallet(game), [0, 300, 4000]);
  game.input('b', aim(a.yaw, a.pitch), 3001);
  game.input('b', fire, 3001);
  assert.deepEqual(wallet(game), [25, 325, 3999]);
  assert.deepEqual(wallet(game, 1), [100, 100, 0]);
});

test('misses still cost points and a cooldown survives reconnect and stale queued throws', () => {
  let game = start('solo');
  fund(game, 900);
  game.input('a', aim(-2, .8), 3000);
  assert.deepEqual(game.input('a', grenade, 3000),
    { type: 'shot', by: 'a', grenade: true, x: -2, y: .8, hit: false, affected: [] });
  assert.equal(game.input('a', grenade, 3001), false);
  assert.deepEqual(wallet(game), [600, 900, 3999]);
  game.connection('a', false, 3100);
  assert.equal(simulationInterval(game.snapshot(), false), 3900);
  game = restored(game);
  game.connection('a', true, 3200);
  assert.equal(game.input('a', grenade, 6000), false);
  game.tick(6200);
  assert.deepEqual(wallet(game), [600, 900, 800]);
  assert.equal(game.input('a', grenade, 6999), false);
  assert.equal(simulationInterval(game.snapshot(), false), 1);
  assert.equal(game.tick(7000), true);
  assert.deepEqual(wallet(game), [600, 900, 0]);
  assert.equal(game.input('a', grenade, 7000, 6999), false);
  assert.equal(game.input('a', grenade, 7000).grenade, true);
  assert.deepEqual(wallet(game), [300, 900, 4000]);
});

test('cover, downed state, revival, pause, countdown and game over prevent purchases', () => {
  const game = start('coop');
  fund(game);
  game.input('a', { type: 'cover', value: true }, 3000);
  assert.equal(game.input('a', grenade, 3000), false);
  game.input('a', { type: 'cover', value: false }, 3000);
  game.players[1].hp = 0;
  game.input('a', { type: 'revive', value: true }, 3000);
  assert.equal(game.input('a', grenade, 3001), false);
  game.input('a', { type: 'pause', value: true }, 3100);
  assert.equal(game.input('a', grenade, 3200), false);
  game.input('a', { type: 'pause', value: false }, 3300);
  assert.equal(game.input('a', grenade, 6299), false);
  game.tick(6300);
  game.players[1].hp = 40;
  game.players[0].hp = 0;
  assert.equal(game.input('a', grenade, 6300), false);
  game.phase = 'finished';
  assert.equal(game.input('a', grenade, 6300), false);
  assert.deepEqual(wallet(game), [300, 300, 0]);
  for (const p of game.players) game.input(p.id, { type: 'ready' }, 6400);
  assert.deepEqual(wallet(game), [0, 0, 0]);
});

test('legacy wave rooms earn from zero, and a fresh solo run resets the previous wallet and cooldown', () => {
  const game = start('solo');
  for (const field of ['points', 'earned', 'grenadeUntil']) delete game.players[0][field];
  delete game.waveReadyAt;
  const old = restored(game);
  assert.deepEqual(wallet(old), [0, 0, 0]);
  assert.equal(old.input('a', grenade, 3000), false);
  old.input('a', fire, 3000);
  assert.deepEqual(wallet(old), [100, 100, 0]);
  fund(old, 700);
  old.input('a', aim(2, 0), 3100);
  old.input('a', grenade, 3100);
  old.phase = 'finished';
  old.input('a', { type: 'ready', points: 900 }, 4000);
  assert.deepEqual(wallet(old), [0, 0, 0]);
  assert.equal(old.players[0].score, 0);
});

test('duel modes have no wallet or grenade capabilities', () => {
  for (const mode of ['arena', 'tag', 'duo']) {
    const game = start(mode);
    const before = game.snapshot();
    assert.equal(game.input('a', grenade, 3100), false);
    assert.deepEqual(game.snapshot(), before);
    assert.doesNotMatch(JSON.stringify(before), /grenade|earned|points/);
  }
});
