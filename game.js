import { randomInt, randomBytes } from 'node:crypto';

export const MOVES = {
  punch: { min: 5, max: 15, duration: 400, range: 105 },
  kick: { min: 10, max: 25, duration: 520, range: 140 }
};
export const BLOCK_MS = 240;
export const BLOCK_RECOVERY_MS = 380;
export const SPECIAL_CHARGE = 40;
export const HERO_CHARGE = SPECIAL_CHARGE;
export const WAVE_CAST_MS = 180;
export const SLAM_CAST_MS = 300;
export const WAVE_DODGE_HEIGHT = 35;
export const WAVE_SPEED = 1200;
export const WAVE_LIFE = 700;
export const SPEED = 245;
const ROLES = ['hero', 'boss'];

// Heights are measured upward from each fighter's feet. Air attacks angle
// downward so a jumping player can reach a grounded opponent.
export function strikeHeight(attacker, move) {
  const low = attacker.crouch && attacker.y < 1;
  const air = attacker.y >= 1;
  const height = air ? { punch: 105, kick: 85 }[move]
    : low ? { punch: 80, kick: 38 }[move]
      : { punch: 175, kick: 95 }[move];
  return height === undefined ? null : attacker.y + height;
}

export function impactZone(strikeY, target, targetRole) {
  const scale = targetRole === 'boss' ? 1.15 : 1.05;
  const height = (strikeY - target.y - (target.crouch && target.y < 1 ? 22 : 0) * scale) / scale;
  return height >= 150 ? 'face' : height >= 120 ? 'chest' : height >= 60 ? 'stomach' : 'leg';
}

export function attackOverlaps(attacker, target, move, targetRole) {
  const strikeY = strikeHeight(attacker, move);
  if (strikeY === null) return false;
  const targetTop = target.y + (target.crouch && target.y < 1 ? 125 : 175) * (targetRole === 'boss' ? 1.1 : 1);
  const reach = { punch: 22, kick: 25 }[move];
  return strikeY + reach >= target.y + 15 && strikeY - reach <= targetTop;
}

function fighter(x) {
  return { x, y: 0, vy: 0, crouch: false, axis: 0, facing: 1, action: null,
    actionStart: 0, actionEnd: 0, hit: false, blockStart: 0, blockUntil: 0, blockRecoveryUntil: 0,
    charge: 0, castUntil: 0, ack: 0, frame: 0 };
}

export function createRoom(code, now = Date.now()) {
  return {
    code, phase: 'lobby', players: [], hp: { hero: 100, boss: 150 },
    fighters: { hero: fighter(255), boss: { ...fighter(545), facing: -1 } },
    winner: null, last: null, hits: [], waves: [], eventId: 0, created: now, updated: now, lastSeen: now
  };
}

export function joinRoom(room, now = Date.now(), preferredRole = null) {
  if (room.phase !== 'lobby' || room.players.length >= 2) throw new Error('Room is full or already started.');
  if (room.players.length && ROLES.includes(preferredRole) && room.players[0].role === preferredRole) {
    throw new Error(`${preferredRole === 'hero' ? 'Hero' : 'Boss'} is already taken. Choose the other fighter.`);
  }
  const role = room.players.length ? (room.players[0].role === 'hero' ? 'boss' : 'hero')
    : preferredRole === 'boss' ? 'boss' : 'hero';
  const player = { role, token: randomBytes(24).toString('hex') };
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
    if (f.charge < SPECIAL_CHARGE) return;
    if (role === 'boss' && (f.y > 0 || f.vy > 0)) return;
    f.charge = 0;
    const slam = role === 'boss';
    f.castUntil = now + (slam ? 950 : 850);
    room.waves.push({ id: ++room.eventId, owner: role,
      x: Math.max(85, Math.min(715, f.x + (slam ? f.facing * 45 : 0))),
      at: now + (slam ? SLAM_CAST_MS : WAVE_CAST_MS), resolved: false });
    event(room, slam ? 'ground slam' : 'destructive death', role, 0, now);
    f.action = slam ? 'slam' : 'destructive';
    f.actionStart = now;
    f.actionEnd = f.castUntil;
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
      if (f.y === 0 && !f.crouch && now >= f.castUntil) f.vy = 495;
    } else if (['punch', 'kick', 'block', 'special'].includes(item.move)) {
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
    if (Math.abs(f.x - other.x) <= move.range && attackOverlaps(f, other, f.action, target) &&
        (other.x - f.x) * f.facing >= 0 && now >= other.blockUntil) {
      hits.push({ role, target, strikeY: strikeHeight(f, f.action), amount: randomInt(move.min, move.max + 1) });
    }
  }
  for (const hit of hits) {
    let amount = hit.amount;
    const target = room.fighters[hit.target];
    const attacker = room.fighters[hit.role];
    const zone = impactZone(hit.strikeY, target, hit.target);
    const scale = hit.target === 'boss' ? 1.15 : 1.05;
    const contactHeight = Math.max(20 * scale, Math.min(hit.strikeY - target.y, 175 * scale));
    room.hits.push({
      id: ++room.eventId, at: now, target: hit.target,
      zone, direction: room.fighters[hit.role].facing,
      x: target.x + target.facing * (zone === 'face' ? 8 : zone === 'leg' ? 22 : 28),
      y: 309 - target.y - contactHeight
    });
    room.hits = room.hits.slice(-8);
    const dealt = Math.min(room.hp[hit.target], amount);
    room.hp[hit.target] -= dealt;
    attacker.charge = Math.min(SPECIAL_CHARGE, attacker.charge + dealt);
    event(room, 'hit', hit.target, amount, now);
  }
  // Both shockwaves pass through blocks. A jump clears the wave at contact.
  for (const wave of room.waves) {
    const age = now - wave.at;
    if (wave.resolved || age < 0 || age > WAVE_LIFE) continue;
    const targetRole = wave.owner === 'hero' ? 'boss' : 'hero';
    const target = room.fighters[targetRole];
    const distance = Math.abs(target.x - wave.x);
    if (distance > age * WAVE_SPEED / 1000) continue;
    wave.resolved = true;
    if (target.y >= WAVE_DODGE_HEIGHT) {
      event(room, 'dodged', targetRole, 0, now);
      continue;
    }
    const amount = Math.min(25, room.hp[targetRole]);
    room.hp[targetRole] -= amount;
    const direction = Math.sign(target.x - wave.x) || room.fighters[wave.owner].facing;
    room.hits.push({ id: ++room.eventId, at: now, target: targetRole, zone: 'body', direction,
      x: target.x + target.facing * 28, y: 309 - target.y - 125 * (targetRole === 'boss' ? 1.15 : 1.05) });
    target.x = Math.max(85, Math.min(715, target.x + direction * 30));
    event(room, 'hit', targetRole, amount, now);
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
    hp: { ...room.hp }, serverTime: now,
    fighters: structuredClone(room.fighters), last: room.last, winner: room.winner,
    hits: room.hits.filter(hit => now - hit.at < 600),
    waves: room.waves.map(({ id, owner, x, at }) => ({ id, owner, x, at }))
  };
}
