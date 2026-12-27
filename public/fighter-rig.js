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

// Each shape lives in its bone's local coordinates, pointing along +X.
// Layering keeps the rear limbs behind the silhouette's torso.
export function createFighterRig(role) {
  const root = element('g', { id: role + '-sprite', fill: role === 'hero' ? '#171927' : '#241721',
    stroke: role === 'hero' ? '#49657c' : '#79505a', 'stroke-width': 1.4, 'stroke-linejoin': 'round' });
  const shapes = {};
  for (const side of ['front', 'back']) {
    for (const [part, length, a, b] of [
      ['Thigh', LENGTHS.thigh, role === 'boss' ? 15 : 11, 8],
      ['Shin', LENGTHS.shin, 8, 6],
      ['Foot', LENGTHS.foot, 6, 4],
      ['UpperArm', LENGTHS.upperArm, role === 'boss' ? 14 : 9, 7],
      ['Forearm', LENGTHS.forearm, 8, 6],
      ['Hand', LENGTHS.hand, 7, 6]
    ]) {
      const d = part === 'Foot'
        ? 'M-6 -5 Q0 -9 7 -5 L15 -2 Q22 0 23 4 Q20 7 10 7 L-6 7 Q-10 2 -6 -5Z'
        : segment(length, a, b);
      shapes[side + part] = element('path', { d });
    }
  }
  shapes.torso = element('path', { d: 'M-6 -15 Q11 -15 24 -13 Q40 -22 51 -23 Q60 -11 55 0 Q60 11 51 23 Q38 22 24 13 Q9 15 -6 15 Q-13 0 -6 -15Z' });
  const head = element('g');
  head.append(element('path', {
    d: 'M-13 -5 Q-11 -11 0 -11 Q12 -10 15 -2 Q16 4 9 8 L4 9 1 14 -3 9 -8 9 Q-13 5 -13 -5Z'
  }));
  shapes.head = head;
  for (const name of ['backThigh', 'backShin', 'backFoot', 'backUpperArm', 'backForearm', 'backHand',
    'frontThigh', 'frontShin', 'frontFoot', 'torso', 'frontUpperArm', 'frontForearm', 'frontHand', 'head']) {
    root.append(shapes[name]);
  }
  return { root, shapes, role };
}

export function renderFighterRig(rig, fighter, motion) {
  const bones = skeletonFor(fighter, motion);
  for (const [name, bone] of Object.entries(bones)) {
    if (name === 'head') {
      transform(rig.shapes.head, 'translate(' + bone.b.map(fmt).join(' ') + ') rotate(' + fmt(bone.angle) + ')');
    } else transform(rig.shapes[name], boneTransform(bone));
  }
  return bones;
}

// The visual trail samples the exact joint used by the simulation hitbox.
export function strikeTip(role, fighter, motion) {
  const bones = skeletonFor(fighter, motion);
  return bones[fighter.action === 'kick' ? 'frontFoot' : 'frontHand'].b;
}
