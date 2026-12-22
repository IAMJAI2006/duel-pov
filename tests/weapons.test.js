import test from 'node:test';
import assert from 'node:assert/strict';
import { Duel } from '../server/duel.js';
import { WEAPONS } from '../public/js/weapons.js';

const host = { id: 'a', name: 'Nova' };
const guest = { id: 'b', name: 'Bolt' };
const fire = { type: 'fire', weapon: 'heavy', dmg: 500, capacity: 999, ammo: 999, interval: 0 };

function start(mode, first, second) {
  const game = new Duel('ABCDEF', host, mode);
  game.add(guest);
  game.input('a', { type: 'ready', weapon: first, consent: true }, 0);
  game.input('b', { type: 'ready', weapon: second, consent: true }, 0);
  game.tick(3000);
  return game;
}

test('weapons are chosen on ready only, with the legacy pistol as default', () => {
  const game = new Duel('ABCDEF', host, 'arena');
  for (const weapon of ['unknown', null, false, 1, ['heavy'], { dmg: 100 }, '__proto__', 'constructor']) {
    assert.equal(game.input('a', { type: 'ready', weapon }, 0).code, 'BAD_WEAPON');
    assert.equal(game.players[0].ready, false);
    assert.equal(game.snapshot().players[0].weapon, 'pistol');
  }
  game.input('a', { type: 'ready', weapon: 'carbine' }, 0);
  assert.equal(game.input('a', { type: 'ready', weapon: 'heavy' }, 1), false);
  assert.equal(game.snapshot().players[0].ammo, 24);
  game.add(guest);
  game.input('b', { type: 'ready' }, 100);
  assert.equal(game.input('a', { type: 'ready', weapon: 'heavy' }, 200), false);
  game.tick(3100);
  assert.equal(game.input('a', { type: 'weapon', weapon: 'heavy' }, 3100), false);
  assert.equal(game.input('a', fire, 3100).hit, true);
  assert.deepEqual(game.snapshot().players.map(p => [p.weapon, p.ammo, p.hp]),
    [['carbine', 23, 100], ['pistol', 12, 94]]);
  assert.equal(game.snapshot().magazineSize, 12);
  assert.equal(game.snapshot().reloadDuration, 1600);
});

for (const [id, name, capacity, interval, reload, dmg] of [
  ['pistol', 'Vector P12', 12, 300, 1600, 10],
  ['carbine', 'Arc C24', 24, 165, 2050, 6],
  ['heavy', 'Titan H6', 6, 550, 1900, 20]
]) {
  test(id + ' enforces its cadence, magazine size and server reload deadline', () => {
    assert.deepEqual(WEAPONS[id], { name, capacity, interval, reload, dmg });
    const game = start('arena', id);
    game.input('a', { type: 'aim', x: 1, y: 0 }, 3000);
    let now = 3000;
    for (let i = 1; i <= capacity; i++) {
      if (i > 1) {
        assert.equal(game.input('a', fire, now + interval - 1), false);
        now += interval;
      }
      assert.equal(game.input('a', fire, now).hit, false);
      assert.equal(game.snapshot().players[0].ammo, capacity - i);
    }
    assert.equal(game.snapshot().players[0].reloadMs, reload);
    assert.equal(game.input('a', fire, now + reload - 1), false);
    const row = JSON.parse(JSON.stringify(game));
    const restored = Object.assign(new Duel(row.code, row.players[0]), row);
    now += reload;
    restored.tick(now);
    assert.equal(restored.snapshot().players[0].ammo, capacity);
    assert.equal(restored.input('a', fire, now, now - 1), false);
    assert.equal(restored.input('a', fire, now).hit, false);
    restored.input('a', { type: 'reload', reload: 0 }, now);
    assert.equal(restored.snapshot().players[0].reloadMs, reload);
  });
}

for (const mode of ['tag', 'duo']) {
  test(mode + ' uses each player’s own damage while still requiring a valid sighting', () => {
    const game = start(mode, 'heavy', 'carbine');
    const observation = index => ({
      ...(mode === 'tag' ? { badge: game.badges[index] } : { people: 1, stableMs: 300 }),
      age: 0, confidence: .9, quad: [[.4,.4],[.6,.4],[.6,.6],[.4,.6]]
    });
    assert.equal(game.input('a', fire, 3000).hit, false);
    assert.deepEqual(game.input('a', { ...fire, observation: observation(1) }, 3550),
      { type: 'shot', by: 'a', hit: true });
    assert.deepEqual(game.input('b', { ...fire, observation: observation(0) }, 3550),
      { type: 'shot', by: 'b', hit: true });
    assert.deepEqual(game.players.map(p => [p.hp, p.ammo]), [[94, 4], [80, 23]]);
    game.input('b', { type: 'cover', value: true }, 3551);
    assert.equal(game.input('a', { ...fire, observation: observation(1) }, 4100).hit, false);
    assert.equal(game.players[1].hp, 80);
  });
}

test('arena dodges after crossing health thresholds and rematches allow new loadouts', () => {
  const game = start('arena', 'heavy', 'carbine');
  const target = game.players[1];
  for (let i = 0; i < 5; i++) {
    const time = 3000 + 550 * i;
    game.input('a', { type: 'aim', x: 0, y: target.y }, time);
    assert.equal(game.input('a', fire, time).hit, true);
    if (i === 1) assert.equal(target.y, -.17);
    if (i === 2) assert.equal(target.y, .14);
  }
  assert.equal(game.winner, 'a');
  game.input('a', { type: 'ready', weapon: 'pistol' }, 6000);
  game.input('b', { type: 'ready' }, 6000);
  assert.deepEqual(game.snapshot().players.map(p => [p.weapon, p.ammo, p.score]),
    [['pistol', 12, 1], ['carbine', 24, 0]]);
});

test('stored rooms with no weapon IDs keep pistol ammunition and existing damage', () => {
  const game = start('arena');
  game.input('a', fire, 3000);
  const row = JSON.parse(JSON.stringify(game));
  for (const player of row.players) delete player.weapon;
  const restored = Object.assign(new Duel(row.code, row.players[0]), row);
  assert.deepEqual(restored.snapshot().players.map(p => [p.weapon, p.ammo, p.hp]),
    [['pistol', 11, 100], ['pistol', 12, 90]]);
  assert.equal(restored.input('a', fire, 3300).hit, true);
  assert.equal(restored.players[1].hp, 80);
});
