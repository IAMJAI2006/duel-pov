import test from 'node:test';
import assert from 'node:assert/strict';
import { Duel } from '../server/duel.js';

const a = {id: 'a', name: 'Nova'}, b = {id: 'b', name: 'Jet'};
const ready = {type: 'ready', consent: true};
const square = [[.4, .4], [.6, .4], [.6, .6], [.4, .6]];
const sight = (badge, overrides = {}) => ({badge, age: 16, confidence: .92, quad: square, ...overrides});
const fire = observation => ({type: 'fire', observation, hit: true, hp: 0, damage: 100, by: 'b'});

function active() {
  const game = new Duel('ABCDEF', a, 'tag');
  game.add(b);
  game.input('a', ready, 0);
  game.input('b', ready, 0);
  game.tick(3000);
  return game;
}

test('badges exist before join and remain paired through reload and replacement', () => {
  const game = new Duel('ABCDEF', a, 'tag');
  const {mode, badges} = game.snapshot();
  assert.equal(mode, 'tag');
  assert.equal(badges.length, 2);
  assert.notEqual(badges[0], badges[1]);
  assert.ok(badges.every(id => Number.isInteger(id) && id >= 1 && id <= 1022));
  game.add(b);
  game.input('b', ready, 0);
  game.connection('b', false, 10);
  game.connection('b', true, 20);
  assert.equal(game.players[1].ready, false);
  assert.deepEqual(game.snapshot().badges, badges);
  game.remove('a');
  game.add({id: 'c', name: 'Iris'});
  assert.deepEqual(game.snapshot().badges, [badges[1], badges[0]]);
  assert.ok(game.players.every(p => !p.consent && !p.ready));
  assert.equal(new Duel('ABCDEF', a).snapshot().mode, 'arena');
});

test('tag requires explicit consent on each side, including every rematch', () => {
  const game = new Duel('ABCDEF', a, 'tag');
  game.add(b);
  game.input('a', ready, 0);
  for (const consent of [undefined, false, 1, 'true', {}]) {
    const result = game.input('b', {type: 'ready', consent}, 0);
    assert.equal(result.code, 'CONSENT_REQUIRED');
    assert.equal(game.players[1].ready, false);
    assert.equal(game.phase, 'lobby');
  }
  game.input('b', ready, 0);
  const shot = fire(sight(game.badges[1]));
  assert.equal(game.input('a', shot, 2000), false);
  game.tick(3000);
  assert.equal(game.input('a', {type: 'move', dir: 1}, 3000), false);
  game.input('a', {type: 'aim', x: 1, y: 1}, 3000);
  game.tick(3400);
  assert.equal(game.players[0].aimX, 0);
  for (let i = 0; i < 10; i++) {
    assert.deepEqual(game.input('a', shot, 3400 + i * 300), {type: 'shot', by: 'a', hit: true});
    assert.equal(game.players[1].hp, 90 - i * 10);
    assert.ok(game.players.every(p => p.x === 0 && p.y === 0));
  }
  assert.equal(game.phase, 'finished');
  assert.equal(game.winner, 'a');
  assert.equal(game.input('a', shot, 6500), false);
  assert.equal(game.input('b', shot, 6500), false);
  game.input('a', ready, 6700);
  assert.equal(game.input('b', {type: 'ready'}, 6700).code, 'CONSENT_REQUIRED');
  assert.equal(game.phase, 'finished');
  game.input('b', ready, 6700);
  assert.equal(game.phase, 'countdown');
  assert.equal(game.round, 2);
  assert.deepEqual(game.players.map(p => [p.hp, p.score]), [[100, 1], [100, 0]]);
  game.tick(9700);
  assert.equal(game.input('a', fire(), 9700).hit, false);
});

test('a tag shot needs a fresh, confident sighting of the rival and valid shield geometry', () => {
  const game = active();
  const [mine, rival] = game.badges;
  const invalid = [
    undefined, null, {}, sight(mine), sight(String(rival)), sight(0),
    ...[-1, 251, Infinity, null, '5'].map(age => sight(rival, {age})),
    ...[0, .549, 1.1, NaN, true, '1'].map(confidence => sight(rival, {confidence})),
    ...[
      null, [], square.slice(0, 3), [...square, [0, 0]], [...square].reverse(),
      [square[0], square[1], square[3], square[2]], // crossed
      [square[0], square[1], [.49, .49], square[3]], // concave
      [square[0], square[1], square[1], square[3]], // degenerate
      [[.49999, .49999], [.50001, .49999], [.50001, .50001], [.49999, .50001]],
      [[.35, .1], [.55, .35], [.35, .55], [.1, .35]], // reticle in box but outside diamond
      ...[null, [.3], [.3, .4, .5], [.4, -1], [1.2, .4], ['.4', .4], [NaN, .4]]
        .map(point => [point, ...square.slice(1)])
    ].map(quad => sight(rival, {quad}))
  ];
  let t = 3000;
  for (const observation of invalid) {
    const attempt = {...fire(observation), mode: 'arena', consent: true, target: 'b'};
    assert.equal(game.input('a', attempt, t).hit, false);
    t += Math.max(300, game.snapshot().players[0].reloadMs);
  }
  assert.deepEqual(game.players.map(p => p.hp), [100, 100]);
  game.input('a', {type: 'reload'}, t);
  t += game.snapshot().players[0].reloadMs + 300; // Queue the next input after the reload.
  // Queue time counts toward freshness. The boundary itself is inclusive.
  assert.equal(game.input('a', fire(sight(rival, {age: 240})), t, t - 11).hit, false);
  assert.equal(game.input('a', fire(sight(rival, {age: 250, confidence: .55})), t + 300).hit, true);
  assert.equal(game.input('a', fire(), t + 600).hit, false);
  assert.equal(game.input('b', fire(sight(mine)), t + 600).hit, true);
  assert.deepEqual(game.players.map(p => p.hp), [90, 90]);
  assert.doesNotMatch(JSON.stringify(game), /observation|quad|confidence/);
});

test('cover, cooldown, pause and reload cannot reuse a previous tag observation', () => {
  const game = active();
  const shot = fire(sight(game.badges[1]));
  game.input('b', {type: 'cover', value: true}, 3000);
  assert.equal(game.input('a', shot, 3000).hit, false);
  assert.equal(game.input('b', fire(sight(game.badges[0])), 3000), false);
  game.input('b', {type: 'cover', value: false}, 3200);
  assert.equal(game.input('a', shot, 3299), false);
  assert.equal(game.input('a', shot, 3300).hit, true);
  game.input('a', {type: 'pause', value: true}, 3500);
  assert.equal(game.input('a', shot, 3700), false);
  game.input('a', {type: 'pause', value: false}, 4000);
  game.connection('b', false, 4200);
  const row = JSON.parse(JSON.stringify(game));
  const restored = Object.assign(new Duel(row.code, row.players[0]), row);
  assert.equal(restored.phase, 'paused');
  assert.equal(restored.mode, 'tag');
  assert.deepEqual(restored.badges, game.badges);
  restored.connection('b', true, 5000);
  restored.tick(8000);
  assert.equal(restored.input('a', shot, 8000, 7999), false);
  assert.equal(restored.input('a', fire(), 8000).hit, false);
  assert.equal(restored.input('a', shot, 8300).hit, true);
  assert.equal(restored.players[1].hp, 80);
});
