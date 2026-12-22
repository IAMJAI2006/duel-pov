import { WAVE_TICK_MS, wrapYaw } from './combat.js';

export const REVIVE_HP = 40;
const REVIVE_MS = 2500;
const difficulty = game => Math.min(8, game.wave - 1);
const standing = player => player.connected && player.hp > 0;
const extraPilots = game => Math.max(0, game.players.filter(p => p.connected).length - 2);
const warningTime = game => 1400 - 50 * difficulty(game);
const approachTime = game => 4000 - 225 * difficulty(game);
export function attackInterval(game) {
  const base = game.mode === 'zombies' ? 2000 - 80 * difficulty(game) : 2500 - 120 * difficulty(game);
  return Math.max(warningTime(game) + 220, base - 110 * extraPilots(game));
}

export function clearRevive(player) {
  player.reviveUntil = 0;
  player.reviveTargetId = null;
}

export function setRevive(game, rescuer, value, now, targetId) {
  if (typeof value !== 'boolean' || value === !!rescuer.reviveUntil) return false;
  if (!value) {
    clearRevive(rescuer);
    return true;
  }
  if (!rescuer.hp || rescuer.cover) return false;
  // Claim one fallen teammate. A second rescuer can help a different pilot,
  // but cannot take over, accelerate or redirect an existing hold.
  const partner = game.players.find(p => !p.hp && p.connected &&
    (targetId === undefined || targetId === p.id) &&
    !game.players.some(holder => holder.reviveUntil && holder.reviveTargetId === p.id));
  if (!partner) return false;
  rescuer.reviveTargetId = partner.id;
  rescuer.reviveUntil = now + REVIVE_MS;
  return true;
}

// Use the server's socket arrival timestamp when a release or pause was
// queued behind a database lock. A short hold cannot complete in that queue.
export function cancelQueuedRevive(game, id, event, receivedAt) {
  const release = event.type === 'revive' && event.value === false;
  const pause = !game.squad && event.type === 'pause' && event.value === true;
  if (!release && !pause) return false;
  if (!game.players.some(p => p.id === id && p.connected)) return false;
  let changed = false;
  for (const rescuer of game.players) {
    if (rescuer.reviveUntil > receivedAt && (pause || rescuer.id === id)) {
      clearRevive(rescuer);
      changed = true;
    }
  }
  return changed;
}

export function finishRevive(game, now) {
  let changed = false;
  for (const rescuer of game.players) {
    if (!rescuer.reviveUntil || rescuer.reviveUntil > now) continue;
    // Old two-seat rooms did not store a target with a hold.
    const partner = game.players.find(p => p.id === rescuer.reviveTargetId ||
      (rescuer.reviveTargetId === undefined && game.players.length === 2 && p !== rescuer));
    if (standing(rescuer) && partner?.connected && !partner.hp) {
      partner.hp = REVIVE_HP;
      // Reject shots queued while either player was unable to fire.
      partner.canActFrom = rescuer.canActFrom = rescuer.reviveUntil;
    }
    clearRevive(rescuer);
    changed = true;
  }
  return changed;
}

export function spawnWave(game) {
  const zombies = game.mode === 'zombies';
  const targets = game.players.filter(standing);
  const extra = extraPilots(game);
  const limit = (zombies ? 11 : 9) + Math.floor(extra / 2);
  const count = Math.min(limit, game.wave + 2 + extra);
  const maxHp = 20 + Math.min(60, 10 * difficulty(game)) + 2 * extra * Math.min(4, difficulty(game));
  game.waveTime = 0;
  game.attackMs = zombies ? approachTime(game) + warningTime(game) : 4800 - 250 * difficulty(game);
  game.nextWaveMs = 0;
  game.drones = Array.from({ length: count }, (_, i) => {
    // Keep three in front. Fill the remaining arc at equal intervals so even
    // fully approached zombies have room to move without overlapping.
    const yaw = [0, .52, -.52][i] ?? wrapYaw(.52 + (2 * Math.PI - 1.04) * (i - 2) / (count - 2));
    const pitch = [0, -.10, .03][i] ?? (zombies ? .04 : .18) * Math.sin(2 * i + game.wave);
    return {
      id: [game.round, game.wave, i + 1].join('-'), yaw, pitch, originYaw: yaw, originPitch: pitch,
      hp: maxHp, maxHp, windup: null, targetId: targets[i % targets.length].id,
      approach: 0, approachMs: approachTime(game) + i * 1200
    };
  });
}

// A warning belongs to exactly one pilot. If that pilot leaves, schedule a
// fresh warning before attacking somebody else. Keep existing live targets.
export function retarget(game) {
  const live = game.players.filter(standing);
  const targets = live.length ? live : game.players.filter(p => p.connected);
  if (!targets.length) return;
  if (!live.length) {
    game.phase = 'finished';
    game.countdown = 0;
  }
  for (const [i, drone] of game.drones.entries()) {
    if (live.some(p => p.id === drone.targetId)) continue;
    if (drone.windup !== null) {
      drone.windup = null;
      game.attackMs = attackInterval(game);
    }
    drone.targetId = targets[i % targets.length].id;
  }
}

export function teammateAway(game, id) {
  for (const player of game.players) {
    if (player.reviveTargetId === id) clearRevive(player);
  }
}

export function teammateLeft(game, id, index) {
  teammateAway(game, id);
  // The cursor refers to the next seat in join order. Removing a seat
  // earlier in the circle must not skip the next surviving pilot.
  if (game.nextTarget > index) game.nextTarget--;
  game.nextTarget = (game.nextTarget || 0) % game.players.length;
  if (game.lastAttack?.targetId === id) {
    game.attackSequence = game.lastAttack.sequence;
    game.lastAttack = null;
  }
}

function strike(game, attacker) {
  const zombies = game.mode === 'zombies';
  const pilot = game.players.find(p => p.id === attacker.targetId);
  if (!pilot || !standing(pilot)) return retarget(game);
  const sequence = (game.lastAttack?.sequence ?? game.attackSequence ?? 0) + 1;
  game.lastAttack = { id: attacker.id, sequence, hit: !pilot.cover, targetId: pilot.id };
  game.nextTarget = (game.players.indexOf(pilot) + 1) % game.players.length;
  attacker.windup = null;
  game.attackMs = attackInterval(game);
  if (zombies) {
    attacker.approach = 0;
    attacker.approachMs = approachTime(game);
  }
  if (pilot.cover) return;
  const damage = (zombies ? 12 : 10) + difficulty(game) * 2 + extraPilots(game);
  pilot.hp = Math.max(0, pilot.hp - damage);
  if (pilot.hp) return;

  clearRevive(pilot);
  retarget(game);
}

function updateAttack(game, elapsed) {
  const { drones, lastAttack } = game;
  game.attackMs -= elapsed;
  const attacker = drones.find(d => d.windup !== null);
  if (attacker) {
    if (game.attackMs > 0) attacker.windup = Math.ceil(game.attackMs);
    else strike(game, attacker);
    return;
  }

  const warning = warningTime(game);
  if (game.attackMs > warning) return;
  // Only one enemy winds up at a time. Pick a standing target at warning
  // time, then keep it fixed so a revive never redirects a pending attack.
  const prior = drones.findIndex(d => d.id === lastAttack?.id);
  for (let i = 1; i <= drones.length; i++) {
    const next = drones[(prior + i) % drones.length];
    if (game.mode === 'zombies' && next.approach < 1) continue;
    const players = game.players;
    const start = game.nextTarget ?? (players.findIndex(p => p.id === lastAttack?.targetId) + 1);
    let target = players[start % players.length];
    for (let j = 1; j < players.length && !standing(target); j++) target = players[(start + j) % players.length];
    if (!standing(target)) return retarget(game);
    next.targetId = target.id;
    // After an event-loop stall always publish a visible warning before firing.
    game.attackMs = Math.max(warning - WAVE_TICK_MS, game.attackMs);
    next.windup = Math.ceil(game.attackMs);
    return;
  }
}

export function advance(game, elapsed) {
  game.waveTime += elapsed;
  const level = difficulty(game);
  const angle = game.waveTime / 1000 * (.8 + .10 * level);
  for (const drone of game.drones) {
    const phase = angle + 1.5 * drone.originYaw;
    if (game.mode === 'zombies') {
      drone.approach = Math.min(1, drone.approach + elapsed / drone.approachMs);
      drone.yaw = wrapYaw(drone.originYaw + .035 * Math.sin(phase));
      drone.pitch = drone.originPitch + .04 * drone.approach + .012 * Math.sin(phase * 3);
    } else {
      drone.yaw = wrapYaw(drone.originYaw + (.035 + .006 * level) * Math.sin(phase));
      drone.pitch = drone.originPitch + (.024 + .005 * level) * Math.sin(phase * .8);
    }
  }
  updateAttack(game, elapsed);
}
