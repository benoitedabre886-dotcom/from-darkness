import { randomInt, randomBytes } from 'node:crypto';

export const MOVES = {
  punch: { min: 5, max: 15, duration: 400, range: 105 },
  kick: { min: 10, max: 25, duration: 520, range: 140 },
  heavy: { min: 20, max: 35, duration: 720, range: 120 }
};
export const BLOCK_MS = 240;
export const BLOCK_RECOVERY_MS = 380;
export const SPECIAL_MS = 45000;
export const HERO_CHARGE = 40;
export const WAVE_CAST_MS = 180;
export const WAVE_SPEED = 1200;
export const WAVE_LIFE = 700;
export const SPEED = 245;
const ROLES = ['hero', 'boss'];

function fighter(x) {
  return { x, y: 0, vy: 0, crouch: false, axis: 0, facing: 1, action: null,
    actionStart: 0, actionEnd: 0, hit: false, blockStart: 0, blockUntil: 0, blockRecoveryUntil: 0,
    cooldown: 0, charge: 0, castUntil: 0, ack: 0, frame: 0 };
}

export function createRoom(code, now = Date.now()) {
  return {
    code, phase: 'lobby', players: [], hp: { hero: 100, boss: 150 }, shield: 0,
    fighters: { hero: fighter(255), boss: { ...fighter(545), facing: -1 } },
    winner: null, last: null, hits: [], waves: [], eventId: 0, created: now, updated: now, lastSeen: now
  };
}

export function joinRoom(room, now = Date.now()) {
  if (room.phase !== 'lobby' || room.players.length >= 2) throw new Error('Room is full or already started.');
  const player = { role: room.players.length ? 'boss' : 'hero', token: randomBytes(24).toString('hex') };
  room.players.push(player);
  if (room.players.length === 2) room.phase = 'battle';
  room.updated = now;
  room.lastSeen = now;
  return player;
}

function event(room, type, role, amount = 0, now = Date.now()) {
  room.last = { id: ++room.eventId, type, role, amount, at: now };
}

function action(room, role, move, now) {
  const f = room.fighters[role];
  if (move === 'block') {
    if (now < f.castUntil) return;
    if (now < f.blockRecoveryUntil) return;
    f.action = null;
    f.blockStart = now;
    f.blockUntil = now + BLOCK_MS;
    f.blockRecoveryUntil = now + BLOCK_RECOVERY_MS;
    event(room, 'block', role, 0, now);
    return;
  }
  if (now < f.blockUntil || f.action) return;
  if (move === 'special') {
    if (role === 'hero') {
      if (f.charge < HERO_CHARGE) return;
      f.charge = 0;
      f.castUntil = now + 850;
      room.waves.push({ id: ++room.eventId, x: f.x, at: now + WAVE_CAST_MS, resolved: false });
      event(room, 'destructive death', role, 0, now);
    } else {
      if (now < f.cooldown) return;
      f.cooldown = now + SPECIAL_MS;
      room.shield = 25;
      event(room, 'shield', role, 25, now);
    }
    f.action = role === 'hero' ? 'destructive' : 'special';
    f.actionStart = now;
    f.actionEnd = now + (role === 'hero' ? 850 : 600);
    return;
  }
  if (!Object.hasOwn(MOVES, move)) return;
  f.action = move;
  f.actionStart = now;
  f.actionEnd = now + MOVES[move].duration;
  f.hit = false;
}

// Inputs are applied on arrival. Repeated event IDs are ignored after a retry.
export function applyInput(room, role, input = {}, now = Date.now()) {
  if (!ROLES.includes(role) || room.phase !== 'battle') return;
  const f = room.fighters[role];
  if (Number.isSafeInteger(input.frame)) {
    if (input.frame <= f.frame) return;
    f.frame = input.frame;
  }
  f.axis = Number.isFinite(input.axis) ? Math.max(-1, Math.min(1, input.axis)) : 0;
  f.crouch = input.crouch === true;
  f.inputAt = now;
  for (const item of Array.isArray(input.events) ? input.events.slice(0, 16) : []) {
    if (!Number.isSafeInteger(item?.id) || item.id <= f.ack) continue;
    f.ack = item.id;
    if (item.move === 'jump') {
      if (f.y === 0 && !f.crouch) f.vy = 495;
    } else if (['punch', 'kick', 'heavy', 'block', 'special'].includes(item.move)) {
      action(room, role, item.move, now);
    }
  }
}

export function advanceRoom(room, dtMs, now = Date.now()) {
  if (room.phase === 'resolution') {
    if (now - room.updated >= 2000) room.phase = 'finished';
    return;
  }
  if (room.phase !== 'battle') return;
  const dt = Math.max(0, Math.min(dtMs, 100)) / 1000;
  for (const role of ROLES) {
    const f = room.fighters[role];
    if (now - (f.inputAt || 0) > 300) { f.axis = 0; f.crouch = false; }
    if (f.action && now >= f.actionEnd) f.action = null;
    const speed = f.crouch && f.y === 0 ? SPEED * .45 : SPEED;
    if (now >= f.castUntil) f.x = Math.max(85, Math.min(715, f.x + f.axis * speed * dt));
    if (f.y > 0 || f.vy > 0) {
      f.vy -= 1050 * dt;
      f.y = Math.max(0, f.y + f.vy * dt);
      if (f.y === 0) f.vy = 0;
    }
  }
  const { hero, boss } = room.fighters;
  if (hero.x !== boss.x) {
    hero.facing = hero.x < boss.x ? 1 : -1;
    boss.facing = -hero.facing;
  }
  // Resolve hits together so simultaneous knockouts remain possible.
  const hits = [];
  for (const role of ROLES) {
    const f = room.fighters[role];
    const target = role === 'hero' ? 'boss' : 'hero';
    const other = room.fighters[target];
    const move = MOVES[f.action];
    if (!move || f.hit || now < f.actionStart + move.duration * .45) continue;
    f.hit = true;
    if (Math.abs(f.x - other.x) <= move.range && Math.abs(f.y - other.y) < 65 &&
        (other.x - f.x) * f.facing >= 0 && now >= other.blockUntil) {
      hits.push({ role, target, move: f.action, amount: randomInt(move.min, move.max + 1) });
    }
  }
  for (const hit of hits) {
    let amount = hit.amount;
    const target = room.fighters[hit.target];
    const zone = hit.move === 'punch' && Math.abs(room.fighters[hit.role].y - target.y) < 35 &&
      !target.crouch ? 'face' : 'body';
    room.hits.push({
      id: ++room.eventId, at: now, target: hit.target,
      zone, direction: room.fighters[hit.role].facing,
      x: target.x + target.facing * (zone === 'face' ? 8 : 28),
      y: 309 - target.y - (zone === 'face' ? 166 : target.crouch ? 72 : 125) * (hit.target === 'boss' ? 1.15 : 1.05)
    });
    room.hits = room.hits.slice(-8);
    if (hit.target === 'boss' && room.shield) {
      const absorbed = Math.min(room.shield, amount);
      room.shield -= absorbed;
      amount -= absorbed;
    }
    const dealt = Math.min(room.hp[hit.target], amount);
    room.hp[hit.target] -= dealt;
    if (hit.role === 'hero' && hit.move !== 'special') {
      hero.charge = Math.min(HERO_CHARGE, hero.charge + dealt);
    }
    event(room, 'hit', hit.target, amount, now);
  }
  // The expanding wave reaches the Boss at its position on the contact tick.
  for (const wave of room.waves) {
    const age = now - wave.at;
    if (wave.resolved || age < 0 || age > WAVE_LIFE) continue;
    const distance = Math.abs(boss.x - wave.x);
    if (distance > age * WAVE_SPEED / 1000) continue;
    wave.resolved = true;
    if (now < boss.blockUntil) {
      event(room, 'blocked', 'boss', 0, now);
      continue;
    }
    const amount = Math.min(25, room.hp.boss);
    room.hp.boss -= amount;
    const direction = Math.sign(boss.x - wave.x) || hero.facing;
    room.hits.push({ id: ++room.eventId, at: now, target: 'boss', zone: 'body', direction,
      x: boss.x + boss.facing * 28, y: 309 - boss.y - 125 * 1.15 });
    boss.x = Math.max(85, Math.min(715, boss.x + direction * 30));
    event(room, 'hit', 'boss', amount, now);
  }
  room.waves = room.waves.filter(wave => now - wave.at < WAVE_LIFE);
  room.hits = room.hits.slice(-8);
  if (room.hp.hero === 0 || room.hp.boss === 0) {
    room.winner = room.hp.hero === 0 && room.hp.boss === 0 ? 'draw' : room.hp.hero === 0 ? 'boss' : 'hero';
    room.phase = 'resolution';
    room.updated = now;
  }
}

export function publicState(room, token, now = Date.now()) {
  const player = room.players.find(p => p.token === token);
  if (!player) throw new Error('Invalid session.');
  return {
    code: room.code, role: player.role, phase: room.phase, players: room.players.length,
    hp: { ...room.hp }, shield: room.shield, serverTime: now,
    fighters: structuredClone(room.fighters), last: room.last, winner: room.winner,
    hits: room.hits.filter(hit => now - hit.at < 600),
    waves: room.waves.map(({ id, x, at }) => ({ id, x, at }))
  };
}
