import assert from 'node:assert/strict';
import test from 'node:test';
import { Duel } from '../server/duel.js';

const player = id => ({ id, name: 'Pilot ' + id });
const ready = { type: 'ready', weapon: 'heavy' };
const fire = { type: 'fire' };
const pause = { type: 'pause', value: true };
const cover = { type: 'cover', value: true };
const restore = (game, now) => Duel.restore(JSON.parse(JSON.stringify(game)), now);

function launch(mode, size = 3, capacity = 8) {
  const game = new Duel('ABCDEF', player('a'), mode, capacity);
  for (const id of [...'bcd'].slice(0, size - 1)) game.add(player(id));
  assert.equal(game.snapshot().squad, false);
  for (const p of game.players) game.input(p.id, ready, 0);
  if (size < capacity) game.input('a', { type: 'start' }, 0);
  assert.equal(game.phase, 'countdown');
  assert.equal(game.snapshot().squad, size >= 3);
  return game;
}

function active(mode, size) {
  const game = launch(mode, size);
  game.tick(3000);
  return game;
}

function nextAttack(game) {
  const previous = game.lastAttack?.sequence;
  for (let i = 0; i < 50; i++) {
    game.tick(game.time + 200);
    if (game.lastAttack?.sequence !== previous) return game.lastAttack;
  }
  assert.fail('An attack was expected within ten seconds.');
}

for (const mode of ['coop', 'zombies']) {
  test(mode + ' squad status follows the starting roster, never room capacity or current size', () => {
    const pair = active(mode, 2);
    pair.connection('b', false, 3200);
    assert.equal(pair.phase, 'paused');
    pair.connection('b', true, 3500);
    assert.equal(pair.phase, 'countdown');
    assert.equal(pair.startsAt, 6500);
    pair.remove('b', 3600);
    assert.equal(pair.phase, 'lobby');

    const game = launch(mode, 3, 3);
    game.tick(1100);
    game.connection('a', false, 1200);
    game.remove('b', 1300);
    assert.equal(game.input('c', pause, 1400), false);
    game.connection('a', true, 1500);
    game.remove('a', 1600);
    assert.equal(game.phase, 'countdown');
    assert.equal(game.startsAt, 3000);
    assert.equal(game.countdown, 2);
    const solo = restore(game, 2000);
    solo.tick(3000);
    assert.equal(solo.phase, 'active');
    assert.ok(solo.squad && solo.snapshot().squad);
    assert.equal(solo.snapshot().hostId, 'c');
    assert.equal(solo.input('c', pause, 3000), false);
    assert.equal(solo.input('c', fire, 3000).hit, true);
    assert.equal(solo.kills, 1);
    assert.equal(solo.add(player('x')), false);
  });

  test(mode + ' keeps shooting and rotating live targets while seats are offline', () => {
    const game = active(mode, 4);
    game.input('d', fire, 3000);
    game.input('d', cover, 3200);
    game.players[3].hp = 53;
    game.connection('d', false, 3300);
    game.connection('b', false, 3500);
    assert.equal(game.input('d', fire, 3600), false);
    assert.equal(game.phase, 'active');
    assert.ok(game.drones.every(d => ['a', 'c'].includes(d.targetId)));
    assert.deepEqual([nextAttack(game).targetId, nextAttack(game).targetId], ['a', 'c']);
    assert.equal(game.players[0].hp, mode === 'coop' ? 90 : 88);
    assert.equal(game.players[2].hp, game.players[0].hp);
    assert.equal(game.players[1].hp, 100);
    game.connection('d', true, game.time);
    const rejoined = game.players[3];
    assert.equal(game.phase, 'active');
    assert.equal(game.startsAt, 3000);
    assert.deepEqual([rejoined.hp, rejoined.score, rejoined.points, rejoined.ammo, rejoined.cover],
      [53, 1, 100, 5, false]);
    assert.equal(nextAttack(game).targetId, 'd');
  });

  test(mode + ' next wave difficulty and targets count online players only', () => {
    const game = active(mode, 4);
    game.players[1].hp = 47;
    for (const id of ['b', 'c', 'd']) game.connection(id, false, 3000);
    let time = 3000;
    while (game.drones.length) {
      const { yaw: x, pitch: y } = game.drones[0];
      game.input('a', { type: 'aim', x, y }, time);
      assert.equal(game.input('a', fire, time).hit, true);
      time += 550;
    }
    assert.equal(game.players[1].hp, 47);
    game.tick(time + 2500);
    assert.equal(game.wave, 2);
    assert.equal(game.drones.length, 4);
    assert.ok(game.drones.every(d => d.maxHp === 30 && d.targetId === 'a'));
    game.connection('b', true, game.time);
    assert.equal(game.phase, 'active');
    assert.equal(game.wave, 2);
    assert.equal(game.kills, 5);
    assert.equal(game.players[0].points, 500);
  });

  test(mode + ' freezes a complete outage and resumes the exact phase without catch-up damage', () => {
    const game = launch(mode);
    game.tick(1200);
    for (const p of game.players) game.connection(p.id, false, 1200);
    assert.equal(game.phase, 'paused');
    assert.equal(game.tick(10000), false);
    const restored = restore(game, 10000);
    restored.connection('a', true, 10000);
    assert.equal(restored.phase, 'countdown');
    assert.equal(restored.countdown, 2);
    restored.tick(11799);
    assert.equal(restored.phase, 'countdown');
    restored.tick(11800);
    assert.equal(restored.phase, 'active');
    restored.tick(11800 + (mode === 'coop' ? 3400 : 4000));
    const warning = restored.snapshot().drones;
    assert.equal(warning[0].windup, 1400);
    restored.connection('a', false, restored.time);
    assert.equal(restored.phase, 'paused');
    const later = restored.time + 30000;
    restored.tick(later);
    assert.deepEqual(restored.snapshot().drones, warning);
    restored.connection('a', true, later);
    assert.equal(restored.phase, 'active');
    assert.deepEqual(restored.snapshot().drones, warning);
    assert.equal(restored.players[0].hp, 100);
    restored.tick(later + 1400);
    assert.equal(restored.lastAttack.targetId, 'a');
    assert.equal(restored.lastAttack.sequence, 1);
  });

  test(mode + ' a downed pilot returning first waits for the standing pilot to reconnect or expire', () => {
    for (const expired of [false, true]) {
      const game = active(mode);
      game.players[0].hp = game.players[1].hp = 0;
      for (const p of game.players) game.connection(p.id, false, 3100);
      game.connection('b', true, 6000);
      assert.equal(game.phase, 'paused');
      if (expired) {
        game.remove('c', 64000);
        assert.equal(game.phase, 'finished');
      } else {
        game.connection('c', true, 7000);
        assert.equal(game.phase, 'active');
        assert.ok(game.drones.every(d => d.targetId === 'c'));
        assert.equal(game.input('c', { type: 'revive', value: true, targetId: 'b' }, 7100), true);
        game.tick(9600);
        assert.equal(game.players[1].hp, 40);
      }
    }
  });

  test(mode + ' lone survivor can finish, return to the lobby and invite new pilots', () => {
    const game = active(mode);
    game.connection('a', false, 3000);
    game.connection('c', false, 3000);
    game.players[1].hp = 1;
    assert.equal(nextAttack(game).targetId, 'b');
    assert.equal(game.phase, 'finished');
    assert.equal(game.snapshot().squad, true);
    game.input('b', ready, game.time);
    assert.equal(game.phase, 'lobby');
    assert.equal(game.squad, false);
    assert.deepEqual(game.players.map(p => [p.id, p.ready, p.hp]), [['b', false, 100]]);
    assert.equal(game.snapshot().hostId, 'b');
    assert.equal(game.snapshot().maxPlayers, 8);
    assert.equal(game.add(player('e')), true);
    game.input('b', ready, game.time);
    game.input('e', ready, game.time);
    game.input('b', { type: 'start' }, game.time);
    assert.equal(game.phase, 'countdown');
    assert.equal(game.squad, false);
  });

  test(mode + ' rematch prunes disconnected seats and recomputes squad rules', () => {
    for (const size of [3, 4]) {
      const game = active(mode, size);
      game.connection('a', false, 3000);
      for (const p of game.players.slice(1)) p.hp = 1;
      for (let i = 1; i < size; i++) nextAttack(game);
      assert.equal(game.phase, 'finished');
      const rematch = game.players.slice(1).map(p => p.id);
      for (const id of rematch) game.input(id, ready, game.time);
      assert.equal(game.phase, 'countdown');
      assert.equal(game.round, 2);
      assert.deepEqual(game.players.map(p => p.id), rematch);
      assert.equal(game.snapshot().hostId, 'b');
      assert.equal(game.squad, rematch.length >= 3);
      assert.ok(game.drones.every(d => rematch.includes(d.targetId)));
      game.connection('a', true, game.time);
      assert.deepEqual(game.players.map(p => p.id), rematch);
    }
  });
}

test('legacy restoration upgrades active squads and preserves prelaunch or pair behavior', () => {
  for (const size of [2, 3]) {
    const game = active('coop', size);
    const data = JSON.parse(JSON.stringify(game));
    delete data.squad;
    data.phase = 'paused';
    data.players[0].paused = true;
    data.players[1].connected = false;
    const upgraded = Duel.restore(data, 4000);
    assert.equal(upgraded.squad, size === 3);
    assert.equal(upgraded.phase, size === 3 ? 'active' : 'paused');
    if (upgraded.squad) {
      assert.ok(upgraded.players.every(p => !p.paused));
      assert.ok(upgraded.drones.every(d => d.targetId !== 'b'));
    }
  }
  const lobby = new Duel('ABCDEF', player('a'), 'zombies');
  lobby.add(player('b'));
  lobby.add(player('c'));
  delete lobby.squad;
  assert.equal(restore(lobby, 4000).squad, false);
});

test('a quick socket handover clears that pilot’s held cover and revive without interrupting other rescues', () => {
  const game = active('zombies', 4);
  game.players[2].hp = game.players[3].hp = 0;
  game.input('a', { type: 'revive', value: true, targetId: 'c' }, 3000);
  game.input('b', { type: 'revive', value: true, targetId: 'd' }, 3000);
  game.connection('a', true, 3500);
  assert.equal(game.players[0].reviveTargetId, null);
  assert.equal(game.players[1].reviveTargetId, 'd');
  game.input('a', cover, 3600);
  assert.equal(game.players[0].cover, true);
  game.connection('a', true, 3700);
  assert.equal(game.players[0].cover, false);
  game.tick(5500);
  assert.deepEqual(game.players.map(p => p.hp), [100, 100, 0, 40]);
});

test('a complete outage freezes reload and pulse timers without refunding the pulse', () => {
  const game = active('coop');
  game.input('a', fire, 3000);
  game.input('a', { type: 'reload' }, 3000);
  game.players[0].points = game.players[0].earned = 300;
  game.input('a', { type: 'aim', x: 2, y: .8 }, 3000);
  game.input('a', { type: 'grenade' }, 3000);
  for (const p of game.players) game.connection(p.id, false, 3500);
  game.tick(22000);
  const resumed = restore(game, 25000);
  resumed.connection('a', true, 25000);
  const pilot = resumed.snapshot().players[0];
  assert.deepEqual([pilot.ammo, pilot.points, pilot.earned, pilot.grenadeMs, pilot.reloadMs], [5, 0, 300, 3500, 1400]);
  resumed.tick(26400);
  assert.equal(resumed.players[0].ammo, 6);
  resumed.tick(28500);
  assert.equal(resumed.snapshot().players[0].grenadeMs, 0);
});
