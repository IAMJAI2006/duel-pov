import { WEAPONS } from '../public/js/weapons.js';

// Both phones use the shorter edge of the viewport as one virtual arena unit.
// Each pilot faces the other, so the other pilot's positive x points to our left.
export const HIT_RADIUS = 0.12;
export const SHOT_INTERVAL_MS = WEAPONS.pistol.interval;
export const MAGAZINE_SIZE = WEAPONS.pistol.capacity;
export const RELOAD_DURATION_MS = WEAPONS.pistol.reload;
export const START_HP = 100;
export const DAMAGE = WEAPONS.pistol.dmg;
export const MOVE_TIMEOUT_MS = 800;
export const WAVE_TICK_MS = 160;
export const wrapYaw = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const SPEED = 0.42;
const LIMIT = 0.34;

export function validWeapon(id) {
  return typeof id === 'string' && Object.hasOwn(WEAPONS, id);
}

export function weaponFor(player) {
  return validWeapon(player.weapon) ? WEAPONS[player.weapon] : WEAPONS.pistol;
}

export function beginReload(player, now) {
  const weapon = weaponFor(player);
  if (!player.hp || player.ammo >= weapon.capacity || player.reloadUntil > now) return false;
  player.reloadUntil = now + weapon.reload;
  return true;
}

export function finishReload(player, now) {
  // Rooms created before magazines were introduced start with a full one.
  const { capacity } = weaponFor(player);
  player.ammo ??= capacity;
  if (!player.reloadUntil || now < player.reloadUntil || player.ammo === capacity) return false;
  player.ammo = capacity;
  // Keep the deadline until the next shot. A WebSocket message that arrived
  // early cannot fire just because it waited for the database row lock.
  return true;
}

export function updateMovement(player, now) {
  const dt = Math.min(now, player.moveUntil) - player.movedAt;
  const previous = player.x;
  if (dt > 0 && player.dir !== 0) {
    const x = previous + player.dir * SPEED * dt / 1000;
    player.x = Math.max(-LIMIT, Math.min(LIMIT, x));
  }
  player.movedAt = now;
  if (now >= player.moveUntil) player.dir = 0;
  return previous !== player.x;
}

const cross = ([ax, ay], [bx, by], [cx, cy]) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
const RETICLE = [0.5, 0.5];

// A tag shot carries one camera observation, never a reusable visibility flag.
// This validates the report, not the camera itself. No images or detections
// enter a public snapshot or get retained for the next shot.
function onShield({ mode, observation, badge, queuedMs }) {
  if (!observation || typeof observation !== 'object' || Array.isArray(observation)) return false;
  if (mode === 'duo') {
    // The badge-free mode requires one continuously tracked person. Client
    // stability and confidence reports cannot verify a physical identity.
    if (Object.hasOwn(observation, 'badge') || observation.people !== 1 ||
        !Number.isFinite(observation.stableMs) || observation.stableMs < 250) return false;
  } else if (mode !== 'tag' || !Number.isInteger(badge) || badge < 1 || badge > 1022 || observation.badge !== badge) {
    return false;
  }
  const { age, confidence, quad } = observation;
  const threshold = mode === 'duo' ? 0.70 : 0.55;
  if (!Number.isFinite(age) || age < 0 || age + queuedMs > 250 ||
      !Number.isFinite(confidence) || confidence < threshold || confidence > 1 ||
      !Array.isArray(quad) || quad.length !== 4) return false;
  for (const vertex of quad) {
    if (!Array.isArray(vertex) || vertex.length !== 2) return false;
    for (const coordinate of vertex) {
      if (!Number.isFinite(coordinate) || coordinate < 0 || coordinate > 1) return false;
    }
  }
  // In normalized screen space y points down. Strict positive turns exclude
  // reversed, crossed, concave and near-degenerate shields. The reticle must
  // lie inside the clockwise half-plane of every edge, not just a bounding box.
  for (let i = 0; i < 4; i++) {
    const a = quad[i], b = quad[(i + 1) % 4], c = quad[(i + 2) % 4];
    if (cross(a, b, c) < 1e-5 || cross(a, b, RETICLE) < 0) return false;
  }
  return true;
}

export function consumeRound(shooter, now, receivedAt = now) {
  const weapon = weaponFor(shooter);
  if (!shooter.connected || !shooter.hp ||
      !shooter.ammo || shooter.reloadUntil > receivedAt || shooter.reloadUntil > now ||
      shooter.cover || now - shooter.lastShot < weapon.interval) return null;

  shooter.lastShot = now;
  shooter.reloadUntil = 0;
  shooter.ammo--;
  if (shooter.ammo === 0) beginReload(shooter, now);
  return weapon;
}

export function resolveShot(shooter, target, now, tracking = null, receivedAt = now) {
  if (!target.connected || !target.hp ||
      (tracking && (shooter.consent !== true || target.consent !== true))) return null;
  const weapon = consumeRound(shooter, now, receivedAt);
  if (!weapon) return null;
  const dx = shooter.aimX + shooter.x + target.x;
  const dy = shooter.aimY - target.y;
  const hit = !target.cover && (tracking ? onShield(tracking) : Math.hypot(dx, dy) <= HIT_RADIUS);
  const previous = target.hp;
  if (hit) target.hp = Math.max(0, previous - weapon.dmg);
  if (hit && !tracking) {
    // Three staggered height changes keep even a stationary duel from
    // becoming a race to press Fire first. Both clients see the same dodge.
    if (previous > 70 && target.hp <= 70) target.y = -0.17;
    if (previous > 40 && target.hp <= 40) target.y = 0.14;
    if (previous > 10 && target.hp <= 10) target.y = -0.04;
  }
  return { type: 'shot', by: shooter.id, hit };
}
