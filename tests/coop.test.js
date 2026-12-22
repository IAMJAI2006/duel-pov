import test from 'node:test';
import assert from 'node:assert/strict';
import { Duel } from '../server/duel.js';
import { simulationInterval } from '../server/cloud.js';

const host = { id: 'a', name: 'Nova' };
const guest = { id: 'b', name: 'Jet' };
const fire = { type: 'fire', by: 'b', targetId: 'b', hit: true, damage: 500, score: 200 };
const ready = { type: 'ready', weapon: 'heavy' };
const revive = value => ({ type: 'revive', value, duration: 0, hp: 100 });
const cover = value => ({ type: 'cover', value });

function start(mode) {
  const game = new Duel('ABCDEF', host, mode, 2);
  game.add(guest);
  game.input('a', ready, 0);
  game.input('b', ready, 0);
  game.tick(3000);
  return game;
}

function shoot(game, id, drone, time, offset = 0) {
  game.input(id, { type: 'aim', x: drone.yaw, y: drone.pitch + offset }, time);
  return game.input(id, fire, time);
}

for (const mode of ['coop', 'zombies']) {
  const zombies = mode === 'zombies';
  const windupAt = zombies ? 7000 : 6400;
  const strikeAt = windupAt + 1400;
  const interval = zombies ? 2000 : 2500;
  const damage = zombies ? 12 : 10;

  test(mode + ' requires two seats, shares enemies and never targets a teammate with player fire', () => {
    const game = new Duel('ABCDEF', host, mode, 2);
    assert.equal(game.snapshot().players[0].reviveMs, 0);
    assert.deepEqual(game.snapshot().drones, []);
    game.input('a', ready, 0);
    assert.equal(game.phase, 'lobby');
    assert.equal(game.add(guest), true);
    assert.equal(game.add({ id: 'c' }), false);
    game.input('b', ready, 0);
    assert.equal(game.phase, 'countdown');
    assert.equal(game.input('a', fire, 2999), false);
    game.tick(3000);
    const room = game.snapshot();
    assert.equal(room.mode, mode);
    assert.equal(simulationInterval(room, false), 160);
    assert.equal(room.wave, 1);
    assert.equal(room.drones.length, 3);
    assert.deepEqual(room.drones.map(d => d.yaw), [0, .52, -.52]);
    assert.ok(room.drones.every(d => d.maxHp === 20 && d.hp === 20 && d.approach === 0));
    assert.deepEqual(room.drones.map(d => d.targetId), ['a', 'b', 'a']);
    assert.equal(game.input('a', revive(true), 3000), false);
    assert.deepEqual(game.input('a', fire, 3000), {
      type: 'shot', by: 'a', hit: true, droneId: room.drones[0].id
    });
    // The second shot at the same position cannot hit the already removed enemy.
    assert.deepEqual(game.input('b', fire, 3000), { type: 'shot', by: 'b', hit: false });
    assert.deepEqual(game.players.map(p => p.hp), [100, 100]);
    shoot(game, 'b', room.drones[1], 3550);
    assert.deepEqual(game.players.map(p => p.score), [1, 1]);
    assert.equal(game.kills, 2);
    game.players[0].hp = 0;
    game.players[1].hp = 56;
    shoot(game, 'b', room.drones[2], 4100);
    assert.deepEqual(game.players.map(p => p.score), [1, 2]);
    assert.equal(game.kills, 3);
    assert.deepEqual(game.players.map(p => p.hp), [40, 76]);
    assert.equal(game.nextWaveMs, 2500);
    game.tick(6600);
    assert.equal(game.wave, 2);
    assert.equal(game.drones.length, 4);
    assert.ok(game.drones.every(d => d.hp > 20 && d.windup === null));
    assert.equal(game.input('a', { type: 'move', dir: 1 }, 6601), false);
    game.input('a', { type: 'aim', x: -3.1, y: 0 }, 6601);
    assert.equal(game.players[0].aimX, -3.1);
  });

  test(mode + ' telegraphs one enemy at a time, honors cover and alternates targets', () => {
    const game = start(mode);
    game.tick(windupAt);
    const [first, second] = game.drones;
    assert.equal(first.windup, 1400);
    assert.equal(first.targetId, host.id);
    assert.equal(game.drones.filter(d => d.windup !== null).length, 1);
    game.input('a', cover(true), windupAt);
    assert.equal(game.input('a', fire, windupAt), false);
    game.tick(strikeAt);
    assert.deepEqual(game.lastAttack, { id: first.id, targetId: host.id, sequence: 1, hit: false });
    assert.equal(first.approach, 0);
    game.tick(strikeAt + interval - 1400);
    assert.equal(second.windup, 1400);
    assert.equal(second.targetId, guest.id);
    game.tick(strikeAt + interval);
    assert.deepEqual(game.lastAttack, { id: second.id, targetId: guest.id, sequence: 2, hit: true });
    assert.deepEqual(game.players.map(p => p.hp), [100, 100 - damage]);
    game.tick(strikeAt + 2 * interval - 1400);
    const attacker = game.drones.find(d => d.windup !== null);
    assert.equal(attacker.targetId, 'a');
    shoot(game, 'b', attacker, strikeAt + 2 * interval - 1000);
    game.tick(strikeAt + 2 * interval);
    assert.equal(game.lastAttack.sequence, 2);
  });

  test(mode + ' revive requires an uninterrupted 2500 ms hold out of cover by the survivor', () => {
    const game = start(mode);
    const [a, b] = game.players;
    a.hp = 1;
    game.tick(windupAt);
    game.tick(strikeAt);
    const t = strikeAt;
    assert.equal(a.hp, 0);
    assert.equal(game.phase, 'active');
    assert.ok(game.drones.every(d => d.targetId === 'b'));
    for (const event of [fire, cover(true), revive(true), { type: 'reload' }]) {
      assert.equal(game.input('a', event, t), false);
    }
    game.input('b', cover(true), t);
    assert.equal(game.input('b', revive(true), t), false);
    game.input('b', cover(false), t);
    assert.equal(game.input('b', revive(1), t), false);
    assert.equal(game.input('b', revive(true), t), true);
    assert.equal(game.input('b', fire, t + 1), false);
    assert.equal(game.input('b', cover(true), t + 1), false);
    assert.equal(game.input('b', revive(true), t + 500), false);
    assert.equal(b.ammo, 6);
    assert.equal(b.cover, false);
    assert.deepEqual(game.snapshot().players.map(p => p.reviveMs), [0, 2000]);
    game.tick(t + 2499);
    assert.equal(simulationInterval(game.snapshot(), false), 1);
    game.input('b', revive(false), t + 2499);
    game.tick(t + 2500);
    assert.equal(a.hp, 0);
    game.input('b', revive(true), t + 2500);
    const row = JSON.parse(JSON.stringify(game));
    const saved = Object.assign(new Duel(row.code, row.players[0]), row);
    saved.tick(t + 4999);
    assert.equal(saved.players[0].hp, 0);
    saved.tick(t + 5000);
    assert.equal(saved.players[0].hp, 40);
    assert.deepEqual(saved.snapshot().players.map(p => p.reviveMs), [0, 0]);
    assert.ok(shoot(saved, 'a', saved.drones[0], t + 5000).hit);
  });

  test(mode + ' pause, disconnect and teammate replacement interrupt a rescue', () => {
    const game = start(mode);
    game.input('a', fire, 3000);
    game.players[1].hp = 0;
    game.input('a', revive(true), 3000);
    game.input('a', { type: 'pause', value: true }, 5000);
    assert.equal(game.snapshot().players[0].reviveMs, 0);
    game.input('a', { type: 'pause', value: false }, 6000);
    game.tick(9000);
    assert.equal(game.players[1].hp, 0);
    game.input('a', revive(true), 9000);
    game.connection('b', false, 9100);
    assert.equal(game.phase, 'paused');
    assert.equal(game.snapshot().players[0].reviveMs, 0);
    game.connection('b', true, 19000);
    game.tick(22000);
    assert.equal(game.phase, 'active');
    assert.equal(game.players[1].hp, 0);
    assert.equal(game.kills, 1);
    assert.equal(game.drones.length, 2);
    game.input('a', revive(true), 22000);
    game.remove('b');
    assert.equal(game.phase, 'lobby');
    assert.equal(game.snapshot().players[0].reviveMs, 0);
    assert.equal(game.players[0].score, 0);
    assert.equal(game.kills, 0);
    assert.equal(game.drones.length, 0);
    game.add({ id: 'c', name: 'Iris' });
    game.input('a', ready, 25000);
    game.input('c', ready, 25000);
    assert.deepEqual(game.drones.map(d => d.targetId), ['a', 'c', 'a']);
  });

  test(mode + ' a lethal strike cancels a later rescue, and a rematch resets team scores', () => {
    const game = start(mode);
    shoot(game, 'b', game.drones[2], 3000);
    game.players[0].hp = game.players[1].hp = 1;
    game.tick(windupAt);
    game.tick(strikeAt);
    game.tick(strikeAt + interval - 1400);
    game.input('b', revive(true), strikeAt + interval - 1400);
    // The late tick spans both deadlines, but the attack came first.
    game.tick(strikeAt + interval + 2000);
    assert.equal(game.phase, 'finished');
    assert.equal(game.winner, null);
    assert.equal(game.kills, 1);
    assert.deepEqual(game.snapshot().players.map(p => [p.hp, p.score, p.reviveMs]), [[0, 0, 0], [0, 1, 0]]);
    const end = strikeAt + interval + 2000;
    assert.equal(game.input('b', fire, end), false);
    game.input('b', ready, end);
    assert.equal(game.phase, 'finished');
    game.input('a', ready, end);
    assert.equal(game.phase, 'countdown');
    assert.equal(game.round, 2);
    assert.equal(game.wave, 1);
    assert.equal(game.kills, 0);
    assert.equal(game.lastAttack, null);
    assert.deepEqual(game.players.map(p => [p.hp, p.score]), [[100, 0], [100, 0]]);
  });
}

test('zombie hit radius grows continuously with approach, while drone radius stays fixed', () => {
  const game = start('zombies');
  const [zombie] = game.drones;
  assert.equal(shoot(game, 'a', zombie, 3000, .086).hit, false);
  game.tick(5000);
  assert.equal(zombie.approach, .5);
  assert.equal(shoot(game, 'a', zombie, 5000, .133).hit, false);
  assert.equal(shoot(game, 'b', zombie, 5000, .132).hit, true);
  game.tick(8200);
  const next = game.drones[0];
  assert.equal(next.approach, 1);
  assert.equal(shoot(game, 'a', next, 8200, .181).hit, false);
  assert.equal(shoot(game, 'b', next, 8200, .179).hit, true);
  const coop = start('coop');
  coop.tick(7800);
  assert.equal(shoot(coop, 'a', coop.drones[0], 7800, .116).hit, false);
  assert.equal(shoot(coop, 'b', coop.drones[0], 7800, .114).hit, true);
});

test('a release or shot received before the revive deadline cannot benefit from a database delay', () => {
  const game = start('coop');
  game.players[1].hp = 0;
  game.input('a', revive(true), 3000);
  game.input('a', revive(false), 5600, 5499);
  assert.equal(game.players[1].hp, 0);
  game.input('a', revive(true), 5700);
  game.tick(6400);
  game.tick(7800);
  game.tick(8200);
  assert.equal(game.players[1].hp, 40);
  assert.equal(game.input('a', fire, 8300, 8199), false);
  assert.equal(game.input('b', fire, 8300, 8199), false);
  assert.deepEqual(game.players.map(p => p.ammo), [6, 6]);
});

test('high waves keep unique targets and bounded notifications in both team modes', () => {
  for (const mode of ['coop', 'zombies']) {
    const game = start(mode);
    const ids = new Set();
    let now = 3000;
    game.input('b', cover(true), now);
    for (let wave = 1; wave <= 12; wave++) {
      assert.equal(game.wave, wave);
      assert.equal(game.drones.length, Math.min(wave + 2, mode === 'zombies' ? 11 : 9));
      for (const d of game.drones) {
        assert.ok(!ids.has(d.id));
        ids.add(d.id);
      }
      while (game.drones.length) {
        game.input('a', cover(false), now);
        const room = game.snapshot();
        const shot = shoot(game, 'a', room.drones[0], now);
        assert.equal(shot.hit, true);
        const notification = JSON.stringify({ room, shot, moving: false });
        assert.ok(Buffer.byteLength(notification) < 8000);
        assert.doesNotMatch(notification, /approachMs|reviveUntil|originYaw|canActFrom/);
        assert.ok(room.drones.every(d => d.approach >= 0 && d.approach <= 1 &&
          Math.abs(d.yaw) <= Math.PI && Math.abs(d.pitch) <= .85));
        game.input('a', cover(true), now);
        if (game.drones.length) game.tick(now += game.players[0].ammo ? 550 : 1900);
      }
      assert.equal(game.kills, ids.size);
      assert.deepEqual(game.players.map(p => p.hp), [100, 100]);
      game.tick(now += 2500);
    }
  }
});
