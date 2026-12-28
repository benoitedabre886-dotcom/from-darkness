import { randomInt, randomBytes } from 'node:crypto';
import { skeletonFor, activeHitbox, worldHitbox, bodyHitboxes, intersectHitboxes,
  STRIKE_START, STRIKE_END, landingWeight } from './public/skeleton.js';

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

function combatSkeleton(fighter, now, role) {
  const duration = MOVES[fighter.action]?.duration || (fighter.actionEnd - fighter.actionStart);
  const progress = fighter.action && duration > 0 ? (now - fighter.actionStart) / duration : 0;
  return { progress, bones: skeletonFor(fighter, { progress, role, landing: landingWeight(fighter.landedAt, now) }) };
}

function fighter(x) {
  return { x, y: 0, vy: 0, crouch: false, axis: 0, facing: 1, action: null,
    actionStart: 0, actionEnd: 0, hit: false, blockStart: 0, blockUntil: 0, blockRecoveryUntil: 0,
    charge: 0, castUntil: 0, ack: 0, frame: 0, shadow: false };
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
  f.strikeProgress = STRIKE_START;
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
  if (typeof input.shadow === 'boolean') f.shadow = input.shadow;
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
      const airborne = f.y > 0;
      f.vy -= 1050 * dt;
      f.y = Math.max(0, f.y + f.vy * dt);
      if (f.y === 0) {
        f.vy = 0;
        if (airborne) f.landedAt = now;
      }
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
    if (!move || f.hit || (other.x - f.x) * f.facing < 0) continue;
    const progress = (now - f.actionStart) / move.duration;
    if (progress < STRIKE_START || f.strikeProgress >= STRIKE_END) continue;
    const targetBones = combatSkeleton(other, now, target).bones;
    const bodies = bodyHitboxes(targetBones, other, target);
    // Sweep small angular steps across the strike window so fast hands and
    // feet cannot pass through a target between server ticks.
    const from = f.strikeProgress ?? STRIKE_START, to = Math.min(progress, STRIKE_END);
    let contact = null;
    const steps = Math.max(1, Math.ceil((to - from) / .025));
    for (let i = 0; i <= steps && !contact; i++) {
      const t = from + (to - from) * i / steps;
      const box = activeHitbox(f.action, t, skeletonFor(f, { progress: t, role }));
      if (box) contact = intersectHitboxes(worldHitbox(box, f, role), bodies);
    }
    f.strikeProgress = to;
    if (!contact) continue;
    f.hit = true;
    if (now >= other.blockUntil) {
      hits.push({ role, target, contact, amount: randomInt(move.min, move.max + 1) });
    }
  }
  for (const hit of hits) {
    let amount = hit.amount;
    const target = room.fighters[hit.target];
    const attacker = room.fighters[hit.role];
    const zone = hit.contact.zone;
    room.hits.push({
      id: ++room.eventId, at: now, target: hit.target,
      zone, direction: room.fighters[hit.role].facing,
      x: hit.contact.point[0], y: 309 - hit.contact.point[1]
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
