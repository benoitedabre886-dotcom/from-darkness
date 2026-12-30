// Angles are degrees in SVG coordinates. Limb angles are relative to their
// parent bone; the root is the pelvis. Both the server and renderer use this rig.
export const LENGTHS = Object.freeze({
  torso: 54, neck: 12, upperArm: 30, forearm: 27, hand: 12,
  thigh: 42, shin: 41, foot: 19
});
export const STRIKE_START = .38;
export const STRIKE_END = .62;
export const fighterScale = role => role === 'boss' ? 1.15 : 1.05;
export function landingWeight(landedAt, now) {
  if (!landedAt || now < landedAt || now - landedAt >= 180) return 0;
  const t = (now - landedAt) / 180;
  return Math.sin(Math.PI * Math.pow(t, .55)) * (1 - t);
}
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = t => t * t * (3 - 2 * t);
export const lerpAngle = (a, b, t) => a + ((((b - a) % 360) + 540) % 360 - 180) * t;
const mix = (a, b, t) => Object.fromEntries(Object.keys(a).map(k => [k,
  k === 'shift' ? a[k] + (b[k] - a[k]) * t : lerpAngle(a[k], b[k], t)]));

export const IDLE = Object.freeze({
  shift: 0, torso: 9, head: -9,
  frontArm: 130, frontElbow: -110, backArm: 130, backElbow: -125,
  frontThigh: -55, frontKnee: 67, frontFoot: -102,
  backThigh: 52, backKnee: -64, backFoot: -78
});
const pose = changes => ({ ...IDLE, ...changes });
// The Hero's open-palm ready stance sits lower than the Boss's guard.
const HERO_READY = pose({ torso: 3, head: -3, frontArm: 145, frontElbow: -100,
  backArm: 110, backElbow: -125, frontThigh: -65, frontKnee: 78,
  frontFoot: -103, backThigh: 62, backKnee: -74, backFoot: -78 });
const BOSS_READY = pose({ torso: 17, head: -11, frontArm: 130, frontElbow: -22,
  backArm: 185, backElbow: -38, frontThigh: -34, frontKnee: 40,
  frontFoot: -96, backThigh: 34, backKnee: -40, backFoot: -84 });
const CROUCH = pose({ torso: 15, head: -10, frontThigh: -48, frontKnee: 100,
  frontFoot: -142, backThigh: -30, backKnee: 110, backFoot: -170 });
const GUARD = pose({ torso: -5, head: 8, frontArm: 130, frontElbow: -135,
  backArm: 135, backElbow: -130 });
const STEP = pose({ torso: 9, frontThigh: -50, frontKnee: 28, frontFoot: -80,
  backThigh: 42, backKnee: -35, backFoot: -95 });
const PASS = pose({ torso: 8, frontThigh: -20, frontKnee: 65, frontFoot: -125,
  backThigh: 12, backKnee: -20, backFoot: -75 });
const WALK = [[0, STEP], [.25, PASS], [.5, {
  ...STEP, frontThigh: 20, frontKnee: -25, frontFoot: -85,
  backThigh: -45, backKnee: 45, backFoot: -90
}], [.75, { ...PASS, frontThigh: -5, frontKnee: 20, frontFoot: -105,
  backThigh: -35, backKnee: 70, backFoot: -130 }], [1, STEP]];
// Times are normalized over the move's duration. Contact holds through .62.
const TRACKS = {
  punch: [
    [0, IDLE],
    [.10, pose({ shift: -2, torso: 4, head: -4, frontArm: 138, frontElbow: -115 })],
    [.22, pose({ shift: -5, torso: -5, head: 5, frontArm: 135, frontElbow: -115,
      backArm: 125, backElbow: -120 })],
    [.45, pose({ shift: 9, torso: 15, head: -10, frontArm: 60, frontElbow: 8,
      backArm: 155, backElbow: -115, frontThigh: -25, backThigh: 25 })],
    [.53, pose({ shift: 10, torso: 17, head: -12, frontArm: 59, frontElbow: 5,
      backArm: 157, backElbow: -116, frontThigh: -25, backThigh: 25 })],
    [.68, pose({ shift: 6, torso: 12, head: -8, frontArm: 89, frontElbow: -38,
      backArm: 148, backElbow: -118, frontThigh: -35, backThigh: 34 })],
    [1, IDLE]
  ],
  kick: [
    [0, IDLE],
    [.22, pose({ shift: -7, torso: -9, head: 5, frontThigh: -75, frontKnee: 110, frontFoot: -125 })],
    [.34, pose({ shift: -11, torso: -19, head: 11, frontThigh: -132, frontKnee: 46,
      frontFoot: 30, frontArm: 130, backArm: 150 })],
    [.45, pose({ shift: -12, torso: -24, head: 14, frontThigh: -150, frontKnee: 10,
      frontFoot: 50, frontArm: 130, backArm: 150 })],
    [.55, pose({ shift: -13, torso: -26, head: 16, frontThigh: -152, frontKnee: 12,
      frontFoot: 50, frontArm: 130, backArm: 150 })],
    [.67, pose({ shift: -10, torso: -20, head: 12, frontThigh: -133, frontKnee: 38,
      frontFoot: 25, frontArm: 130, backArm: 150 })],
    [.8, pose({ shift: -5, torso: -8, frontThigh: -70, frontKnee: 105, frontFoot: -125 })],
    [1, IDLE]
  ],
  lowKick: [
    [0, CROUCH],
    [.22, { ...CROUCH, frontThigh: -65, frontKnee: 105 }],
    [.45, { ...CROUCH, shift: -8, torso: 2, frontThigh: -105, frontKnee: 35, frontFoot: 70 }],
    [.62, { ...CROUCH, shift: -8, torso: 2, frontThigh: -105, frontKnee: 35, frontFoot: 70 }],
    [1, CROUCH]
  ],
  slam: [
    [0, IDLE],
    [.17, pose({ torso: -12, frontArm: 65, frontElbow: -30 })],
    [.32, { ...CROUCH, torso: 45, head: -18, frontArm: 15, frontElbow: 0 }],
    [.55, { ...CROUCH, torso: 45, head: -18, frontArm: 15, frontElbow: 0 }],
    [1, IDLE]
  ],
  destructive: [
    [0, IDLE],
    [.13, { ...CROUCH, frontArm: 110, frontElbow: -90 }],
    [.22, { ...CROUCH, torso: 8, frontArm: 95, frontElbow: -5 }],
    [.62, { ...CROUCH, torso: 8, frontArm: 95, frontElbow: -5 }],
    [1, IDLE]
  ]
};

export function sampleAngles(track, progress) {
  const t = clamp(progress, 0, 1);
  for (let i = 1; i < track.length; i++) {
    const [end, b] = track[i], [start, a] = track[i - 1];
    if (t > end) continue;
    const u = clamp((t - start) / (end - start), 0, 1);
    // Monotone cubic tangents carry velocity through intermediate keys
    // without overshooting joint limits or the authored contact pose.
    return Object.fromEntries(Object.keys(a).map(key => {
      const value = (from, to) => key === 'shift' ? to : lerpAngle(from, to, 1);
      const av = a[key], bv = value(av, b[key]), slope = (bv - av) / (end - start);
      const tangent = (left, right) => left * right <= 0 ? 0 : 2 * left * right / (left + right);
      const prev = i > 1 ? track[i - 2] : null, next = i + 1 < track.length ? track[i + 1] : null;
      const m0 = prev ? tangent((av - value(av, prev[1][key])) / (start - prev[0]), slope) : 0;
      const m1 = next ? tangent(slope, (value(bv, next[1][key]) - bv) / (next[0] - end)) : 0;
      const v = (2*u**3 - 3*u*u + 1)*av + (u**3 - 2*u*u + u)*(end-start)*m0 +
        (-2*u**3 + 3*u*u)*bv + (u**3 - u*u)*(end-start)*m1;
      return [key, v];
    }));
  }
  return { ...track.at(-1)[1] };
}

// Periodic cubic interpolation keeps the walking cycle moving through each
// key without stopping at the seam.
function sampleWalk(cycle) {
  const n = WALK.length - 1, phase = cycle * n;
  const i = Math.floor(phase) % n, t = phase - Math.floor(phase);
  const keys = [-1, 0, 1, 2].map(d => WALK[(i + d + n) % n][1]);
  return Object.fromEntries(Object.keys(IDLE).map(k => {
    const [p, a, b, q] = keys.map(v => v[k]);
    const unwrap = (base, value) => k === 'shift' ? value : lerpAngle(base, value, 1);
    const prev = unwrap(a, p), end = unwrap(a, b), next = unwrap(end, q);
    const m0 = (end - prev) / 2, m1 = (next - a) / 2;
    return [k, (2*t**3 - 3*t*t + 1)*a + (t**3 - 2*t*t + t)*m0 +
      (-2*t**3 + 3*t*t)*end + (t**3 - t*t)*m1];
  }));
}

const point = (p, angle, length) => {
  const r = angle * Math.PI / 180;
  return [p[0] + Math.cos(r) * length, p[1] + Math.sin(r) * length];
};

export function poseAngles(fighter = {}, motion = {}) {
  const crouch = clamp(motion.crouch ?? Number(Boolean(fighter.crouch && !fighter.y)), 0, 1);
  let base = mix(motion.role === 'hero' ? HERO_READY : motion.role === 'boss' ? BOSS_READY : IDLE, CROUCH, crouch);
  const walk = clamp(motion.walkWeight || 0, 0, 1), phase = motion.gait || 0;
  if (walk) {
    const cycle = ((phase / (Math.PI * 2)) % 1 + 1) % 1;
    base = mix(base, sampleWalk(cycle), walk * (1 - crouch));
    base.head -= Math.sin(phase * 2) * 2.5 * walk;
    base.torso += Math.sin(phase * 2) * 1.8 * walk;
  }
  base.torso += (motion.breath || 0) * (motion.role === 'boss' ? 1.5 : 1.9);
  // Subtle coordinated shoulder/head/hip motion makes attacks feel weighted.
  // These envelopes are presentation-only; strike frames and joint lengths stay fixed.
  const anticipation = clamp(motion.anticipation || 0, 0, 1);
  const follow = clamp(motion.followThrough || 0, 0, 1);
  if (anticipation) {
    base.torso -= anticipation * (motion.role === 'boss' ? 4.5 : 3.2);
    base.head += anticipation * 2.5;
    base.backArm -= anticipation * 5;
    base.frontArm += anticipation * 3;
  }
  if (follow) {
    base.torso += follow * (motion.role === 'boss' ? 3.8 : 2.8);
    base.head -= follow * 1.8;
    base.backArm += follow * 4;
    base.frontElbow -= follow * 3;
  }
  base = mix(base, GUARD, clamp(motion.guard || 0, 0, 1) * (1 - crouch * .5));
  const name = fighter.action;
  if (TRACKS[name]) {
    const t = clamp(motion.progress || 0, 0, 1);
    const weight = Math.min(smooth(clamp(t / .12, 0, 1)), smooth(clamp((1 - t) / .18, 0, 1)));
    let actionPose = sampleAngles(TRACKS[name], t);
    if (name === 'kick' && crouch) {
      actionPose = mix(actionPose, sampleAngles(TRACKS.lowKick, t), crouch);
    } else if (crouch && !['slam', 'destructive'].includes(name)) {
      actionPose = mix(actionPose, { ...actionPose, torso: actionPose.torso + 5,
        frontThigh: CROUCH.frontThigh, frontKnee: CROUCH.frontKnee, frontFoot: CROUCH.frontFoot,
        backThigh: CROUCH.backThigh, backKnee: CROUCH.backKnee, backFoot: CROUCH.backFoot }, crouch);
    }
    base = mix(base, actionPose, weight);
  }
  if (fighter.y > 0 && !fighter.action) {
    const air = smooth(clamp(fighter.y / 35, 0, 1));
    const rise = clamp((fighter.vy || 0) / 495, -1, 1);
    base.frontKnee += (22 + 8 * rise) * air;
    base.backKnee += (28 - 8 * rise) * air;
    base.torso += (4 + 4 * rise) * air;
    base.head -= (3 + 3 * rise) * air;
  }
  if (!fighter.action && !fighter.y && motion.landing) {
    const land = motion.landing;
    base = mix(base, { ...base, torso: base.torso + 9, head: base.head - 5,
      frontThigh: base.frontThigh - 13, frontKnee: base.frontKnee + 25,
      backThigh: base.backThigh - 12, backKnee: base.backKnee + 25 }, land * .8);
  }
  const reaction = motion.reaction;
  if (reaction && reaction.age >= 0) {
    const duration = reaction.zone === 'stomach' ? 480 : 380;
    const t = clamp(reaction.age / duration, 0, 1);
    // Quick impact, a short overshoot, then a slower return to guard.
    const recoil = Math.sin(Math.PI * Math.pow(t, .48)) * (1 - t);
    const sign = reaction.direction || -1;
    if (reaction.zone === 'leg') {
      base.frontKnee += 22 * recoil;
      base.backKnee -= 12 * recoil;
      base.torso += 9 * sign * recoil;
      base.frontArm -= 8 * recoil;
    } else if (reaction.zone === 'stomach') {
      base.torso += 23 * recoil;
      base.head -= 8 * recoil;
      base.frontArm += 12 * recoil;
      base.backArm += 10 * recoil;
      base.frontKnee += 9 * recoil;
    } else {
      base.torso += sign * (reaction.zone === 'chest' ? 22 : 12) * recoil;
      base.head += sign * (reaction.zone === 'face' ? 30 : 9) * recoil;
      base.frontArm -= sign * 9 * recoil;
      base.backArm += sign * 6 * recoil;
      base.backKnee -= 8 * recoil;
    }
  }
  return base;
}

export function forwardKinematics(angles) {
  const hip = [98 + angles.shift, 0];
  const torsoAngle = -90 + angles.torso;
  const neck = point(hip, torsoAngle, LENGTHS.torso);
  const head = point(neck, torsoAngle + angles.head, LENGTHS.neck);
  const perpendicular = torsoAngle + 90;
  const shoulderCenter = point(hip, torsoAngle, LENGTHS.torso * .88);
  const bones = { torso: { a: hip, b: neck, angle: torsoAngle },
    head: { a: neck, b: head, angle: torsoAngle + angles.head } };
  for (const side of ['front', 'back']) {
    const front = side === 'front';
    const shoulder = point(shoulderCenter, perpendicular, front ? 9 : -9);
    const armAngle = torsoAngle + angles[side + 'Arm'];
    const elbow = point(shoulder, armAngle, LENGTHS.upperArm);
    const foreAngle = armAngle + angles[side + 'Elbow'];
    const wrist = point(elbow, foreAngle, LENGTHS.forearm);
    const fist = point(wrist, foreAngle, LENGTHS.hand);
    const pelvis = [hip[0] + (front ? 6 : -6), hip[1]];
    const thighAngle = 90 + angles[side + 'Thigh'];
    const knee = point(pelvis, thighAngle, LENGTHS.thigh);
    const shinAngle = thighAngle + angles[side + 'Knee'];
    const ankle = point(knee, shinAngle, LENGTHS.shin);
    const footAngle = shinAngle + angles[side + 'Foot'];
    const toe = point(ankle, footAngle, LENGTHS.foot);
    bones[side + 'UpperArm'] = { a: shoulder, b: elbow, angle: armAngle };
    bones[side + 'Forearm'] = { a: elbow, b: wrist, angle: foreAngle };
    bones[side + 'Hand'] = { a: wrist, b: fist, angle: foreAngle };
    bones[side + 'Thigh'] = { a: pelvis, b: knee, angle: thighAngle };
    bones[side + 'Shin'] = { a: knee, b: ankle, angle: shinAngle };
    bones[side + 'Foot'] = { a: ankle, b: toe, angle: footAngle };
  }
  // Plant the lowest sole on the baseline. Airborne displacement is applied
  // by the arena transform, so the same skeleton works for jumps.
  const ground = Math.max(...['frontFoot', 'backFoot'].map(k => bones[k].b[1])) + 5;
  const dy = 203 - ground;
  for (const bone of Object.values(bones)) {
    bone.a = [bone.a[0], bone.a[1] + dy];
    bone.b = [bone.b[0], bone.b[1] + dy];
  }
  return bones;
}

// During a step, keep the supporting sole moving backwards in local space
// at the same rate the fighter travels forwards. The other foot lifts and
// returns through a smooth arc. Solve the knee from the ankle target.
function plantWalkingFeet(bones, fighter, motion) {
  const weight = clamp(motion.walkWeight || 0, 0, 1);
  if (!weight || fighter.y > 0 || fighter.action || motion.crouch > .15) return bones;
  const ready = forwardKinematics(motion.role === 'hero' ? HERO_READY : motion.role === 'boss' ? BOSS_READY : IDLE);
  const phase = ((motion.gait || 0) / (2 * Math.PI) % 1 + 1) % 1;
  const stride = 70 / .62, stance = .62;
  const targets = [];
  let drop = 0;
  for (const [side, offset] of [['front', 0], ['back', .5]]) {
    const t = (phase + offset) % 1;
    const swing = clamp((t - stance) / (1 - stance), 0, 1);
    const travel = t < stance ? stride * (stance / 2 - t) :
      stride * stance * (smooth(swing) - .5);
    const lift = Math.sin(Math.PI * swing) * 15;
    const shin = bones[side + 'Shin'], foot = bones[side + 'Foot'];
    const ankle = ready[side + 'Shin'].b;
    const originalFootAngle = Math.atan2(foot.b[1] - foot.a[1], foot.b[0] - foot.a[0]);
    const target = [shin.b[0] + (ankle[0] + travel - shin.b[0]) * weight,
      shin.b[1] + (198 - lift - shin.b[1]) * weight];
    const hip = bones[side + 'Thigh'].a;
    const dx = target[0] - hip[0], reach = LENGTHS.thigh + LENGTHS.shin - .01;
    drop = Math.max(drop, target[1] - hip[1] - Math.sqrt(Math.max(0, reach * reach - dx * dx)));
    targets.push({ side, target, swing, originalFootAngle });
  }
  if (drop > 0) for (const bone of Object.values(bones)) {
    bone.a[1] += drop; bone.b[1] += drop;
  }
  for (const { side, target, swing, originalFootAngle } of targets) {
    const thigh = bones[side + 'Thigh'], shin = bones[side + 'Shin'], foot = bones[side + 'Foot'];
    const dx = target[0] - thigh.a[0], dy = target[1] - thigh.a[1];
    const distance = Math.max(.001, Math.min(Math.hypot(dx, dy), LENGTHS.thigh + LENGTHS.shin - .001));
    const direction = Math.atan2(dy, dx);
    const bend = Math.acos(clamp((LENGTHS.thigh ** 2 + distance ** 2 - LENGTHS.shin ** 2) /
      (2 * LENGTHS.thigh * distance), -1, 1));
    const cross = dx * (thigh.b[1] - thigh.a[1]) - dy * (thigh.b[0] - thigh.a[0]);
    const kneeAngle = direction + (cross >= 0 ? bend : -bend);
    thigh.b = [thigh.a[0] + Math.cos(kneeAngle) * LENGTHS.thigh,
      thigh.a[1] + Math.sin(kneeAngle) * LENGTHS.thigh];
    shin.a = [...thigh.b];
    shin.b = [thigh.a[0] + Math.cos(direction) * distance, thigh.a[1] + Math.sin(direction) * distance];
    foot.a = [...shin.b];
    const footAngle = originalFootAngle * (1 - weight)
      - Math.sin(Math.PI * swing) * .20 * weight;
    foot.b = [foot.a[0] + Math.cos(footAngle) * LENGTHS.foot,
      foot.a[1] + Math.sin(footAngle) * LENGTHS.foot];
    for (const bone of [thigh, shin, foot])
      bone.angle = Math.atan2(bone.b[1] - bone.a[1], bone.b[0] - bone.a[0]) * 180 / Math.PI;
  }
  return bones;
}

export function skeletonFor(fighter, motion = {}) {
  return plantWalkingFeet(forwardKinematics(poseAngles(fighter, motion)), fighter, motion);
}
export function activeHitbox(action, progress, bones) {
  if (!['punch', 'kick'].includes(action) || progress < STRIKE_START || progress > STRIKE_END) return null;
  const joint = bones[action === 'punch' ? 'frontHand' : 'frontFoot'];
  return { a: joint.a, b: joint.b, radius: action === 'punch' ? 10 : 12 };
}

export function worldPoint(p, fighter, role) {
  const scale = fighterScale(role);
  return [fighter.x + (p[0] - 100) * scale * (fighter.facing || 1),
    (fighter.y || 0) + (203 - p[1]) * scale];
}
export function worldHitbox(box, fighter, role) {
  return { a: worldPoint(box.a, fighter, role), b: worldPoint(box.b, fighter, role),
    radius: box.radius * fighterScale(role) };
}

const between = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const project = (p, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], d = dx * dx + dy * dy;
  return between(a, b, d ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / d, 0, 1) : 0);
};
// Closest points between two finite segments, including crossing segments.
export function closestSegments(a, b, c, d) {
  const u = [b[0] - a[0], b[1] - a[1]], v = [d[0] - c[0], d[1] - c[1]];
  const cross = (p, q) => p[0] * q[1] - p[1] * q[0];
  const det = cross(u, v), w = [c[0] - a[0], c[1] - a[1]];
  if (Math.abs(det) > 1e-8) {
    const t = cross(w, v) / det, s = cross(w, u) / det;
    if (t >= 0 && t <= 1 && s >= 0 && s <= 1) {
      const p = between(a, b, t);
      return { distance: 0, point: p };
    }
  }
  const candidates = [[a, project(a, c, d)], [b, project(b, c, d)],
    [project(c, a, b), c], [project(d, a, b), d]];
  let best = { distance: Infinity, point: c };
  for (const [p, q] of candidates) {
    const distance = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (distance < best.distance) best = { distance, point: q };
  }
  return best;
}

// Body capsules use the same joints as the drawn silhouette.
export function bodyHitboxes(bones, fighter, role) {
  const torso = bones.torso, scale = fighterScale(role);
  const mid = between(torso.a, torso.b, .52);
  const chest = between(torso.a, torso.b, .9);
  const zones = [
    [bones.head.a, bones.head.b, 13, 'face'],
    [mid, chest, 19, 'chest'], [torso.a, mid, 15, 'stomach']
  ];
  for (const side of ['front', 'back']) {
    for (const part of ['Thigh', 'Shin', 'Foot']) {
      const bone = bones[side + part];
      zones.push([bone.a, bone.b, part === 'Thigh' ? 12 : 9, 'leg']);
    }
  }
  return zones.map(([a, b, radius, zone]) => ({
    a: worldPoint(a, fighter, role), b: worldPoint(b, fighter, role), radius: radius * scale, zone
  }));
}

export function intersectHitboxes(attack, bodies) {
  let best = null;
  for (const body of bodies) {
    const contact = closestSegments(attack.a, attack.b, body.a, body.b);
    const separation = contact.distance - body.radius - attack.radius;
    if (separation <= 0 && (!best || separation < best.separation)) {
      best = { zone: body.zone, point: contact.point, separation };
    }
  }
  return best;
}
