import test from 'node:test';
import assert from 'node:assert/strict';
import { Duel } from '../server/duel.js';
import { simulationInterval } from '../server/cloud.js';

const fire = { type: 'fire', ammo: 999, reloadUntil: 0, hit: true, reloadMs: 0 };
const reload = { type: 'reload', ammo: 999, reloadMs: 0, reloadDuration: 1 };
const magazines = game => game.snapshot().players.map(p => [p.ammo, p.reloadMs]);

function start(mode) {
  const game = new Duel('ABCDEF', { id: 'a', name: 'Nova' }, mode);
  game.add({ id: 'b', name: 'Jet' });
  for (const id of ['a', 'b']) game.input(id, { type: 'ready', consent: true }, 0);
  game.tick(3000);
  return game;
}

for (const mode of ['arena', 'tag', 'duo']) {
  test(mode + ' counts misses and completes an automatic reload after exactly 1600 ms', () => {
    const game = start(mode);
    assert.equal(game.snapshot().magazineSize, 12);
    assert.equal(game.snapshot().reloadDuration, 1600);
    assert.deepEqual(magazines(game), [[12, 0], [12, 0]]);
    assert.equal(game.input('a', reload, 3000), false);
    // Aim away in arena. Camera modes receive no sighting, even when hit:true is present.
    game.input('a', { type: 'aim', x: 1, y: 0 }, 3000);
    for (let i = 0; i < 12; i++) {
      const time = 3000 + 300 * i;
      assert.deepEqual(game.input('a', fire, time), { type: 'shot', by: 'a', hit: false });
      assert.equal(game.input('a', fire, time + 1), false);
      assert.equal(game.snapshot().players[0].ammo, 11 - i);
    }
    assert.equal(game.players[1].hp, 100);
    assert.deepEqual(magazines(game), [[0, 1599], [12, 0]]);
    assert.equal(game.input('a', reload, 6600), false);
    assert.equal(game.input('a', { type: 'ammo', ammo: 12 }, 7000), false);
    assert.equal(game.input('a', fire, 7899), false);
    assert.deepEqual(magazines(game), [[0, 1], [12, 0]]);
    assert.equal(game.tick(7900), true);
    assert.deepEqual(magazines(game), [[12, 0], [12, 0]]);
    // The database may unblock after the deadline for a shot that arrived before it.
    assert.equal(game.input('a', fire, 7900, 7899), false);
    assert.equal(game.input('a', fire, 7900).hit, false);
    assert.equal(game.tick(8000), false);
    assert.deepEqual(magazines(game), [[11, 0], [12, 0]]);
  });
}

test('manual reload works behind cover and completes independently for each player', () => {
  const game = start('arena');
  game.input('a', { type: 'cover', value: true }, 3000);
  assert.equal(game.input('a', fire, 3000), false);
  assert.equal(game.input('b', fire, 3000).hit, false);
  assert.deepEqual(magazines(game), [[12, 0], [11, 0]]);
  game.input('a', { type: 'cover', value: false }, 3010);
  assert.equal(game.input('a', fire, 3020).hit, true);
  game.input('a', { type: 'cover', value: true }, 3030);
  assert.equal(game.input('a', reload, 3100), true);
  assert.deepEqual(magazines(game), [[11, 1600], [11, 0]]);
  assert.equal(game.input('b', reload, 3200), true);
  assert.equal(game.input('a', reload, 3500), false);
  game.input('a', { type: 'cover', value: false }, 3700);
  assert.equal(game.input('a', fire, 4699), false);
  assert.deepEqual(magazines(game), [[11, 1], [11, 101]]);
  assert.equal(game.tick(4700), true);
  assert.deepEqual(magazines(game), [[12, 0], [11, 100]]);
  assert.equal(game.tick(4800), true);
  assert.deepEqual(magazines(game), [[12, 0], [12, 0]]);
});

test('hosted driver wakes for each reload deadline and sleeps when an idle duel is full', () => {
  for (const mode of ['arena', 'tag', 'duo']) {
    const game = start(mode);
    assert.equal(simulationInterval(game.snapshot(), false), Infinity);
    game.input('a', fire, 3000);
    game.input('b', fire, 3000);
    game.input('a', reload, 3100);
    assert.equal(simulationInterval(game.snapshot(), false), 1600);
    game.input('b', reload, 3500);
    assert.equal(simulationInterval(game.snapshot(), false), 1200);
    if (mode === 'arena') assert.equal(simulationInterval(game.snapshot(), true), 50);
    assert.equal(game.tick(4700), true);
    assert.equal(simulationInterval(game.snapshot(), false), 400);
    assert.equal(game.tick(5100), true);
    assert.equal(simulationInterval(game.snapshot(), false), Infinity);
  }
});

test('reload deadlines survive stored rooms and reconnect while idle magazines retain their counts', () => {
  const game = start('duo');
  game.input('a', fire, 3000);
  game.input('b', fire, 3000);
  game.input('a', reload, 3100);
  game.connection('b', false, 3200);
  const row = JSON.parse(JSON.stringify(game));
  const restored = Object.assign(new Duel(row.code, row.players[0]), row);
  assert.deepEqual(magazines(restored), [[11, 1500], [11, 0]]);
  assert.equal(restored.input('b', reload, 3400), false);
  restored.connection('b', true, 3900);
  assert.equal(restored.phase, 'countdown');
  assert.deepEqual(magazines(restored), [[11, 800], [11, 0]]);
  assert.equal(restored.tick(4700), true);
  assert.deepEqual(magazines(restored), [[12, 0], [11, 0]]);
  restored.tick(6900);
  assert.equal(restored.phase, 'active');
  assert.deepEqual(magazines(restored), [[12, 0], [11, 0]]);
});

test('a room saved before magazines existed receives full magazines without resetting HP', () => {
  const game = start('arena');
  game.input('a', fire, 3000);
  const row = JSON.parse(JSON.stringify(game));
  delete row.time;
  for (const player of row.players) {
    delete player.ammo;
    delete player.reloadUntil;
  }
  const restored = Object.assign(new Duel(row.code, row.players[0]), row);
  assert.deepEqual(magazines(restored), [[12, 0], [12, 0]]);
  assert.equal(restored.input('a', fire, 3300).hit, true);
  assert.deepEqual(magazines(restored), [[11, 0], [12, 0]]);
  assert.equal(restored.players[1].hp, 80);
});
