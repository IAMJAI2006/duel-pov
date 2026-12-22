import { consumeRound, START_HP, WAVE_TICK_MS, wrapYaw } from './combat.js';
import {
  KILL_POINTS, ASSIST_POINTS, GRENADE_COST, GRENADE_RADIUS, GRENADE_DAMAGE, GRENADE_COOLDOWN_MS
} from '../public/js/rewards.js';
import * as solo from './solo.js';
import * as coop from './coop.js';

const WAVE_BREAK_MS = 2500;
export const isTeamMode = mode => mode === 'coop' || mode === 'zombies';
export const isWaveMode = mode => mode === 'solo' || isTeamMode(mode);
const rules = game => game.mode === 'solo' ? solo : coop;

export function resetRewards(player) {
  Object.assign(player, { score: 0, points: 0, earned: 0, grenadeUntil: 0 });
}

export function resetWaves(game, start = false) {
  Object.assign(game, { wave: 1, kills: 0, lastAttack: null, drones: [], nextWaveMs: 0, waveReadyAt: 0 });
  for (const player of game.players) resetRewards(player);
  if (isTeamMode(game.mode)) {
    // This is a property of the launch roster for the entire run.
    game.squad = start && game.players.length >= 3;
    delete game.frozen;
    game.nextTarget = 0;
    game.attackSequence = 0;
    for (const player of game.players) {
      coop.clearRevive(player);
      player.canActFrom = 0;
    }
  }
  if (start) rules(game).spawnWave(game);
}

export function tickWaves(game, now) {
  // Older persisted solo rooms used soloAt for the same clock.
  const elapsed = now - (game.waveAt ?? game.soloAt);
  const team = isTeamMode(game.mode);
  const strikeDue = team && game.drones.some(d => d.windup !== null) && game.attackMs <= elapsed;
  const waveDue = game.nextWaveMs && elapsed >= game.nextWaveMs;
  if (elapsed < WAVE_TICK_MS && !strikeDue && !waveDue) return team && coop.finishRevive(game, now);
  game.waveAt = now;
  if (game.nextWaveMs) {
    game.nextWaveMs = Math.max(0, game.nextWaveMs - elapsed);
    if (!game.nextWaveMs) {
      game.wave++;
      rules(game).spawnWave(game);
    }
    return true;
  }
  // A delayed tick might span both a lethal strike and a revive. Resolve
  // deadlines in time order, so a killed rescuer cannot complete the hold.
  if (team && strikeDue) coop.finishRevive(game, now - elapsed + game.attackMs);
  rules(game).advance(game, elapsed);
  if (team) coop.finishRevive(game, now);
  return true;
}

function credit(player, points) {
  // A run saved before rewards shipped starts earning on its next kill.
  player.points = (player.points ?? 0) + points;
  player.earned = (player.earned ?? 0) + points;
}

function damageEnemies(game, pilot, targets, damage, now, grenade = false) {
  let killed = false;
  for (const target of targets) {
    target.hp = Math.max(0, target.hp - damage);
    if (target.hp) {
      // Keep distinct contributors in the stored game only. Multiple hits
      // from the same teammate still produce at most one assist.
      if (isTeamMode(game.mode)) {
        target.contributors ??= [];
        if (!target.contributors.includes(pilot.id)) target.contributors.push(pilot.id);
      }
      continue;
    }
    killed = true;
    game.kills++;
    pilot.score = game.mode === 'solo' ? game.kills : pilot.score + 1;
    if (target.windup !== null) game.attackMs = rules(game).attackInterval(game);
    if (grenade) continue;
    credit(pilot, KILL_POINTS);
    for (const player of game.players) {
      if (player !== pilot && target.contributors?.includes(player.id)) credit(player, ASSIST_POINTS);
    }
  }
  if (!killed) return;
  game.drones = game.drones.filter(d => d.hp);
  if (game.drones.length) return;
  // A pulse can finish a whole group. Heal or revive each pilot exactly once.
  for (const player of game.players) {
    if (!player.connected) continue;
    if (!player.hp) player.canActFrom = now;
    player.hp = player.hp ? Math.min(START_HP, player.hp + 20) : coop.REVIVE_HP;
    if (isTeamMode(game.mode)) coop.clearRevive(player);
  }
  game.nextWaveMs = WAVE_BREAK_MS;
  game.waveReadyAt = now + WAVE_BREAK_MS;
  game.waveAt = now;
}

// A target and crosshair on opposite sides of ±π can still coincide.
const distanceTo = (pilot, drone) =>
  Math.hypot(wrapYaw(pilot.aimX - drone.yaw), pilot.aimY - drone.pitch);

export function throwGrenade(game, pilot, now, receivedAt = now) {
  // Buying and throwing are one authoritative action. A miss also spends
  // the points. The pulse has its own cooldown, independent of the magazine.
  if (!game.drones.length || !pilot.hp || pilot.cover || pilot.reviveUntil ||
      (pilot.points ?? 0) < GRENADE_COST || receivedAt < game.waveReadyAt ||
      now < pilot.grenadeUntil || receivedAt < pilot.grenadeUntil) return false;
  pilot.points -= GRENADE_COST;
  pilot.grenadeUntil = now + GRENADE_COOLDOWN_MS;
  const targets = game.drones.filter(d => distanceTo(pilot, d) <= GRENADE_RADIUS);
  damageEnemies(game, pilot, targets, GRENADE_DAMAGE, now, true);
  return {
    type: 'shot', by: pilot.id, hit: targets.length > 0, grenade: true,
    x: pilot.aimX, y: pilot.aimY, affected: targets.map(d => d.id)
  };
}

export function fireAtWave(game, pilot, now, receivedAt) {
  if (!game.drones.length) return false;
  const weapon = consumeRound(pilot, now, receivedAt);
  if (!weapon) return false;
  let target;
  let distance = Infinity;
  for (const drone of game.drones) {
    const delta = distanceTo(pilot, drone);
    const radius = game.mode === 'zombies' ? .085 + .095 * drone.approach : .115;
    if (delta <= radius && delta <= distance) {
      target = drone;
      distance = delta;
    }
  }
  if (!target) return { type: 'shot', by: pilot.id, hit: false };
  damageEnemies(game, pilot, [target], weapon.dmg, now);
  return { type: 'shot', by: pilot.id, hit: true, droneId: target.id };
}

export function waveSnapshot(game) {
  const { wave, kills, lastAttack, nextWaveMs } = game;
  const drones = game.drones.map(({ id, yaw, pitch, hp, maxHp, windup, targetId, approach }) => {
    const enemy = { id, yaw, pitch, hp, maxHp, windup };
    if (isTeamMode(game.mode)) Object.assign(enemy, { targetId, approach });
    return enemy;
  });
  return { wave, kills, drones, lastAttack, nextWaveMs: Math.ceil(nextWaveMs) };
}
