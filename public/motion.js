// Rendering helpers. Simulation remains on the server.
import { landingWeight } from './skeleton.js';
export const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
export const blend = (a, b, t) => a + (b - a) * t;
export const ease = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const damping = (dt, tau) => 1 - Math.exp(-clamp(dt, 0, 50) / tau);
// Keyboard movement is relative to the opponent, for either fighter.
export const keyboardAxis = (forward, backward, facing) => forward === backward ? 0 :
  (Number(forward) - Number(backward)) * (facing < 0 ? -1 : 1);

// The parry rises quickly, then returns to the ready position.
export function blockEnvelope(start, now) {
  if (!start || now < start) return 0;
  const age = now - start;
  if (age < 45) return ease(age / 45);
  if (age < 140) return 1;
  return 1 - ease((age - 140) / 240);
}

export class MotionClock {
  constructor() { this.reset(); }
  reset() { this.offset = null; this.rtt = 0; this.jitter = 0; }
  observe(serverTime, sentAt, receivedAt) {
    const rtt = Math.max(0, receivedAt - sentAt);
    const offset = serverTime - (sentAt + receivedAt) / 2;
    if (this.offset === null || Math.abs(offset - this.offset) > 1000) {
      this.offset = offset; this.rtt = rtt; this.jitter = 0;
      return;
    }
    this.jitter = blend(this.jitter, Math.abs(rtt - this.rtt), .15);
    this.rtt = blend(this.rtt, rtt, .15);
    this.offset += clamp(offset - this.offset, -20, 20) * .12;
  }
  now(localTime) { return localTime + (this.offset || 0); }
  get delay() { return clamp(75 + this.rtt * .5 + this.jitter * 1.5, 90, 280); }
}

export function sampleFighter(snapshots, role, time) {
  if (!snapshots.length) return null;
  if (time <= snapshots[0].serverTime) return { ...snapshots[0].fighters[role] };
  for (let i = 1; i < snapshots.length; i++) {
    const a = snapshots[i-1], b = snapshots[i];
    if (time > b.serverTime) continue;
    const t = clamp((time - a.serverTime) / Math.max(1, b.serverTime - a.serverTime), 0, 1);
    const f = { ...(t < 1 ? a : b).fighters[role] };
    for (const key of ['x','y','vy','axis']) f[key] = blend(a.fighters[role][key] || 0, b.fighters[role][key] || 0, t);
    return f;
  }
  return { ...snapshots.at(-1).fighters[role] };
}

export function reactionFor(hits, role, time, facing) {
  for (let i = hits.length - 1; i >= 0; i--) {
    const hit = hits[i], age = time - hit.at;
    if (hit.target === role && age >= 0 && age < (hit.zone === 'stomach' ? 480 : 380)) {
      return { age, zone: hit.zone || 'body', direction: (hit.direction || -facing) * facing };
    }
  }
  return null;
}

export function attackEnvelope(progress) {
  const p = clamp(progress, 0, 1);
  if (p < .22) return blend(0, -.22, ease(p / .22));
  if (p < .45) return blend(-.22, 1, ease((p - .22) / .23));
  if (p < .6) return blend(1, .88, ease((p - .45) / .15));
  return blend(.88, 0, ease((p - .6) / .4));
}

export function createRig() {
  return { walk: 0, crouch: 0, guard: 0, gait: 0, breath: 0, lastX: null, facing: 0, travel: 0 };
}
export function updateRig(rig, fighter, now, dt, reduced = false, position = null) {
  const k = damping(dt, 85);
  const facing = fighter.facing || 1;
  let speed = 0;
  if (position && Number.isFinite(position.x)) {
    if (rig.lastX !== null && rig.facing === facing) {
      const delta = position.x - rig.lastX;
      if (Math.abs(delta) < 45 && dt > 0) {
        const distance = delta * facing / (position.scale || 1);
        // A complete cycle covers two 70-unit planted steps.
        rig.gait = (rig.gait + distance * Math.PI * 2 / (70 / .62)) % (Math.PI * 2);
        speed = clamp(Math.abs(delta) * 1000 / dt / 245, 0, 1);
        if (Math.abs(distance) > .05) rig.travel = blend(rig.travel, Math.sign(distance), k);
      }
    } else {
      rig.gait = 0;
      rig.travel = 0;
    }
    rig.lastX = position.x;
    rig.facing = facing;
  } else {
    speed = Math.abs(fighter.axis || 0);
    rig.gait = (rig.gait + clamp(dt, 0, 50) * .012 * speed * (Math.sign((fighter.axis || 0) * facing) || 1)) % (Math.PI * 2);
  }
  rig.walk = blend(rig.walk, speed, k);
  rig.crouch = blend(rig.crouch, fighter.crouch && fighter.y < 1 ? 1 : 0, k);
  rig.guard = blockEnvelope(fighter.blockStart, now);
  rig.breath = (rig.breath + clamp(dt, 0, 50) * .0028) % (Math.PI * 2);
  const progress = fighter.action && fighter.actionEnd > fighter.actionStart
    ? (now - fighter.actionStart) / (fighter.actionEnd - fighter.actionStart) : 0;
  const attacking = Boolean(fighter.action);
  // Secondary animation envelopes are visual only: they add a readable
  // wind-up and delayed recovery without changing action timing or hitboxes.
  const anticipation = attacking ? Math.sin(Math.PI * ease(clamp(progress / .44, 0, 1))) : 0;
  const followThrough = attacking ? Math.sin(Math.PI * ease(clamp((progress - .46) / .54, 0, 1))) : 0;
  return {
    strike: attackEnvelope(progress), anticipation: reduced ? 0 : anticipation,
    followThrough: reduced ? 0 : followThrough,
    walk: reduced ? 0 : Math.sin(rig.gait) * 13 * rig.walk,
    breath: reduced ? 0 : Math.sin(rig.breath),
    reduced, landing: reduced ? 0 : landingWeight(fighter.landedAt, now),
    crouch: rig.crouch, guard: rig.guard, gait: rig.gait, travel: rig.travel, walkWeight: reduced ? 0 : rig.walk,
    progress: clamp(progress, 0, 1)
  };
}

// Predict the local player's position between replies, then ease small corrections.
export function updateLocal(track, fighter, input, serverNow, snapshotTime, dt) {
  const lag = clamp(serverNow - snapshotTime, 0, 125) / 1000;
  const speed = serverNow < fighter.castUntil ? 0 : 245 * (fighter.crouch && fighter.y === 0 ? .45 : 1);
  const targetX = clamp(fighter.x + input.axis * speed * lag, 85, 715);
  const targetY = Math.max(0, fighter.y + fighter.vy * lag - 525 * lag * lag);
  if (!track || Math.abs(track.x - targetX) > 45) return { x: targetX, y: targetY };
  const predictedX = clamp(track.x + input.axis * speed * clamp(dt, 0, 50) / 1000, 85, 715);
  return {
    x: blend(predictedX, targetX, damping(dt, 90)),
    y: blend(track.y, targetY, damping(dt, 38))
  };
}
