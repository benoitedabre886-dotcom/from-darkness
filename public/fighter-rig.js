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
function capsulePath(a, b, radiusA, radiusB = radiusA) {
  const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy);
  if (length < .001) return `M${fmt(a[0] - radiusA)} ${fmt(a[1])}a${fmt(radiusA)} ${fmt(radiusA)} 0 1 0 ${fmt(radiusA * 2)} 0a${fmt(radiusA)} ${fmt(radiusA)} 0 1 0 ${fmt(-radiusA * 2)} 0Z`;
  const nx = -dy / length, ny = dx / length;
  const p = (center, sign, radius) => [center[0] + nx * radius * sign, center[1] + ny * radius * sign];
  const p1 = p(a, 1, radiusA), p2 = p(b, 1, radiusB);
  const p3 = p(b, -1, radiusB), p4 = p(a, -1, radiusA);
  return `M${fmt(p1[0])} ${fmt(p1[1])}L${fmt(p2[0])} ${fmt(p2[1])}A${fmt(radiusB)} ${fmt(radiusB)} 0 0 1 ${fmt(p3[0])} ${fmt(p3[1])}L${fmt(p4[0])} ${fmt(p4[1])}A${fmt(radiusA)} ${fmt(radiusA)} 0 0 1 ${fmt(p1[0])} ${fmt(p1[1])}Z`;
}
function continuousBodyPath(bones, role) {
  const boss = role === 'boss';
  // One un-stroked compound silhouette is the only visible torso/limb surface.
  // The enlarged torso and tapered limb roots deliberately overlap so the
  // silhouette has shoulder, hip and neck transitions rather than pin joints.
  const torsoTop = bones.torso.b, torsoBase = bones.torso.a;
  const d = [capsulePath(torsoBase, torsoTop, boss ? 37 : 27, boss ? 29 : 21)];
  const radii = boss
    ? { UpperArm: 21, Forearm: 17, Hand: 12, Thigh: 25, Shin: 17, Foot: 12 }
    : { UpperArm: 14, Forearm: 11, Hand: 8, Thigh: 17, Shin: 12, Foot: 8 };
  for (const side of ['back', 'front']) {
    const arm = bones[side + 'UpperArm'];
    const thigh = bones[side + 'Thigh'];
    const shoulderRadius = boss ? 25 : 18;
    const hipRadius = boss ? 26 : 19;
    d.push(capsulePath(torsoTop, arm.a, shoulderRadius, radii.UpperArm * 1.12));
    d.push(capsulePath(torsoBase, thigh.a, hipRadius, radii.Thigh * 1.12));
    for (const part of ['Thigh', 'Shin', 'Foot', 'UpperArm', 'Forearm', 'Hand']) {
      const bone = bones[side + part], radius = radii[part];
      d.push(capsulePath(bone.a, bone.b, radius * 1.16, radius * .96));
    }
  }
  // A short, tapered neck joins the torso to the separately detailed head.
  d.push(capsulePath(torsoTop, bones.head.a, boss ? 17 : 12, boss ? 13 : 9));
  return d.join('');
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
  const root = element('g', { id: role + '-sprite', fill: role === 'hero' ? '#171927' : '#38232d',
    stroke: role === 'hero' ? '#49657c' : '#9a6269', 'stroke-width': 1.4, 'stroke-linejoin': 'round' });
  const shapes = {};
  let mantle = null, ribbons = null;
  if (role === 'hero') {
    mantle = element('g', { fill: '#18243a', stroke: '#4a718d' });
    mantle.append(element('path', {
      d: 'M53 -14 Q43 -26 21 -26 Q0 -28 -19 -37 L-60 -49 Q-54 -31 -49 -25 L-58 -29 Q-44 -12 -29 0 L-62 20 Q-33 23 -8 14 Q9 14 35 14 L52 12Z'
    }));
    mantle.append(element('path', {
      d: 'M4 -14 Q-23 -19 -62 -29 L-67 15 Q-37 23 2 15Z',
      fill: '#182c40', stroke: '#3c627d'
    }));
    mantle.append(element('path', {
      d: 'M-59 -25 Q-56 -3 -64 13 M-50 -23 Q-43 -3 -51 17',
      fill: 'none', stroke: '#365b70', 'stroke-width': 1
    }));
    root.append(mantle);
  }
  for (const side of ['front', 'back']) {
    for (const [part, length, a, b] of [
      ['Thigh', LENGTHS.thigh, role === 'boss' ? 19 : 11, role === 'boss' ? 13 : 8],
      ['Shin', LENGTHS.shin, role === 'boss' ? 13 : 8, role === 'boss' ? 8 : 6],
      ['Foot', LENGTHS.foot, 6, 4],
      ['UpperArm', LENGTHS.upperArm, role === 'boss' ? 18 : 9, 7],
      ['Forearm', LENGTHS.forearm, role === 'boss' ? 11 : 8, 6],
      ['Hand', LENGTHS.hand, 7, 6]
    ]) {
      const d = part === 'Thigh'
        ? (role === 'boss'
          ? 'M-8 -17 Q5 -24 19 -18 Q35 -15 43 -7 Q51 1 40 12 Q26 21 8 20 Q-10 16 -8 -17Z'
          : 'M-5 -10 Q10 -14 24 -10 Q35 -8 42 -6 Q47 0 40 8 Q25 12 11 12 Q-8 10 -5 -10Z')
        : part === 'Shin'
          ? (role === 'boss'
            ? 'M-7 -10 Q5 -18 17 -15 Q31 -10 42 -5 Q48 2 38 9 Q24 12 12 16 Q-5 14 -7 -10Z'
            : segment(length, a, b))
        : role === 'boss' && part === 'Hand'
        ? 'M-8 -8 Q0 -13 9 -8 L17 -5 24 -1 15 2 23 7 12 6 16 12 4 10 -8 5Z'
        : part === 'Foot'
          ? (role === 'boss'
            ? 'M-9 -7 Q-2 -13 8 -8 L16 -7 23 -10 22 -3 27 0 21 3 25 8 16 8 Q4 13 -8 8 Q-13 1 -9 -7Z'
            : 'M-6 -6 Q0 -10 7 -7 L14 -3 Q22 -2 23 3 L23 7 8 8 -7 8 Q-10 1 -6 -6Z')
        : segment(length, a, b);
      if (role === 'hero' && ['Shin', 'Foot'].includes(part)) {
        const boot = element('g');
        boot.append(element('path', { d, fill: '#223348', stroke: '#54768b' }));
        if (part === 'Shin') {
          boot.append(element('path', { d: 'M-3 -9 Q7 -12 13 -8 L16 7 Q5 10 -3 8Z',
            fill: '#304c61', stroke: '#6894a8' }));
          boot.append(element('path', { d: 'M15 -7 L20 -7 22 7 17 8Z M32 -6 L36 -6 38 6 34 7Z',
            fill: '#a06345', stroke: '#c0895a', 'stroke-width': 1 }));
        } else {
          boot.append(element('path', { d: 'M-7 4 Q5 6 22 3 L23 7 8 8 -7 8Z',
            fill: '#151d2a', stroke: '#596779' }));
          boot.append(element('path', { d: 'M-2 -7 L4 -7 9 0 4 2Z',
            fill: '#38566a', stroke: '#6993a4', 'stroke-width': 1 }));
        }
        shapes[side + part] = boot;
      } else if (role === 'boss' && part === 'Foot') {
        const foot = element('g');
        foot.append(element('path', { d, fill: '#38212b', stroke: '#96515a' }));
        foot.append(element('path', { d: 'M12 -8 Q23 -15 33 -8 Q24 -8 19 -3 L12 -2Z M17 -2 Q31 -4 37 3 Q28 0 20 5 L14 2Z M13 4 Q24 3 32 12 Q23 8 17 10 L10 7Z',
          fill: '#806e64', stroke: '#ad8274', 'stroke-width': 1 }));
        foot.append(element('path', { d: 'M-5 -5 Q2 -8 9 -4 M-4 1 Q3 -2 9 1',
          fill: 'none', stroke: '#a23e4b', 'stroke-width': 1.3 }));
        shapes[side + part] = foot;
      } else if (role === 'boss' && part === 'UpperArm') {
        const shoulder = element('g');
        shoulder.append(element('path', { d }));
        shoulder.append(element('path', {
          d: 'M-7 -12 L-3 -27 3 -16 10 -24 13 -13 23 -17 22 -7 Q15 9 0 13 L-8 5Z',
          fill: '#36212c', stroke: '#99505c'
        }));
        shoulder.append(element('path', { d: 'M0 -11 L7 -6 5 0 14 4',
          fill: 'none', stroke: '#dc4356', 'stroke-width': 1.5 }));
        shapes[side + part] = shoulder;
      } else if (role === 'hero' && ['UpperArm', 'Forearm'].includes(part)) {
        const armor = element('g');
        armor.append(element('path', { d: part === 'UpperArm'
          ? 'M-5 -9 Q5 -13 13 -10 Q22 -8 30 -6 Q36 0 29 7 Q17 10 8 9 Q-7 9 -5 -9Z' : d,
          ...(part === 'UpperArm' ? { fill: '#986c53', stroke: '#b88a70' } : {}) }));
        if (part === 'UpperArm') {
          armor.append(element('path', { d: 'M-5 -11 Q8 -15 18 -9 L22 8 Q9 13 -4 10Z',
            fill: '#613d38', stroke: '#a66a50' }));
          armor.append(element('path', { d: 'M1 -10 L5 -11 8 10 4 11Z M12 -10 L16 -8 19 8 15 10Z',
            fill: '#362c30', stroke: '#815a46', 'stroke-width': 1 }));
        } else {
          armor.append(element('path', { d: 'M6 -8 Q15 -9 23 -6 L23 6 Q13 9 6 8Z',
            fill: '#203d4e', stroke: '#47758b' }));
        }
        shapes[side + part] = armor;
      } else shapes[side + part] = element('path', { d });
    }
  }
  if (role === 'boss') {
    const torso = element('g');
    // Raw creature anatomy: a sloped neck, heavy rib cage and belly folds.
    torso.append(element('path', {
      d: 'M-13 -18 Q-4 -25 11 -22 Q24 -29 39 -22 Q54 -18 60 -5 Q66 10 53 22 Q40 29 22 20 Q5 26 -12 15 Q-20 1 -13 -18Z',
      fill: '#493039', stroke: '#9a6269', 'stroke-width': 1.5
    }));
    torso.append(element('path', { d: 'M-4 -12 Q8 -18 20 -12 M-8 -3 Q8 -9 23 -3 M-5 7 Q10 1 25 8',
      fill: 'none', stroke: '#70434e', 'stroke-width': 2 }));
    torso.append(element('path', { d: 'M26 -17 Q36 -10 43 0 L36 17',
      fill: 'none', stroke: '#a16a6b', 'stroke-width': 1.4 }));
    shapes.torso = torso;
  } else {
    const torso = element('g');
    torso.append(element('path', { d: 'M-6 -15 Q11 -15 24 -13 Q40 -22 51 -23 Q60 -11 55 0 Q60 11 51 23 Q38 22 24 13 Q9 15 -6 15 Q-13 0 -6 -15Z' }));
    torso.append(element('path', { d: 'M4 -15 Q7 0 4 15 L10 15 Q13 0 10 -15Z',
      fill: '#315977', stroke: '#609bbb', 'stroke-width': 1 }));
    torso.append(element('path', { d: 'M17 -9 L30 -12 43 -6 48 0 38 8 26 10 17 4Z',
      fill: '#1d4050', stroke: '#32798a' }));
    torso.append(element('path', { d: 'M21 -5 L30 -7 38 -2 31 3 22 2 M26 -2 L31 -4 34 -1',
      fill: 'none', stroke: '#47b3bb', 'stroke-width': 1.2 }));
    shapes.torso = torso;
  }
  const head = element('g');
  if (role === 'boss') {
    head.append(element('path', { d: 'M-19 -7 L-13 -17 Q-2 -21 7 -13 L15 -19 13 -9 30 -6 23 2 18 7 14 15 3 17 -5 12 -14 9Z',
      fill: '#493039', stroke: '#a16a6b', 'stroke-width': 1.5 }));
    head.append(element('path', { d: 'M9 -10 L26 -7 35 -1 24 4 13 1Z', fill: '#76505a', stroke: '#a16a6b' }));
    head.append(element('path', { d: 'M11 7 L18 9 15 13 7 12Z', fill: '#ff4356', stroke: 'none' }));
    head.append(element('path', { d: 'M-8 11 L-3 18 0 11 4 17 8 9', fill: 'none', stroke: '#d0a08c', 'stroke-width': 1.5 }));
    head.append(element('path', { d: 'M-10 -14 Q-18 -28 -13 -37 Q-4 -29 -3 -17 M7 -14 Q15 -28 25 -30 Q22 -16 15 -9',
      fill: '#806e64', stroke: '#b08b7c', 'stroke-width': 1.5 }));
  } else {
    ribbons = element('g', { fill: '#ad5036', stroke: '#d77a50', 'stroke-width': 1 });
    ribbons.append(element('path', { d: 'M9 -9 Q7 -23 15 -36 L21 -49 Q10 -46 4 -36 Q-1 -24 3 -10Z' }));
    ribbons.append(element('path', { d: 'M5 -10 Q0 -26 -8 -35 L-12 -47 Q-16 -35 -10 -27 L-2 -9Z' }));
    head.append(ribbons);
    head.append(element('path', { d: 'M-14 -8 Q-13 -15 0 -14 L12 -9 13 5 8 12 -3 14 -12 7Z',
      fill: '#222a34', stroke: '#65717a' }));
    head.append(element('path', { d: 'M8 5 L10 10 4 16 -7 13 -15 6 -9 0Z',
      fill: '#23596a', stroke: '#397f90' }));
    head.append(element('path', { d: 'M4 9 L0 13 -3 11Z', fill: '#66e7ff', stroke: 'none' }));
    // A broad, slanted conical hat, with a warm band beneath the crown.
    head.append(element('path', { d: 'M8 -19 Q16 -12 25 -4 Q27 0 22 7 L8 17 5 -17Z',
      fill: '#272332', stroke: '#665467' }));
    head.append(element('path', { d: 'M10 -20 Q8 -2 12 11 L9 15 Q5 -1 7 -18Z',
      fill: '#b65c3e', stroke: '#d37a50' }));
    head.append(element('path', { d: 'M6 -29 Q10 -13 10 3 L5 27 Q2 18 3 3 Q1 -14 6 -29Z',
      fill: '#1c2735', stroke: '#547387' }));
  }
  shapes.head = head;
  // The fallback uses one un-stroked compound silhouette for torso and limbs.
  // Overlapping capsule contours therefore read as one body, not assembled rods.
  const bodyPath = element('path', { fill: role === 'hero' ? '#171927' : '#38232d', stroke: 'none' });
  root.append(bodyPath);
  for (const name of ['backThigh', 'backShin', 'backFoot', 'backUpperArm', 'backForearm', 'backHand',
    'frontThigh', 'frontShin', 'frontFoot', 'torso', 'frontUpperArm', 'frontForearm', 'frontHand', 'head']) {
    if (name !== 'head') shapes[name].setAttribute('visibility', 'hidden');
    root.append(shapes[name]);
  }
  return { root, shapes, role, mantle, ribbons, bodyPath };
}

export function renderFighterRig(rig, fighter, motion) {
  const bones = skeletonFor(fighter, { ...motion, role: rig.role });
  rig.bodyPath.setAttribute('d', continuousBodyPath(bones, rig.role));
  // Keep the SVG fallback alive with the same character-specific secondary
  // motion as the 3D renderer, without altering any articulated joint pose.
  const time = motion.reduced ? 0 : (motion.breath || 0);
  const bob = rig.role === 'hero' ? Math.sin(time * 2.8) * 1.1 : Math.sin(time * 1.45) * .35;
  transform(rig.root, 'translate(0 ' + fmt(bob) + ')');
  if (rig.mantle) {
    const sway = (motion.breath || 0) * 1.5 +
      Math.sin(motion.gait || 0) * (motion.walkWeight || 0) * 3 +
      (fighter.action && !motion.reduced ? Math.sin(Math.PI * (motion.progress || 0)) * 3 : 0);
    transform(rig.mantle, boneTransform(bones.torso) + ' rotate(' + fmt(sway) + ' 48 -10)');
    for (const side of ['front', 'back']) {
      const hand = rig.shapes[side + 'Hand'];
      const open = fighter.action === 'destructive' || Boolean(motion.guard > .5);
      if (hand._open !== open) {
        hand.setAttribute('d', open ? OPEN_HAND :
          'M-5 -5 Q0 -9 5 -8 L10 -8 Q14 -8 15 -4 L15 3 Q14 8 9 8 L2 7 -5 4Z M3 0 Q7 -3 11 -1');
        hand._open = open;
      }
    }
  }
  if (rig.ribbons) {
    const flutter = (motion.breath || 0) * 4 + Math.sin(motion.gait || 0) * (motion.walkWeight || 0) * 7 +
      (fighter.action && !motion.reduced ? Math.sin((motion.progress || 0) * Math.PI * 2) * 6 : 0);
    transform(rig.ribbons, 'rotate(' + fmt(flutter) + ' 4 -10)');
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
