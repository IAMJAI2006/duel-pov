import { randomInt } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';
import { GuestBook } from './auth.js';
import { Duel } from './duel.js';
import { isTeamMode } from './waves.js';

const RECONNECT_MS = 60_000;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function newCode(rooms = new Map()) {
  let code;
  do {
    code = Array.from({ length: 6 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
  } while (rooms.has(code));
  return code;
}

// Both transports must enforce the same player limits, including for clients
// that don't use the room controls in the web application.
export function creationError({ mode, maxPlayers }) {
  if (!Duel.supportsMode(mode)) return ['BAD_MODE', 'Choose a game mode.'];
  if (isTeamMode(mode) && maxPlayers !== undefined && !Duel.validTeamSize(maxPlayers)) {
    return ['BAD_CAPACITY', 'Choose a room size from 2 to 8 players.'];
  }
}

export function entryError(room) {
  if (!room) return ['NOT_FOUND', 'Room not found. Check the code and try again.'];
  if (room.mode === 'solo') return ['ROOM_FULL', 'This is a solo game.'];
  if (room.players.length >= room.seats) return ['ROOM_FULL', 'Room full. All '+room.seats+' seats are taken.'];
  if (isTeamMode(room.mode) && room.phase !== 'lobby') {
    return ['MATCH_STARTED', 'This team is already playing. Join a new room.'];
  }
}

function allowed(req, origins) {
  const origin = req.headers.origin;
  if (!origin) return true; // Non-browser clients still need a valid session.
  if (origins.length) return origins.includes(origin);
  try {
    const url = new URL(origin);
    return ['http:', 'https:'].includes(url.protocol) && url.host === req.headers.host;
  } catch {
    return false;
  }
}

export function send(socket, data) {
  if (socket?.readyState !== WebSocket.OPEN) return;
  if (socket.bufferedAmount > 256 * 1024) return socket.terminate();
  socket.send(JSON.stringify(data));
}

export function openSockets(server, origins) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 2048 });

  server.on('upgrade', (req, socket, head) => {
    if (!['/ws', '/api/ws'].includes(req.url.split('?')[0]) || !allowed(req, origins)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    sockets.handleUpgrade(req, socket, head, ws => sockets.emit('connection', ws));
  });

  return sockets;
}

export function attachMultiplayer(server, { secret, origins, now = () => performance.now() }) {
  const guests = new GuestBook(secret);
  const rooms = new Map();
  const sockets = openSockets(server, origins);

  function broadcast(room, event = { type: 'state', room: room.snapshot() }) {
    for (const player of room.players) send(guests.sessions.get(player.id)?.socket, event);
  }

  function currentRoom(guest) {
    // Rematch votes can retire offline seats before their reconnect timeout.
    // A returning guest must never be attached to a run they didn't join.
    const room = guest.room;
    if (room && (rooms.get(room.code) !== room || !room.players.some(p => p.id === guest.id))) {
      guest.room = null;
    }
    return guest.room;
  }

  function leave(guest) {
    const room = currentRoom(guest);
    if (!room) return;
    room.remove(guest.id, now());
    guest.room = null;
    if (room.players.length) broadcast(room);
    else rooms.delete(room.code);
  }

  sockets.on('connection', ws => {
    let guest;
    let requests = 0;
    let intervalStart = now();
    const error = (code, message) => send(ws, { type: 'error', code, message });
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      if (!guest || guest.socket !== ws) return;
      guest.socket = null;
      guest.offlineSince = now();
      const room = currentRoom(guest);
      if (room) {
        room.connection(guest.id, false, guest.offlineSince);
        broadcast(room);
      }
    });

    ws.on('message', (data, binary) => {
      const time = now();
      if (ws.readyState !== WebSocket.OPEN || (guest && guest.socket !== ws)) return;
      if (time - intervalStart >= 1000) {
        requests = 0;
        intervalStart = time;
      }
      if (++requests > 240) return ws.close(1008, 'Too many messages');
      let event;
      try {
        if (!binary) event = JSON.parse(data);
      } catch {
        return error('BAD_REQUEST', 'Expected JSON.');
      }
      if (typeof event?.type !== 'string') return error('BAD_REQUEST', 'Invalid event.');
      if (event.type === 'ping') return send(ws, { type: 'pong', time: event.time });

      if (event.type === 'login') {
        if (guest) return error('SIGNED_IN', 'Already signed in.');
        const account = guests.login(event);
        if (!account) return error('INVALID_SESSION', 'Session expired. Sign in again.');
        if (account.error) return error('INVALID_NAME', account.error);
        guest = account.guest;
        // Refresh can open the replacement socket before the old one closes.
        // Do not simulate an absence for an uninterrupted squad handover.
        const room = currentRoom(guest);
        if (guest.socket && room && !room.squad) room.connection(guest.id, false, time);
        guest.socket?.close(4001, 'Session resumed elsewhere');
        guest.socket = ws;
        guest.offlineSince = null;
        send(ws, {
          type: 'session', id: guest.id, token: account.token,
          name: guest.name, room: guest.room?.code ?? null
        });
        if (guest.room) {
          guest.room.connection(guest.id, true, time);
          broadcast(guest.room);
        }
        return;
      }

      if (!guest) return error('SIGN_IN', 'Sign in before joining a room.');
      currentRoom(guest);
      if (event.type === 'leave') {
        leave(guest);
        return send(ws, { type: 'left' });
      }
      if (event.type === 'create' || event.type === 'join') {
        if (guest.room) return error('IN_ROOM', 'Leave your current room first.');
        if (event.type === 'create') {
          const invalid = creationError(event);
          if (invalid) return error(...invalid);
          const code = newCode(rooms);
          guest.room = new Duel(code, guest, event.mode, event.maxPlayers);
          rooms.set(code, guest.room);
        } else {
          const code = typeof event.code === 'string' ? event.code.trim().toUpperCase() : '';
          const room = rooms.get(code);
          const invalid = entryError(room);
          if (invalid) return error(...invalid);
          if (!room.add(guest)) return error('ROOM_FULL', 'Unable to take a seat in this room.');
          guest.room = room;
        }
        return broadcast(guest.room);
      }

      if (!guest.room) return;
      const result = guest.room.input(guest.id, event, time);
      if (result?.type === 'error') return send(ws, result);
      if (result?.type === 'shot') broadcast(guest.room, result);
      if (result) broadcast(guest.room);
    });
  });

  const tick = setInterval(() => {
    const time = now();
    for (const [id, guest] of guests.sessions) {
      if (guest.offlineSince !== null && time - guest.offlineSince >= RECONNECT_MS) {
        leave(guest);
        guests.sessions.delete(id);
      }
    }
    for (const room of rooms.values()) {
      if (room.tick(time)) broadcast(room);
    }
  }, 50).unref();
  const heartbeat = setInterval(() => {
    for (const ws of sockets.clients) {
      if (!ws.alive) ws.terminate();
      else {
        ws.alive = false;
        ws.ping();
      }
    }
  }, 10_000).unref();
  server.on('close', () => {
    clearInterval(tick);
    clearInterval(heartbeat);
    sockets.close();
  });
}
