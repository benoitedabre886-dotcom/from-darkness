import { LENGTHS, skeletonFor } from './skeleton.js';

const NS = 'http://www.w3.org/2000/svg';
const fmt = n => Math.round(n * 100) / 100;
function element(tag, attrs = {}) {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}
function transform(node, value) {
  if (node._transform !== value) {
    node.setAttribute('transform', value);
    node._transform = value;
  }
}
function boneTransform(bone) {
  return 'translate(' + bone.a.map(fmt).join(' ') + ') rotate(' + fmt(bone.angle) + ')';
}
function segment(length, start, end) {
  return 'M-3 ' + -start + ' Q' + length * .35 + ' ' + (-start - 1) + ' ' + length + ' ' + -end +
    ' Q' + (length + end) + ' 0 ' + length + ' ' + end +
    ' Q' + length * .35 + ' ' + (start + 1) + ' -3 ' + start + ' Q-8 0 -3 ' + -start + 'Z';
}
const OPEN_HAND = 'M-5 -5 Q0 -8 5 -7 L9 -13 Q12 -15 12 -11 L10 -6 18 -8 Q21 -8 19 -5 L12 -2 21 -3 Q23 -2 21 0 L13 2 20 2 Q22 4 19 5 L12 6 16 7 Q17 9 13 9 L4 8 -5 5Z';

// Each shape lives in its bone's local coordinates, pointing along +X.
// Layering keeps the rear limbs behind the silhouette's torso.
export function createFighterRig(role) {
  const root = element('g', { id: role + '-sprite', fill: role === 'hero' ? '#171927' : '#241721',
    stroke: role === 'hero' ? '#49657c' : '#79505a', 'stroke-width': 1.4, 'stroke-linejoin': 'round' });
  const shapes = {};
  let mantle = null;
  if (role === 'hero') {
    mantle = element('g', { fill: '#18243a', stroke: '#4a718d' });
    mantle.append(element('path', {
      d: 'M53 -14 Q43 -26 21 -26 Q0 -28 -19 -37 L-49 -48 Q-43 -33 -34 -25 L-43 -27 Q-25 -10 -10 0 Q9 14 35 14 L52 12Z'
    }));
    root.append(mantle);
  }
  for (const side of ['front', 'back']) {
    for (const [part, length, a, b] of [
      ['Thigh', LENGTHS.thigh, role === 'boss' ? 17 : 11, role === 'boss' ? 11 : 8],
      ['Shin', LENGTHS.shin, role === 'boss' ? 11 : 8, 6],
      ['Foot', LENGTHS.foot, 6, 4],
      ['UpperArm', LENGTHS.upperArm, role === 'boss' ? 18 : 9, 7],
      ['Forearm', LENGTHS.forearm, role === 'boss' ? 11 : 8, 6],
      ['Hand', LENGTHS.hand, 7, 6]
    ]) {
      const d = role === 'boss' && part === 'Hand'
        ? 'M-6 -7 Q1 -11 8 -7 L16 -4 20 0 12 0 19 5 11 4 15 9 4 8 -6 5Z'
        : part === 'Foot'
        ? 'M-6 -5 Q0 -9 7 -5 L15 -2 Q22 0 23 4 Q20 7 10 7 L-6 7 Q-10 2 -6 -5Z'
        : segment(length, a, b);
      shapes[side + part] = element('path', { d });
    }
  }
  if (role === 'boss') {
    const torso = element('g');
    // Raised back plates and a broad, sloping shoulder silhouette.
    torso.append(element('path', {
      d: 'M-7 -16 Q5 -19 12 -20 L17 -31 20 -20 28 -22 34 -39 38 -24 45 -25 51 -42 55 -24 Q64 -12 57 2 Q60 17 50 27 Q36 26 22 16 Q7 20 -7 16 Q-15 0 -7 -16Z'
    }));
    shapes.torso = torso;
  } else {
    const torso = element('g');
    torso.append(element('path', { d: 'M-6 -15 Q11 -15 24 -13 Q40 -22 51 -23 Q60 -11 55 0 Q60 11 51 23 Q38 22 24 13 Q9 15 -6 15 Q-13 0 -6 -15Z' }));
    torso.append(element('path', { d: 'M4 -15 Q7 0 4 15 L10 15 Q13 0 10 -15Z',
      fill: '#315977', stroke: '#609bbb', 'stroke-width': 1 }));
    shapes.torso = torso;
  }
  const head = element('g');
  head.append(element('path', { d: role === 'boss'
    ? 'M-17 -8 L-12 -15 Q-3 -17 6 -12 L24 -22 17 -9 29 -13 15 1 Q17 9 9 13 L5 18 0 14 -5 17 -10 10 -16 7Z'
    : 'M-13 -5 Q-11 -11 0 -11 Q12 -10 15 -2 Q16 4 9 8 L4 9 1 14 -3 9 -8 9 Q-13 5 -13 -5Z' }));
  if (role === 'boss') {
    head.append(element('path', { d: 'M8 8 L2 11 6 6Z', fill: '#ff4356', stroke: 'none' }));
  } else {
    // A pointed hood and brim stay attached to the head joint.
    head.append(element('path', { d: 'M8 -11 Q17 -12 24 -18 L35 -23 Q31 -13 27 -5 Q24 3 12 9 L8 10Z',
      fill: '#1c2942', stroke: '#527f9e' }));
    head.append(element('path', { d: 'M6 -23 Q9 -8 10 4 L7 22 Q4 13 5 1 Q4 -12 6 -23Z',
      fill: '#243954', stroke: '#6398b8' }));
    head.append(element('path', { d: 'M5 8 L1 11 4 7Z', fill: '#65d7ff', stroke: 'none' }));
  }
  shapes.head = head;
  for (const name of ['backThigh', 'backShin', 'backFoot', 'backUpperArm', 'backForearm', 'backHand',
    'frontThigh', 'frontShin', 'frontFoot', 'torso', 'frontUpperArm', 'frontForearm', 'frontHand', 'head']) {
    root.append(shapes[name]);
  }
  return { root, shapes, role, mantle };
}

export function renderFighterRig(rig, fighter, motion) {
  const bones = skeletonFor(fighter, { ...motion, role: rig.role });
  if (rig.mantle) {
    transform(rig.mantle, boneTransform(bones.torso));
    for (const side of ['front', 'back']) {
      const hand = rig.shapes[side + 'Hand'];
      const open = fighter.action !== 'punch';
      if (hand._open !== open) {
        hand.setAttribute('d', open ? OPEN_HAND : segment(LENGTHS.hand, 7, 6));
        hand._open = open;
      }
    }
  }
  for (const [name, bone] of Object.entries(bones)) {
    if (name === 'head') {
      transform(rig.shapes.head, 'translate(' + bone.b.map(fmt).join(' ') + ') rotate(' + fmt(bone.angle) + ')');
    } else transform(rig.shapes[name], boneTransform(bone));
  }
  return bones;
}

// The visual trail samples the exact joint used by the simulation hitbox.
export function strikeTip(role, fighter, motion) {
  const bones = skeletonFor(fighter, { ...motion, role });
  return bones[fighter.action === 'kick' ? 'frontFoot' : 'frontHand'].b;
}
