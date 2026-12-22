import test from 'node:test';
import assert from 'node:assert/strict';
import { Duel } from '../server/duel.js';
import { spawnWave } from '../server/coop.js';
import { simulationInterval } from '../server/cloud.js';

const ready = { type: 'ready', weapon: 'heavy' };
const start = { type: 'start' };
const rescue = targetId => ({ type: 'revive', value: true, targetId });
const release = { type: 'revive', value: false };
const member = id => ({ id, name: 'Pilot ' + id });
const ids = [...'abcdefgh'];

function team(mode, size = 8, capacity) {
  const game = new Duel('ABCDEF', member('a'), mode, capacity);
  for (const id of ids.slice(1, size)) assert.ok(game.add(member(id)));
  return game;
}

function active(mode, size = 8, capacity) {
  const game = team(mode, size, capacity);
  for (const p of game.players) game.input(p.id, ready, 0);
  if (size < game.seats) assert.equal(game.input('a', start, 0), true);
  game.tick(3000);
  assert.equal(game.phase, 'active');
  return game;
}

function nextAttack(game) {
  const sequence = game.lastAttack?.sequence;
  for (let n = 0; n < 50; n++) {
    game.tick(game.time + 200);
    if (game.lastAttack?.sequence !== sequence) return game.lastAttack;
  }
  assert.fail('Expected a team attack within 10 seconds.');
}

test('team capacity accepts only integers 2–8 and preserves legacy room limits', () => {
  for (const size of [null, 1, 9, 2.5, NaN, '8', false, [], {}]) {
    assert.equal(Duel.validTeamSize(size), false);
    assert.throws(() => team('coop', 1, size), RangeError);
  }
  for (let size = 2; size <= 8; size++) {
    const game = team('zombies', size, size);
    assert.equal(game.seats, size);
    assert.equal(game.add(member('x')), false);
    for (const p of game.players) game.input(p.id, ready, 0);
    assert.equal(game.phase, 'countdown');
  }
  const row = JSON.parse(JSON.stringify(team('coop', 2, 2)));
  delete row.maxPlayers;
  const restored = Object.assign(new Duel(row.code, row.players[0]), row);
  assert.equal(restored.snapshot().maxPlayers, 2);
  assert.equal(restored.add(member('c')), false);
  for (const mode of ['tag', 'arena', 'duo', 'solo']) {
    const game = new Duel('ABCDEF', member('a'), mode, 8);
    assert.equal(game.seats, mode === 'solo' ? 1 : 2);
    assert.equal(game.input('a', start, 0), false);
    assert.ok(!('maxPlayers' in game.snapshot()));
  }
});

for (const mode of ['coop', 'zombies']) {
  test(mode + ' partial lobbies require an explicit host launch with two or more ready pilots', () => {
    const game = team(mode, 1);
    assert.equal(game.snapshot().maxPlayers, 8);
    assert.equal(game.snapshot().hostId, 'a');
    game.input('a', ready, 0);
    assert.equal(game.input('a', start, 0).code, 'TEAM_NOT_READY');
    game.add(member('b'));
    assert.equal(game.input('a', start, 1).code, 'TEAM_NOT_READY');
    game.input('b', ready, 2);
    assert.equal(game.input('b', { ...start, hostId: 'b' }, 3).code, 'HOST_ONLY');
    assert.equal(game.phase, 'lobby');
    game.add(member('c'));
    game.input('c', ready, 4);
    game.connection('b', false, 5);
    assert.equal(game.input('a', start, 6).code, 'TEAM_NOT_READY');
    game.connection('b', true, 7);
    game.remove('a', 8);
    assert.equal(game.snapshot().hostId, 'b');
    assert.ok(game.players.every(p => p.ready));
    assert.equal(game.phase, 'lobby');
    assert.equal(game.input('c', start, 9).code, 'HOST_ONLY');
    assert.equal(game.input('b', start, 10), true);
    assert.equal(game.phase, 'countdown');
    assert.equal(game.snapshot().squad, false);
    assert.equal(game.add(member('d')), false);
    game.tick(3010);
    assert.equal(game.phase, 'active');
    assert.equal(game.add(member('d')), false);
    game.connection('c', false, 3100);
    assert.equal(game.add(member('d')), false);
    game.connection('c', true, 3400);
    assert.equal(game.phase, 'countdown');
  });

  test(mode + ' rotates attacks through all eight pilots in order and skips fallen teammates', () => {
    const game = active(mode);
    assert.equal(game.add(member('i')), false);
    assert.equal(game.snapshot().drones.length, 9);
    assert.deepEqual(game.drones.slice(0, 8).map(d => d.targetId), ids);
    assert.ok(game.drones.every(d => d.hp === 20));
    for (const id of ids) assert.equal(nextAttack(game).targetId, id);
    assert.ok(game.players.every(p => p.hp === (mode === 'zombies' ? 82 : 84)));
    game.players[0].hp = game.players[2].hp = 0;
    assert.equal(nextAttack(game).targetId, 'b');
    assert.equal(nextAttack(game).targetId, 'd');
    game.wave = 3;
    spawnWave(game);
    assert.ok(game.drones.length > 9 && game.drones.every(d => d.hp > 40));
  });

  test(mode + ' keeps one remaining squad member playing through departures and timeouts', () => {
    const game = active(mode, 5);
    assert.equal(game.input('c', { type: 'fire' }, 3000).hit, true);
    game.tick(mode === 'zombies' ? 8200 : 6400);
    const attacker = game.drones.find(d => d.windup);
    assert.equal(attacker.targetId, 'a');
    game.remove('a', game.time);
    assert.equal(game.phase, 'active');
    assert.equal(game.snapshot().hostId, 'b');
    assert.equal(attacker.windup, null);
    assert.ok(game.drones.every(d => d.targetId !== 'a'));
    assert.equal(game.players[1].score, 1);
    assert.equal(game.kills, 1);
    assert.equal(nextAttack(game).targetId, 'b');
    const sequence = game.lastAttack.sequence;
    game.connection('b', false, game.time);
    game.connection('d', false, game.time);
    assert.equal(game.phase, 'active');
    game.remove('b', 80000);
    assert.equal(game.phase, 'active');
    assert.equal(game.lastAttack, null);
    game.remove('d', 81000);
    assert.equal(game.phase, 'active');
    assert.equal(game.startsAt, 3000);
    assert.equal(game.snapshot().hostId, 'c');
    assert.equal(game.players[0].score, 1);
    assert.equal(game.add(member('a')), false);
    game.tick(84000);
    assert.equal(nextAttack(game).targetId, 'c');
    assert.equal(game.lastAttack.sequence, sequence + 1);
    game.remove('e', game.time);
    assert.equal(game.phase, 'active');
    assert.equal(game.snapshot().squad, true);
    assert.ok(game.players[0].hp < 100);
    assert.equal(game.players[0].score, 1);
    assert.equal(game.players[0].points, 100);
    assert.equal(game.kills, 1);
    assert.equal(game.add(member('f')), false);
    assert.equal(nextAttack(game).targetId, 'c');
  });

  test(mode + ' a partial team rematches after all remaining pilots vote, without reopening seats', () => {
    const game = active(mode, 4);
    game.players.forEach(p => { p.hp = 1; });
    for (let i = 0; i < 4; i++) nextAttack(game);
    assert.equal(game.phase, 'finished');
    assert.equal(game.add(member('e')), false);
    for (const id of ['b', 'c', 'd']) game.input(id, ready, game.time);
    assert.equal(game.phase, 'finished');
    game.remove('a', game.time);
    assert.equal(game.phase, 'countdown');
    assert.equal(game.round, 2);
    assert.equal(game.snapshot().hostId, 'b');
    assert.equal(game.drones.length, 4);
    assert.ok(game.players.every(p => p.hp === 100 && !p.ready));
  });

  test(mode + ' supports four concurrent independent rescue claims across storage and release', () => {
    const game = active(mode);
    for (const p of game.players.slice(4)) p.hp = 0;
    for (const invalid of ['a', 'b', 'missing', null, ['e'], { id: 'e' }]) {
      assert.equal(game.input('a', rescue(invalid), 3000), false);
    }
    assert.equal(game.input('a', rescue('h'), 3000), true);
    assert.equal(game.input('b', rescue('h'), 3000), false);
    assert.equal(game.input('b', rescue(), 3000), true);
    assert.equal(game.input('c', rescue(), 3000), true);
    assert.equal(game.input('d', rescue('g'), 3000), true);
    assert.deepEqual(game.snapshot().players.slice(0, 4).map(p => p.reviveTargetId), ['h', 'e', 'f', 'g']);
    assert.equal(game.input('c', release, 3090), true);
    assert.equal(game.snapshot().players[2].reviveTargetId, null);
    assert.equal(game.input('c', rescue('f'), 3100), true);
    const row = JSON.parse(JSON.stringify(game));
    const restored = Object.assign(new Duel(row.code, row.players[0]), row);
    restored.tick(5499);
    assert.equal(simulationInterval(restored.snapshot(), false), 1);
    restored.tick(5500);
    assert.deepEqual(restored.players.slice(4).map(p => p.hp), [40, 0, 40, 40]);
    assert.deepEqual(restored.snapshot().players.slice(0, 4).map(p => p.reviveMs), [0, 0, 100, 0]);
    restored.tick(5600);
    assert.ok(restored.players.slice(4).every(p => p.hp === 40));
    assert.ok(restored.snapshot().players.every(p => p.reviveTargetId === null && !p.reviveMs));
  });
}

test('squad departures cancel only related rescues and opening settings leaves other holds intact', () => {
  const game = active('coop');
  for (const p of game.players.slice(4)) p.hp = 0;
  game.input('a', rescue('e'), 3000);
  game.input('b', rescue('f'), 3000);
  game.input('c', rescue('g'), 3000);
  game.remove('f', 3100);
  assert.deepEqual(game.snapshot().players.slice(0, 3).map(p => p.reviveTargetId), ['e', null, 'g']);
  game.remove('a', 3200);
  assert.equal(game.input('b', rescue('e'), 3200), true);
  game.connection('h', false, 3300);
  assert.equal(game.input('d', { type: 'pause', value: true }, 3300), false);
  assert.deepEqual(game.snapshot().players.slice(0, 2).map(p => p.reviveTargetId), ['e', 'g']);
  game.connection('h', true, 3500);
  game.connection('e', false, 3600);
  assert.deepEqual(game.snapshot().players.slice(0, 2).map(p => p.reviveTargetId), [null, 'g']);
  game.tick(6500);
  assert.deepEqual(game.players.slice(3).map(p => p.hp), [0, 40, 0]);
  for (const id of ['b', 'c', 'd']) game.remove(id, 6600);
  assert.equal(game.phase, 'active');
  game.remove('g', 6700);
  assert.equal(game.phase, 'finished');
  assert.ok(game.players.every(p => p.hp === 0));
});

test('eight-player notifications fit PostgreSQL with maximum enemy counts, real ID lengths and long names', () => {
  for (const mode of ['zombies', 'coop']) {
    const game = active(mode);
    for (const p of game.players) {
      p.name = '🚀'.repeat(20);
      p.id = p.id.repeat(20);
      p.points = 12345678;
      p.earned = 23456789;
      p.grenadeUntil = 8381;
    }
    game.wave = 999;
    game.round = 999;
    spawnWave(game);
    assert.equal(game.drones.length, mode === 'zombies' ? 14 : 12);
    game.tick(4381);
    for (const p of game.players.slice(4)) p.hp = 0;
    for (const p of game.players.slice(0, 4)) game.input(p.id, rescue(), 4381);
    const id = game.drones.at(-1).id;
    const by = game.players[0].id;
    game.lastAttack = { id, targetId: by, sequence: 99999, hit: true };
    const shot = {
      type: 'shot', grenade: true, by, hit: true, x: -Math.PI, y: .7123414147519314,
      affected: game.drones.map(d => d.id)
    };
    const bytes = Buffer.byteLength(JSON.stringify({ room: game.snapshot(), shot, moving: false }));
    assert.ok(bytes < 7600, 'notification size was ' + bytes);
  }
});
