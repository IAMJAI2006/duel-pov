import { WAVE_TICK_MS, wrapYaw } from './combat.js';

const difficulty = game => Math.min(8, game.wave - 1);
export const attackInterval = game => 3000 - 150 * difficulty(game);

// All clocks and positions live in the stored room. No per-drone timers or
// implicit state in a process that might disappear when a socket reconnects.
export function spawnWave(game) {
  const level = difficulty(game);
  const count = Math.min(7, game.wave + 1);
  const maxHp = 20 + Math.min(50, level * 10);
  game.waveTime = 0;
  game.attackMs = 5000 - level * 300;
  game.nextWaveMs = 0;
  game.drones = Array.from({ length: count }, (_, i) => {
    // The first pair teaches turning right before the whole circle opens up.
    // Keep the second target above the ammo button, even on short phones.
    const yaw = game.wave === 1 ? i * 0.55 : wrapYaw(2 * Math.PI * i / count + 0.075 * Math.sin(game.wave));
    const pitch = game.wave === 1 ? i * -0.15 : i ? 0.21 * Math.sin(2 * i + game.wave) : 0;
    return {
      id: [game.round, game.wave, i + 1].join('-'),
      originYaw: yaw, originPitch: pitch, yaw, pitch, hp: maxHp, maxHp, windup: null
    };
  });
}

function updateAttack(game, elapsed) {
  const { drones } = game;
  const warning = 1400 - 50 * difficulty(game);
  game.attackMs -= elapsed;
  let attacker = drones.find(drone => drone.windup !== null);
  if (!attacker) {
    if (game.attackMs > warning) return;
    // Rotate through the surviving drones one at a time. Always send a
    // warning snapshot first, even if a database stall delayed this tick.
    const prior = drones.findIndex(drone => drone.id === game.lastAttack?.id);
    attacker = drones[(prior + 1) % drones.length];
    game.attackMs = Math.max(warning - WAVE_TICK_MS, game.attackMs);
  }
  if (game.attackMs > 0) {
    attacker.windup = Math.ceil(game.attackMs);
    return;
  }

  attacker.windup = null;
  game.attackMs = attackInterval(game);
  const [pilot] = game.players;
  const sequence = (game.lastAttack?.sequence ?? 0) + 1;
  game.lastAttack = { id: attacker.id, sequence, hit: !pilot.cover };
  if (!pilot.cover) {
    const damage = Math.min(20, 8 + difficulty(game) * 2);
    pilot.hp = Math.max(0, pilot.hp - damage);
    if (pilot.hp === 0) game.phase = 'finished';
  }
}

export function advance(game, elapsed) {
  game.waveTime += elapsed;
  const level = difficulty(game);
  const angle = (game.waveTime / 1000) * (0.75 + level * 0.1);
  for (const drone of game.drones) {
    const phase = angle + 1.5 * drone.originYaw;
    drone.yaw = wrapYaw(drone.originYaw + Math.sin(phase) * (0.035 + level * 0.006));
    drone.pitch = drone.originPitch + Math.sin(phase * 0.8) * (0.023 + level * 0.004);
  }
  updateAttack(game, elapsed);
}
