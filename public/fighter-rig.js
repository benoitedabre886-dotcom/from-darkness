import { clamp, blend, ease } from './motion.js';

const NS = 'http://www.w3.org/2000/svg';
const neutral = {
  root: [0, 0], lean: 4, head: -4,
  frontFoot: [129, 193, 0], backFoot: [67, 193, 0],
  frontHand: [157, 68], backHand: [128, 87]
};
const pose = (changes = {}) => ({ ...neutral, ...changes });
const guard = pose({ root: [-5, 3], lean: -7, head: 5,
  frontHand: [148, 52], backHand: [137, 78] });
const tracks = {
  punch: [
    [0, neutral],
    [.22, pose({ root: [-5, 2], lean: -8, head: 4, frontHand: [132, 82], backHand: [120, 87] })],
    [.45, pose({ root: [10, 0], lean: 16, head: -11, frontFoot: [150, 191, 0], frontHand: [198, 68], backHand: [122, 85] })],
    [.62, pose({ root: [11, 1], lean: 17, head: -10, frontFoot: [150, 191, 0], frontHand: [196, 70], backHand: [122, 85] })],
    [1, neutral]
  ],
  kick: [
    [0, neutral],
    [.22, pose({ root: [-10, 1], lean: -12, head: 7, frontFoot: [126, 165, -12], frontHand: [150, 70], backHand: [120, 85] })],
    [.45, pose({ root: [-14, 0], lean: -27, head: 15, frontFoot: [176, 118, -12], frontHand: [150, 70], backHand: [120, 85] })],
    [.62, pose({ root: [-13, 0], lean: -24, head: 13, frontFoot: [173, 120, -8], frontHand: [150, 70], backHand: [120, 85] })],
    [1, neutral]
  ],
  slam: [
    [0, neutral],
    [.17, pose({ root: [-5, 0], lean: -18, head: 9, frontHand: [130, 24], backHand: [122, 85] })],
    [.32, pose({ root: [0, 43], lean: 42, head: -12, frontFoot: [140, 193, 0],
      backFoot: [57, 193, 0], frontHand: [139, 194], backHand: [116, 123] })],
    [.55, pose({ root: [0, 43], lean: 42, head: -12, frontFoot: [140, 193, 0],
      backFoot: [57, 193, 0], frontHand: [139, 194], backHand: [116, 123] })],
    [1, neutral]
  ],
  destructive: [
    [0, neutral],
    [.13, pose({ root: [-4, 16], lean: -6, head: 5, frontFoot: [140, 193, 0], backFoot: [57, 193, 0], frontHand: [133, 87], backHand: [116, 88] })],
    [.22, pose({ root: [4, 22], lean: 8, head: -6, frontFoot: [140, 193, 0], backFoot: [57, 193, 0], frontHand: [200, 94], backHand: [120, 102] })],
    [.62, pose({ root: [4, 22], lean: 8, head: -6, frontFoot: [140, 193, 0], backFoot: [57, 193, 0], frontHand: [200, 94], backHand: [120, 102] })],
    [1, neutral]
  ]
};

const mixValue = (a, b, t) => Array.isArray(a) ? a.map((v, i) => blend(v, b[i], t)) : blend(a, b, t);
export function mixPose(a, b, t) {
  return Object.fromEntries(Object.keys(neutral).map(key => [key, mixValue(a[key], b[key], t)]));
}

// Time-aware cubic interpolation keeps velocity continuous through contact.
export function sampleTrack(track, t) {
  t = clamp(t, 0, 1);
  let i = 0;
  while (i < track.length - 2 && t > track[i + 1][0]) i++;
  const [ta, a] = track[i], [tb, b] = track[i + 1];
  const prev = track[Math.max(0, i - 1)], next = track[Math.min(track.length - 1, i + 2)];
  const u = clamp((t - ta) / (tb - ta), 0, 1), u2 = u*u, u3 = u2*u;
  const curve = (av, bv, pv, nv) => {
    const m0 = i === 0 ? 0 : (bv - pv) / (tb - prev[0]) * (tb - ta);
    const m1 = i + 1 === track.length - 1 ? 0 : (nv - av) / (next[0] - ta) * (tb - ta);
    return (2*u3-3*u2+1)*av + (u3-2*u2+u)*m0 + (-2*u3+3*u2)*bv + (u3-u2)*m1;
  };
  return Object.fromEntries(Object.keys(neutral).map(key => {
    const av = a[key], bv = b[key], pv = prev[1][key], nv = next[1][key];
    return [key, Array.isArray(av) ? av.map((v, j) => curve(v, bv[j], pv[j], nv[j])) : curve(av, bv, pv, nv)];
  }));
}

export function rotatePoint(point, angle, pivot, offset = [0, 0]) {
  const r = angle * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  const x = point[0] - pivot[0], y = point[1] - pivot[1];
  return [pivot[0] + x*c - y*s + offset[0], pivot[1] + x*s + y*c + offset[1]];
}

// Two fixed-length bones reach toward a target with a chosen bend direction.
export function solveLimb(start, target, pole, upper, lower) {
  const dx = target[0] - start[0], dy = target[1] - start[1];
  const distance = Math.hypot(dx, dy);
  const d = clamp(distance, Math.abs(upper-lower) + .01, upper + lower - .01);
  const ux = distance > .001 ? dx / distance : 1, uy = distance > .001 ? dy / distance : 0;
  const along = (upper*upper - lower*lower + d*d) / (2*d);
  const height = Math.sqrt(Math.max(0, upper*upper - along*along));
  const side = ux * (pole[1] - start[1]) - uy * (pole[0] - start[0]) >= 0 ? 1 : -1;
  const joint = [start[0] + ux*along - uy*height*side, start[1] + uy*along + ux*height*side];
  return { joint, end: [start[0] + ux*d, start[1] + uy*d] };
}

// Heel contact, planted roll, toe-off, then the leg passes forward.
export function walkFoot(phase) {
  const cycle = ((phase / (Math.PI * 2)) % 1 + 1) % 1;
  const stance = .62;
  let x, lift = 0, angle;
  if (cycle < stance) {
    const t = cycle / stance;
    x = 130 - 70 * t;
    angle = blend(-12, 22, ease(t));
  } else {
    const t = (cycle - stance) / (1 - stance);
    x = blend(60, 130, ease(t));
    lift = 24 * Math.sin(Math.PI * t) ** 2;
    angle = blend(22, -12, ease(t));
  }
  const r = angle * Math.PI / 180;
  const sole = Math.max(0, 24 * Math.sin(r) + 7 * Math.cos(r) - 7,
    -8 * Math.sin(r) + 5 * Math.cos(r) - 7);
  return [x, 193 - sole - lift, angle];
}

export function calculatePose(fighter, motion) {
  let base = pose();
  const w = motion.walkWeight || 0, gait = motion.gait || 0;
  const frontStep = walkFoot(gait), backStep = walkFoot(gait + Math.PI);
  const swing = Math.cos(gait) * 10 * w;
  base = pose({
    root: [Math.sin(gait * 2) * 1.5 * w, Math.cos(gait * 2) * 2.4 * w + (motion.breath || 0) * .7],
    lean: 3 + w * (2 + 4 * (motion.travel || 0)), head: -3 - w * 2,
    frontFoot: mixValue(neutral.frontFoot, frontStep, w),
    backFoot: mixValue(neutral.backFoot, backStep, w),
  frontHand: [157 - swing * .4, 68 + Math.abs(swing) * .2],
    backHand: [128 + swing * .4, 87 + Math.abs(swing) * .2]
  });
  const jumpWeight = ease(clamp((fighter.y || 0) / 35, 0, 1));
  base = mixPose(base, guard, motion.guard || 0);
  const track = tracks[fighter.action];
  if (track) {
    const p = motion.progress || 0;
    const weight = Math.min(ease(p / .12), ease((1 - p) / .18));
    base = mixPose(base, sampleTrack(track, p), weight);
  }
  // Apply the stance after the move, so a strike or block cannot stand the
  // fighter up. Keep planted feet fixed while lowering the hips and hands.
  const low = (motion.crouch || 0) * (['destructive', 'slam'].includes(fighter.action) ? 0 : 1);
  if (low) {
    base = { ...base, root: [base.root[0], base.root[1] + 22 * low],
      lean: base.lean + 8 * low, head: base.head - 5 * low,
      frontHand: [base.frontHand[0] - 6 * low, base.frontHand[1] + 20 * low],
      backHand: [base.backHand[0] - 6 * low, base.backHand[1] + 20 * low] };
    if (fighter.action === 'kick' && fighter.y < 1) {
      // Keep the extended foot below the hips throughout a crouching kick.
      base.frontFoot = [base.frontFoot[0], blend(base.frontFoot[1], 193, .75 * low),
        base.frontFoot[2] + 8 * low];
    }
  }
  if (jumpWeight) {
    const kicking = fighter.action === 'kick';
    const striking = fighter.action === 'punch';
    base = { ...base, lean: base.lean + 4 * jumpWeight,
      frontFoot: kicking ? base.frontFoot : [base.frontFoot[0] + jumpWeight,
        base.frontFoot[1] - 24 * jumpWeight, base.frontFoot[2] + 18 * jumpWeight],
      backFoot: [base.backFoot[0] - 10 * jumpWeight, base.backFoot[1] - 21 * jumpWeight,
        base.backFoot[2] - 18 * jumpWeight],
      frontHand: [base.frontHand[0], base.frontHand[1] + (striking ? 18 : 0) * jumpWeight] };
  }
  if (motion.reaction) {
    const { age, direction, zone } = motion.reaction;
    if (zone === 'leg') {
      const buckle = hitRecoil(age), sign = direction || -1;
      return { ...base, root: [base.root[0] + sign * 5 * buckle, base.root[1] + 13 * buckle],
        lean: base.lean - sign * 9 * buckle, head: base.head + sign * 4 * buckle,
        frontFoot: [base.frontFoot[0] + sign * 12 * buckle, base.frontFoot[1] - 5 * buckle,
          base.frontFoot[2] + 12 * buckle] };
    }
    if (zone === 'stomach') {
      const bend = stomachRecoil(age), sign = direction || -1;
      return { ...base, root: [base.root[0] + sign * 6 * bend, base.root[1] + 7 * bend],
        lean: base.lean + 27 * bend, head: base.head + 10 * bend,
        frontHand: mixValue(base.frontHand, [119, 110], bend * .9),
        backHand: mixValue(base.backHand, [98, 112], bend * .9) };
    }
    const recoil = hitRecoil(age);
    const sign = direction || -1;
    base = { ...base, root: [base.root[0] + sign * 4 * recoil, base.root[1] + 2 * recoil],
      lean: base.lean + sign * (zone === 'face' ? 12 : zone === 'chest' ? 24 : 16) * recoil,
      head: base.head + sign * (zone === 'face' ? 32 : zone === 'chest' ? 12 : 5) * recoil };
  }
  return base;
}

// The abdomen contracts quickly, stays folded briefly, then straightens.
export function stomachRecoil(age) {
  if (age < 0 || age >= 480) return 0;
  if (age < 65) return ease(age / 65);
  if (age < 155) return 1;
  return 1 - ease((age - 155) / 325);
}

// Quick contact followed by a damped return to the fighting stance.
export function hitRecoil(age) {
  if (age < 0 || age >= 380) return 0;
  if (age < 55) return ease(age / 55);
  const t = (age - 55) / 325;
  return (1 - ease(t)) * Math.cos(t * Math.PI * 1.35);
}

// Sample the same joint solution used by the fighter for the energy trail.
export function strikeTip(role, fighter, motion) {
  const p = calculatePose(fighter, motion), kick = fighter.action === 'kick';
  const boss = role === 'boss';
  const anchor = kick ? [101, 118] : boss ? [134, 66] : [111, 64];
  const start = kick ? [anchor[0] + p.root[0], anchor[1] + p.root[1]]
    : rotatePoint(anchor, p.lean, [95, 120], p.root);
  const target = kick ? p.frontFoot : [p.frontHand[0] + (boss ? 20 : 0), p.frontHand[1]];
  const length = kick ? 43 : boss ? 34 : 32, lower = kick ? 43 : boss ? 32 : 30;
  const { joint, end } = solveLimb(start, target, [start[0] + (kick ? 35 : -10), start[1] + (kick ? 5 : 32)], length, lower);
  const a = (kick ? target[2] : angle(joint, end)) * Math.PI / 180;
  return [end[0] + Math.cos(a) * (kick ? 19 : 10), end[1] + Math.sin(a) * (kick ? 19 : 10)];
}

const element = (name, attrs = {}) => {
  const el = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  return el;
};
const use = id => element('use', { href: '#' + id });
const mirror = 'translate(200 0) scale(-1 1)';
const fmt = n => Math.round(n * 100) / 100;
const translate = p => 'translate(' + fmt(p[0]) + ' ' + fmt(p[1]) + ')';
const angle = (a, b) => Math.atan2(b[1]-a[1], b[0]-a[0]) * 180 / Math.PI;
const fistPath = 'M-5 -7 Q3 -10 10 -6 L14 -1 12 6 4 9 -6 6Z';
const palmPath = 'M-6 -7 L1 -8 7 -13 Q10 -14 10 -10 L7 -6 19 -7 Q23 -6 20 -3 L10 0 21 -1 Q24 0 20 3 L10 5 17 5 Q19 7 15 9 L1 9 -6 5Z';
function setTransform(node, value) {
  if (node._lastTransform !== value) { node.setAttribute('transform', value); node._lastTransform = value; }
}

function bone(role, length, widthA, widthB, trim) {
  const group = element('g');
  const fill = role === 'hero' ? 'url(#heroBody)' : 'url(#bossBody)';
  const stroke = role === 'hero' ? '#c57258' : '#b86150';
  group.append(element('path', {
    d: 'M-3 ' + -widthA + ' Q' + (length*.4) + ' ' + (-widthA-2) + ' ' + length + ' ' + -widthB +
      ' Q' + (length+4) + ' 0 ' + length + ' ' + widthB +
      ' Q' + (length*.4) + ' ' + (widthA+2) + ' -3 ' + widthA + ' Q-7 0 -3 ' + -widthA + 'Z',
    fill, stroke, 'stroke-width': 1.7, 'stroke-linejoin': 'round'
  }));
  if (trim) group.append(element('path', {
    d: 'M' + (length*.66) + ' ' + (-widthB-1) + ' L' + (length*.8) + ' ' + (-widthB-1) +
      ' L' + (length*.8) + ' ' + (widthB+1) + ' L' + (length*.66) + ' ' + (widthB+1) + 'Z',
    fill: role === 'hero' ? '#69363c' : '#67353b', stroke, 'stroke-width': 1
  }));
  return group;
}
function limb(role, type) {
  const leg = type === 'leg', boss = role === 'boss';
  const upper = leg ? 43 : boss ? 34 : 32, lower = leg ? 43 : boss ? 32 : 30;
  const group = element('g');
  const a = bone(role, upper, leg ? (boss ? 14 : 11) : (boss ? 15 : 9), leg ? 8 : 7, false);
  const b = bone(role, lower, leg ? 8 : 7, leg ? 6 : 6, true);
  const tip = element('g');
  tip.append(element('path', {
    d: leg ? 'M-7 -6 Q0 -9 7 -5 L15 -1 23 2 24 7 5 8 -8 5Z' :
      fistPath,
    fill: boss ? '#332532' : '#2e2437', stroke: boss ? '#b86150' : '#c57258',
    'stroke-width': 1.7, 'stroke-linejoin': 'round'
  }));
  group.append(a, b, tip);
  return { group, a, b, tip, upper, lower, leg };
}
function placeBone(node, a, b, length) {
  const scale = Math.hypot(b[0]-a[0], b[1]-a[1]) / length;
  setTransform(node, translate(a) + ' rotate(' + fmt(angle(a,b)) + ') scale(' + fmt(scale) + ' 1)');
}

export function createFighterRig(role) {
  const root = element('g', { id: role + '-sprite' });
  const cape = element('g'), body = element('g'), head = element('g');
  const art = id => role === 'boss' ? element('g', { transform: mirror }) : element('g');
  const capeArt = art(), bodyArt = art(), headArt = art();
  capeArt.append(use(role + (role === 'hero' ? '-scarf' : '-mantle')));
  bodyArt.append(use(role + '-torso')); headArt.append(use(role + '-head'));
  cape.append(capeArt); body.append(bodyArt); head.append(headArt);
  const limbs = {
    backLeg: limb(role, 'leg'), frontLeg: limb(role, 'leg'),
    backArm: limb(role, 'arm'), frontArm: limb(role, 'arm')
  };
  // Keep the rear upper arm behind the torso, with its forearm and fist visible in front.
  root.append(cape, limbs.backLeg.group, limbs.frontLeg.group, limbs.backArm.group, body,
    limbs.backArm.b, limbs.backArm.tip, limbs.frontArm.group, head);
  return { role, root, cape, body, head, limbs };
}

export function renderFighterRig(rig, fighter, motion) {
  const p = calculatePose(fighter, motion), pivot = [95, 120];
  const bodyTransform = translate(p.root) + ' rotate(' + fmt(p.lean) + ' 95 120)';
  setTransform(rig.body, bodyTransform);
  setTransform(rig.cape, bodyTransform + ' rotate(' + fmt((motion.breath || 0) * 1.5) + ' 90 50)');
  setTransform(rig.head, bodyTransform + ' rotate(' + fmt(p.head) + ' 98 55)');
  const boss = rig.role === 'boss';
  for (const [name, anchor, target, bend] of [
    ['backLeg', [86,118], p.backFoot, [35, 5]],
    ['frontLeg', [101,118], p.frontFoot, [35, 5]],
    ['backArm', boss ? [64,66] : [80,66], p.backHand, [-12, 30]],
    ['frontArm', boss ? [134,66] : [111,64], p.frontHand, [-10, 32]]
  ]) {
    const l = rig.limbs[name];
    const start = l.leg ? [anchor[0]+p.root[0], anchor[1]+p.root[1]] : rotatePoint(anchor, p.lean, pivot, p.root);
    // Hands follow the torso's shoulder width on the larger Boss.
    const hand = [target[0] + (!l.leg && boss ? name === 'frontArm' ? 20 : -4 : 0), target[1]];
    const pole = [start[0] + bend[0], start[1] + bend[1]];
    const { joint, end } = solveLimb(start, hand, pole, l.upper, l.lower);
    placeBone(l.a, start, joint, l.upper);
    placeBone(l.b, joint, end, l.lower);
    const tipAngle = l.leg ? target[2] : angle(joint, end);
    setTransform(l.tip, translate(end) + ' rotate(' + fmt(tipAngle) + ')');
    if (name === 'frontArm') {
      const open = fighter.action === 'destructive';
      if (l.tip._open !== open) {
        l.tip.firstElementChild.setAttribute('d', open ? palmPath : fistPath);
        l.tip._open = open;
      }
    }
  }
}
