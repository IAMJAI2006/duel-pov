import test from 'node:test';
import assert from 'node:assert/strict';
import { Duel } from '../server/duel.js';

const host = { id: 'a', name: 'Nova' };
const guest = { id: 'b', name: 'Jet' };
const ready = { type: 'ready', consent: true };
const observation = {
  people: 1, stableMs: 250, confidence: .70, age: 20,
  quad: [[.4, .3], [.6, .3], [.6, .7], [.4, .7]]
};
const fire = { type: 'fire', observation };

function start() {
  const game = new Duel('ABCDEF', host, 'duo');
  game.add(guest);
  game.input('a', ready, 0);
  game.input('b', ready, 0);
  game.tick(3000);
  return game;
}

test('duo never allocates badges and needs consent before every round', () => {
  const game = new Duel('ABCDEF', host, 'duo');
  assert.equal(game.snapshot().mode, 'duo');
  assert.ok(!('badges' in game) && !('badges' in game.snapshot()));
  game.add(guest);
  game.input('a', ready, 0);
  for (const consent of [undefined, null, false, 'true', 1]) {
    assert.equal(game.input('b', {type: 'ready', consent}, 0).code, 'CONSENT_REQUIRED');
    assert.equal(game.phase, 'lobby');
  }
  game.connection('a', false, 0);
  game.connection('a', true, 1);
  game.input('b', ready, 2);
  assert.equal(game.phase, 'lobby');
  game.input('a', ready, 3);
  assert.equal(game.input('a', fire, 3002), false);
  game.tick(3003);
  game.input('b', {type: 'move', dir: 1}, 3003);
  game.input('a', {type: 'aim', x: 1, y: -1}, 3003);
  game.tick(3400);
  assert.equal(game.players[0].aimX, 0);
  for (let i = 0; i < 10; i++) {
    const shot = game.input('a', {...fire, damage: 100, by: 'b', score: 50}, 3400 + i * 300);
    assert.deepEqual(shot, {type: 'shot', by: 'a', hit: true});
    assert.ok(game.players.every(p => p.x === 0 && p.y === 0));
    assert.equal(game.players[1].hp, 90 - i * 10);
  }
  assert.equal(game.phase, 'finished');
  assert.equal(game.winner, 'a');
  assert.equal(game.input('b', fire, 6500), false);
  game.input('a', ready, 6500);
  assert.equal(game.input('b', {type: 'ready'}, 6500).code, 'CONSENT_REQUIRED');
  assert.equal(game.phase, 'finished');
  game.input('b', ready, 6500);
  assert.equal(game.round, 2);
  assert.equal(game.phase, 'countdown');
  assert.deepEqual(game.players.map(p => [p.score, p.hp]), [[1, 100], [0, 100]]);
  game.remove('a');
  assert.equal(game.players[0].consent, false);
  assert.equal(game.phase, 'lobby');
  assert.ok(!('badges' in game.snapshot()));
});

test('duo accepts only a fresh, stable, high-confidence single-person shield on target', () => {
  const game = start();
  const invalid = [
    ...[0, 2, 1.5, '1', true, null, undefined].map(people => ({people})),
    ...[undefined, '250', -1, 249.99, Infinity, NaN].map(stableMs => ({stableMs})),
    ...[undefined, '1', .6999, 1.01, Infinity, NaN].map(confidence => ({confidence})),
    ...[undefined, -1, 250.01, Infinity, '0'].map(age => ({age})),
    ...[1, null, undefined].map(badge => ({badge})),
    {quad: [...observation.quad].reverse()},
    {quad: [[.1, .1], [.2, .1], [.2, .2], [.1, .2]]},
    {quad: [[.1, .1], [.7, .1], [.4, .4], [.1, .9]]},
    {quad: [[0, .2], [1.1, .2], [.8, .7], [.3, .9]]}
  ];
  let t = 3000;
  for (const fields of invalid) {
    const attempt = {type: 'fire', mode: 'arena', hit: true, observation: {...observation, ...fields}};
    assert.equal(game.input('a', attempt, t).hit, false);
    t += Math.max(300, game.snapshot().players[0].reloadMs);
  }
  game.input('a', {type: 'reload'}, t);
  t += game.snapshot().players[0].reloadMs + 300; // Queue the next input after the reload.
  assert.equal(game.input('a', fire, t, t - 231).hit, false);
  assert.equal(game.players[1].hp, 100);
  assert.equal(game.input('a', fire, t + 300, t + 70).hit, true);
  assert.equal(game.input('a', {type: 'fire', hit: true}, t + 600).hit, false);
  assert.equal(game.players[1].hp, 90);
  assert.doesNotMatch(JSON.stringify(game), /badge|people|stableMs|observation|quad|confidence/);
});

test('duo respects manual cover, cooldown, disconnection and persisted room state', () => {
  const game = start();
  game.input('b', {type: 'cover', value: true}, 3000);
  assert.equal(game.input('a', fire, 3000).hit, false);
  assert.equal(game.input('b', fire, 3000), false);
  game.input('b', {type: 'cover', value: false}, 3100);
  assert.equal(game.input('a', fire, 3299), false);
  assert.equal(game.input('a', fire, 3300).hit, true);
  game.connection('b', false, 3400);
  const row = JSON.parse(JSON.stringify(game));
  const restored = Object.assign(new Duel(row.code, row.players[0]), row);
  assert.equal(restored.mode, 'duo');
  assert.equal(restored.phase, 'paused');
  assert.equal(restored.input('a', fire, 4000), false);
  restored.connection('b', true, 5000);
  restored.tick(8000);
  assert.equal(restored.input('a', fire, 8000, 7999), false);
  assert.equal(restored.input('a', fire, 8000).hit, true);
  assert.equal(restored.players[1].hp, 80);
});
