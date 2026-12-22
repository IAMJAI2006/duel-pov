import test from 'node:test';
import assert from 'node:assert/strict';
import { Duel } from '../server/duel.js';

const pilots = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
const fire = { type: 'fire' };

function start() {
  const game = new Duel('ABCDEF', pilots[0]);
  game.add(pilots[1]);
  game.input('a', { type: 'ready' }, 0);
  game.input('b', { type: 'ready' }, 0);
  game.tick(3000);
  return game;
}

test('both pilots must be ready and online before countdown and firing', () => {
  const game = new Duel('ABCDEF', pilots[0]);
  game.input('a', { type: 'ready' }, 0);
  assert.equal(game.phase, 'lobby');
  assert.equal(game.add(pilots[0]), false);
  game.add(pilots[1]);
  assert.equal(game.add({ id: 'c' }), false);
  game.connection('a', false, 100);
  game.input('b', { type: 'ready' }, 200);
  assert.equal(game.phase, 'lobby');
  game.connection('a', true, 300);
  assert.equal(game.phase, 'countdown');
  assert.equal(game.countdown, 3);
  game.tick(2299);
  assert.equal(game.countdown, 2);
  game.tick(3299);
  assert.equal(game.countdown, 1);
  assert.equal(game.input('a', fire, 3299), false);
  game.tick(3300);
  assert.equal(game.phase, 'active');
  assert.equal(game.input('a', fire, 3300).hit, true);
});

test('only server-side aim, collision, cover and cooldown determine damage', () => {
  const game = start();
  game.input('a', { type: 'aim', x: 0, y: 0.121 }, 3000);
  game.input('a', { type: 'aim', x: null, y: '0' }, 3000);
  game.input('a', { type: 'hit', target: 'b', hp: 0, winner: 'a' }, 3000);
  const fake = { type: 'fire', by: 'b', x: 0, y: 0, hit: true, damage: 1000, score: 12 };
  assert.deepEqual(game.input('a', fake, 3000), { type: 'shot', by: 'a', hit: false });
  assert.equal(game.input('a', fire, 3299), false);
  game.input('a', { type: 'aim', x: 0, y: -0.12 }, 3300);
  game.input('b', { type: 'cover', value: true }, 3300);
  assert.equal(game.input('a', fake, 3300).hit, false);
  assert.equal(game.input('b', fire, 3300), false);
  assert.deepEqual(game.players.map(p => p.hp), [100, 100]);
  game.input('b', { type: 'cover', value: false }, 3600);
  assert.deepEqual(game.input('a', fake, 3600), { type: 'shot', by: 'a', hit: true });
  game.input('b', { type: 'health', hp: 100 }, 3600);
  assert.deepEqual(game.players.map(p => p.hp), [100, 90]);
  assert.equal(game.players[0].score, 0);
  assert.equal(game.winner, null);
});

test('server integrates movement limits, mirrored aim and stale input timeout', () => {
  const game = start();
  const [a, b] = game.players;
  game.input('a', { type: 'move', dir: -90, x: -4 }, 3000);
  game.input('b', { type: 'move', dir: 1 }, 3000);
  game.tick(3500);
  assert.equal(a.x, 0);
  assert.equal(b.x, 0.21);
  assert.equal(game.input('a', fire, 3500).hit, false);
  game.tick(5500);
  assert.ok(Math.abs(b.x - 0.336) < 1e-6);
  assert.equal(b.dir, 0);
  game.input('b', { type: 'move', dir: 1 }, 5500);
  game.input('a', { type: 'move', dir: -1 }, 5500);
  game.tick(5800);
  assert.equal(b.x, 0.34);
  game.input('a', { type: 'aim', x: -(a.x + b.x), y: 0 }, 5800);
  assert.equal(game.input('a', fire, 5800).hit, true);
});

test('manual pauses and dropped connections must all clear before a fresh countdown', () => {
  const game = start();
  game.input('a', fire, 3000);
  game.input('b', { type: 'move', dir: 1 }, 3001);
  game.input('a', { type: 'pause', value: true }, 3010);
  game.input('b', { type: 'pause', value: true }, 3010);
  game.connection('b', false, 3020);
  assert.equal(game.input('a', fire, 4000), false);
  game.input('a', { type: 'pause', value: false }, 5000);
  game.connection('b', true, 5500);
  assert.equal(game.phase, 'paused');
  game.input('b', { type: 'pause', value: false }, 6000);
  assert.equal(game.phase, 'countdown');
  game.tick(9000);
  game.tick(9050);
  assert.equal(game.phase, 'active');
  assert.equal(game.players[1].x, 0);
  assert.equal(game.players[1].hp, 90);
  assert.equal(game.round, 1);
});

test('a drone changes height after a burst and the shooter must track it', () => {
  const game = start();
  for (let i = 0; i < 3; i++) game.input('a', fire, 3000 + i * 300);
  const drone = game.snapshot().players[1];
  assert.equal(drone.hp, 70);
  assert.equal(game.input('a', fire, 3900).hit, false);
  game.input('a', { type:'aim', x:0, y:drone.y }, 4200);
  assert.equal(game.input('a', fire, 4200).hit, true);
});

test('elimination locks results, rematch carries score, replacement resets series', () => {
  const game = start();
  for (let i = 0; i < 10; i++) {
    game.input('a', { type:'aim', x:0, y:game.players[1].y }, 3000 + i * 300);
    game.input('a', fire, 3000 + i * 300);
  }
  assert.equal(game.phase, 'finished');
  assert.equal(game.winner, 'a');
  assert.equal(game.players[1].hp, 0);
  assert.equal(game.snapshot().players[0].ammo, 2);
  assert.equal(game.input('b', fire, 6000), false);
  assert.equal(game.input('a', fire, 6000), false);
  game.input('a', { type: 'ready' }, 6500);
  assert.equal(game.phase, 'finished');
  game.input('b', { type: 'ready' }, 6700);
  assert.equal(game.round, 2);
  assert.equal(game.phase, 'countdown');
  assert.equal(game.winner, null);
  assert.deepEqual(game.players.map(p => p.hp), [100, 100]);
  assert.deepEqual(game.players.map(p => p.score), [1, 0]);
  assert.deepEqual(game.snapshot().players.map(p => [p.ammo, p.reloadMs]), [[12, 0], [12, 0]]);
  game.remove('b');
  game.add({ id: 'c', name: 'C' });
  assert.equal(game.phase, 'lobby');
  assert.equal(game.round, 1);
  assert.deepEqual(game.players.map(p => p.score), [0, 0]);
});
