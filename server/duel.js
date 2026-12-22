import { randomInt } from 'node:crypto';
import {
  START_HP, MOVE_TIMEOUT_MS, MAGAZINE_SIZE, RELOAD_DURATION_MS,
  beginReload, finishReload, updateMovement, resolveShot, validWeapon, weaponFor
} from './combat.js';
import {
  isTeamMode, isWaveMode, resetRewards, resetWaves, tickWaves, fireAtWave, throwGrenade, waveSnapshot
} from './waves.js';
import { cancelQueuedRevive, clearRevive, retarget, setRevive, teammateAway, teammateLeft } from './coop.js';

function badgePair() {
  // Original ArUco 5x5 dictionary, without the two extreme codes.
  const first = randomInt(1, 1023);
  const second = randomInt(1, 1022);
  return [first, second >= first ? second + 1 : second];
}

function resetRound(player, consent = false) {
  if (!validWeapon(player.weapon)) player.weapon = 'pistol';
  Object.assign(player, {
    hp: START_HP, x: 0, y: 0, cover: false, paused: false, ready: false, consent,
    aimX: 0, aimY: 0, dir: 0, movedAt: 0, moveUntil: 0, lastShot: -Infinity,
    ammo: weaponFor(player).capacity, reloadUntil: 0
  });
}

export class Duel {
  players = [];
  phase = 'lobby';
  round = 1;
  countdown = 0;
  winner = null;
  time = 0;

  static supportsMode(mode = 'arena') {
    return mode === 'arena' || mode === 'tag' || mode === 'duo' || isWaveMode(mode);
  }

  static validTeamSize(value) {
    return Number.isInteger(value) && value >= 2 && value <= 8;
  }

  static restore(data, now = Date.now()) {
    const game = Object.assign(new Duel(data.code, data.players[0]), data);
    if (isTeamMode(game.mode) && typeof game.squad !== 'boolean') {
      // Old rows have no launch roster. Infer a squad only from an already
      // started game with at least three actual seats, never its capacity.
      game.squad = game.phase !== 'lobby' && game.players.length >= 3;
      if (game.squad && game.phase !== 'finished') {
        for (const p of game.players) {
          p.paused = false;
          if (!p.connected) teammateAway(game, p.id);
        }
        if (game.phase === 'paused') {
          game.frozen = { at: now, phase: game.waveAt == null ? 'countdown' : 'active' };
        }
        game.#syncSquad(now);
      }
    }
    return game;
  }

  get seats() {
    // Persisted games without maxPlayers were created as two-person teams.
    if (isTeamMode(this.mode) && Duel.validTeamSize(this.maxPlayers)) return this.maxPlayers;
    return this.mode === 'solo' ? 1 : 2;
  }
  get hostId() { return this.players[0]?.id ?? null; }
  get tracked() { return this.mode === 'tag' || this.mode === 'duo'; }

  constructor(code, host, mode = 'arena', maxPlayers = 8) {
    this.code = code;
    this.mode = Duel.supportsMode(mode) ? mode : 'arena';
    if (isTeamMode(this.mode)) {
      if (!Duel.validTeamSize(maxPlayers)) throw new RangeError('Team size must be an integer from 2 to 8.');
      this.maxPlayers = maxPlayers;
    }
    if (this.mode === 'tag') this.badges = badgePair();
    if (isWaveMode(this.mode)) resetWaves(this);
    this.add(host);
  }

  add({ id, name }) {
    if (isTeamMode(this.mode) && this.phase !== 'lobby') return false;
    if (this.players.length >= this.seats || this.players.some(p => p.id === id)) return false;
    const player = { id, name, connected: true, score: 0 };
    resetRound(player);
    if (isWaveMode(this.mode)) resetRewards(player);
    this.players.push(player);
    return true;
  }

  remove(id, now = this.time) {
    const index = this.players.findIndex(p => p.id === id);
    if (index < 0) return;
    // Keep the remaining pilot's printed badge if seat two becomes seat one.
    if (this.mode === 'tag' && this.players.length === 2 && this.players[0].id === id) {
      this.badges.reverse();
    }
    this.players.splice(index, 1);
    if (isTeamMode(this.mode) && this.players.length >= (this.squad ? 1 : 2)) {
      this.#updateTimers(now);
      teammateLeft(this, id, index);
      this.#transition(now);
      return;
    }
    this.#resetLobby();
  }

  #resetLobby() {
    // A replacement opponent starts a fresh series, even if the host left.
    this.phase = 'lobby';
    this.round = 1;
    this.winner = null;
    this.countdown = 0;
    if (isTeamMode(this.mode)) resetWaves(this);
    for (const player of this.players) {
      player.score = 0;
      resetRound(player);
    }
  }

  connection(id, connected, now) {
    const player = this.players.find(p => p.id === id);
    if (!player) return;
    this.#updateTimers(now);
    player.connected = connected;
    if (this.squad) {
      // A replacement socket can arrive before its predecessor closes.
      // Never keep a held input from the former browser.
      player.cover = player.paused = false;
      clearRevive(player);
      if (!connected) {
        player.ready = false;
        teammateAway(this, id);
      }
    }
    if (this.tracked && !connected && (this.phase === 'lobby' || this.phase === 'finished')) {
      player.ready = player.consent = false;
    }
    this.#transition(now);
  }

  #syncSquad(now) {
    const online = this.players.filter(p => p.connected);
    // A downed browser can reconnect first after a complete outage. Keep
    // the frozen run until a standing player returns or their seat expires.
    const waiting = this.phase === 'paused' && !online.some(p => p.hp) && this.players.some(p => p.hp);
    if (!online.length || waiting) {
      if (!this.frozen) this.frozen = { at: now, phase: this.phase };
      this.phase = 'paused';
      return;
    }
    if (this.frozen) {
      const { at, phase } = this.frozen;
      const gap = Math.max(0, now - at);
      delete this.frozen;
      this.phase = phase;
      this.time = now;
      if (phase === 'countdown') {
        this.startsAt += gap;
        this.countdown = Math.max(1, Math.ceil((this.startsAt - now) / 1000));
      } else {
        this.waveAt = now;
        if (this.waveReadyAt > at) this.waveReadyAt += gap;
      }
      for (const p of this.players) {
        if (p.reloadUntil > at) p.reloadUntil += gap;
        if (p.grenadeUntil > at) p.grenadeUntil += gap;
      }
    }
    retarget(this);
  }

  #transition(now, hostStart = false) {
    if (this.squad && this.phase === 'finished') {
      // Hold offline seats through the run. Release them only when all
      // remaining pilots commit to a rematch or the lone pilot returns.
      const remaining = this.players.filter(p => p.connected);
      if (!remaining.length || !remaining.every(p => p.ready)) return;
      this.players = remaining;
      if (remaining.length === 1) return this.#resetLobby();
    } else if (this.squad && this.phase !== 'lobby') {
      return this.#syncSquad(now);
    }
    const minimum = isTeamMode(this.mode) ? 2 : this.seats;
    const online = this.players.length >= minimum && this.players.every(p => p.connected);
    if (this.phase === 'lobby' || this.phase === 'finished') {
      if (this.phase === 'lobby' && this.players.length < this.seats && !hostStart) return;
      if (!online || !this.players.every(p => p.ready && (!this.tracked || p.consent === true))) return;
      if (this.phase === 'finished') this.round++;
      for (const player of this.players) resetRound(player, player.consent);
      if (isWaveMode(this.mode)) resetWaves(this, true);
      this.winner = null;
    } else if (!online || this.players.some(p => p.paused)) {
      this.phase = 'paused';
      this.countdown = 0;
      for (const player of this.players) {
        player.dir = 0;
        player.cover = false;
        if (isTeamMode(this.mode)) clearRevive(player);
      }
      return;
    } else if (this.phase !== 'paused') {
      return;
    }

    // Resuming gives everyone three seconds to reorient.
    this.phase = 'countdown';
    this.countdown = 3;
    this.startsAt = now + 3000;
  }

  // Deadlines use server time and survive a reconnect, even during a pause.
  #updateTimers(now) {
    if (this.frozen) return false;
    const previous = this.time;
    this.time = now;
    let changed = false;
    for (const player of this.players) {
      if (finishReload(player, now)) changed = true;
      // Keep this deadline after expiry to reject early queued actions.
      if (previous < player.grenadeUntil && player.grenadeUntil <= now) changed = true;
    }
    return changed;
  }

  // tick and input return true when a fresh public snapshot is needed.
  tick(now) {
    let changed = this.#updateTimers(now);
    if (this.phase === 'countdown') {
      const remaining = Math.max(0, Math.ceil((this.startsAt - now) / 1000));
      if (remaining === this.countdown) return changed;
      this.countdown = remaining;
      if (!remaining) {
        this.phase = 'active';
        if (isWaveMode(this.mode)) this.waveAt = now;
      }
      return true;
    }
    if (this.phase !== 'active' || this.tracked) return changed;
    if (isWaveMode(this.mode)) return tickWaves(this, now) || changed;
    for (const player of this.players) {
      if (updateMovement(player, now)) changed = true;
    }
    return changed;
  }

  input(id, event, now, receivedAt = now) {
    let changed = this.#updateTimers(now);
    if (isTeamMode(this.mode) && this.phase === 'active') {
      changed = cancelQueuedRevive(this, id, event, receivedAt) || changed;
      if (this.players.some(p => p.reviveUntil && p.reviveUntil <= now)) {
        changed = tickWaves(this, now) || changed;
      }
    }
    return this.#applyInput(id, event, now, receivedAt) || changed;
  }

  #applyInput(id, event, now, receivedAt) {
    const me = this.players.find(p => p.id === id);
    if (!me?.connected) return false;
    const tracked = this.tracked;
    if (event.type === 'start' && isTeamMode(this.mode) && this.phase === 'lobby') {
      if (id !== this.hostId) {
        return { type: 'error', code: 'HOST_ONLY', message: 'Only the host can start the match.' };
      }
      this.#transition(now, true);
      return this.phase === 'countdown' || {
        type: 'error', code: 'TEAM_NOT_READY', message: 'At least two players must join and everyone must be ready.'
      };
    }
    if (this.phase === 'lobby' || this.phase === 'finished') {
      if (event.type !== 'ready' || me.ready) return false;
      // Both players must send {type:'ready', consent:true} for each camera
      // round, including rematches. Never carry consent to a new opponent.
      if (tracked && event.consent !== true) {
        return { type: 'error', code: 'CONSENT_REQUIRED', message: 'Confirm you agree to play laser tag first.' };
      }
      if (event.weapon !== undefined) {
        if (!validWeapon(event.weapon)) {
          return { type: 'error', code: 'BAD_WEAPON', message: 'Choose a blaster from the loadout.' };
        }
        if (event.weapon !== me.weapon) {
          me.weapon = event.weapon;
          me.ammo = weaponFor(me).capacity;
          me.reloadUntil = 0;
        }
      }
      me.consent = tracked;
      me.ready = true;
      this.#transition(now);
      return true;
    }

    if (event.type === 'pause' && !this.squad && typeof event.value === 'boolean' && event.value !== me.paused) {
      me.paused = event.value;
      this.#transition(now);
      return true;
    }
    if (this.phase === 'paused') return false;
    if (!tracked && event.type === 'aim' && Number.isFinite(event.x) && Number.isFinite(event.y)) {
      const yaw = isWaveMode(this.mode) ? Math.PI : 2;
      const pitch = isWaveMode(this.mode) ? 0.85 : 2;
      me.aimX = Math.max(-yaw, Math.min(yaw, event.x));
      me.aimY = Math.max(-pitch, Math.min(pitch, event.y));
    }
    if (this.phase !== 'active') return false;
    if (isTeamMode(this.mode)) {
      if (!me.hp || receivedAt < this.startsAt || receivedAt < me.canActFrom) return false;
      if (event.type === 'revive') return setRevive(this, me, event.value, now, event.targetId);
      if (me.reviveUntil) return false;
    }
    if (event.type === 'cover' && typeof event.value === 'boolean' && event.value !== me.cover) {
      me.cover = event.value;
      return true;
    }
    if (this.mode === 'arena' && event.type === 'move' && [-1, 0, 1].includes(event.dir)) {
      const changed = updateMovement(me, now);
      me.dir = event.dir;
      me.moveUntil = now + MOVE_TIMEOUT_MS;
      return changed;
    }
    if (receivedAt < this.startsAt) return false;
    if (event.type === 'reload') return beginReload(me, now);
    if (event.type === 'grenade' && isWaveMode(this.mode)) return throwGrenade(this, me, now, receivedAt);
    if (event.type !== 'fire') return false;
    if (isWaveMode(this.mode)) return fireAtWave(this, me, now, receivedAt);
    const target = this.players.find(p => p !== me);
    // Never select the mode or the opponent from a client's fire event.
    const shot = resolveShot(me, target, now, tracked ? {
      mode: this.mode,
      badge: this.badges?.[this.players.indexOf(target)],
      observation: event.observation,
      queuedMs: Math.max(0, now - receivedAt)
    } : null, receivedAt);
    if (!shot) return false;
    if (target.hp === 0) {
      this.winner = me.id;
      me.score++;
      this.phase = 'finished';
      for (const player of this.players) player.consent = false;
    }
    return shot;
  }

  snapshot() {
    const { code, mode, phase, round, countdown, winner } = this;
    const players = this.players.map(player => {
      const { capacity } = weaponFor(player);
      const { id, name, connected, ready, hp, score, x, y, cover, paused,
        weapon = 'pistol', ammo = capacity, reloadUntil = 0 } = player;
      return {
        id, name, connected, ready, hp, score, x, y, cover, paused, weapon, ammo,
        ...(isWaveMode(mode) && {
          points: player.points ?? 0,
          earned: player.earned ?? 0,
          grenadeMs: Math.max(0, Math.ceil((player.grenadeUntil || 0) - this.time))
        }),
        ...(isTeamMode(mode) && {
          reviveMs: Math.max(0, Math.ceil((player.reviveUntil || 0) - this.time)),
          reviveTargetId: player.reviveTargetId ?? null
        }),
        reloadMs: ammo === capacity ? 0 : Math.max(0, Math.ceil(reloadUntil - this.time))
      };
    });
    // Legacy clients read these two fields for the default pistol.
    const snapshot = { code, mode, phase, round, countdown, winner, players,
      magazineSize: MAGAZINE_SIZE, reloadDuration: RELOAD_DURATION_MS };
    if (mode === 'tag') snapshot.badges = [...this.badges];
    if (isTeamMode(mode)) Object.assign(snapshot, { maxPlayers: this.seats, hostId: this.hostId, squad: this.squad });
    if (isWaveMode(mode)) Object.assign(snapshot, waveSnapshot(this));
    return snapshot;
  }
}
