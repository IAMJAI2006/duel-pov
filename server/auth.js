import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export class GuestBook {
  sessions = new Map();
  #secret;

  constructor(secret) {
    this.#secret = secret || randomBytes(32);
  }

  #sign(id) {
    return id + '.' + createHmac('sha256', this.#secret).update(id).digest('base64url');
  }

  // Only the private session message contains the token. Broadcasts use public IDs.
  login({ token, name }) {
    if (token != null && token !== '') {
      if (typeof token !== 'string') return null;
      const id = token.split('.')[0];
      const guest = this.sessions.get(id);
      if (!guest) return null;
      const actual = Buffer.from(token);
      const expected = Buffer.from(this.#sign(id));
      if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
      return { guest, token };
    }

    const id = randomBytes(15).toString('base64url');
    const clean = typeof name === 'string' ? name.normalize('NFC').trim().replace(/\s+/gu, ' ') : '';
    if ([...clean].length > 20 || /[<>\p{Cc}\p{Bidi_Control}]/u.test(clean)) {
      return { error: 'Use up to 20 characters without angle brackets or control characters.' };
    }
    const guest = {
      id, name: clean || 'Pilot ' + id.slice(0, 4).toUpperCase(),
      room: null, socket: null, offlineSince: null
    };
    this.sessions.set(id, guest);
    return { guest, token: this.#sign(id) };
  }
}
