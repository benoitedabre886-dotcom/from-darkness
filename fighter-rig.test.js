import test from 'node:test';
import assert from 'node:assert/strict';
import { LENGTHS, IDLE, lerpAngle, sampleAngles, poseAngles, forwardKinematics,
  skeletonFor, activeHitbox, worldPoint, worldHitbox, bodyHitboxes, intersectHitboxes,
  closestSegments, STRIKE_START, STRIKE_END, landingWeight } from './public/skeleton.js';
import { createFighterRig, renderFighterRig, strikeTip } from './public/fighter-rig.js';

test('forward kinematics preserves every bone length', () => {
  for (const action of [null, 'punch', 'kick', 'slam', 'destructive']) {
    for (const crouch of [false, true]) for (const progress of [0, .22, .45, .62, 1]) {
      const bones = skeletonFor({ action, crouch }, { progress });
      for (const [name, bone] of Object.entries(bones)) {
        const type = name === 'torso' ? 'torso' : name === 'head' ? 'neck' :
          name.endsWith('UpperArm') ? 'upperArm' : name.endsWith('Forearm') ? 'forearm' :
          name.endsWith('Hand') ? 'hand' : name.endsWith('Thigh') ? 'thigh' :
          name.endsWith('Shin') ? 'shin' : 'foot';
        assert.ok(Math.abs(Math.hypot(bone.b[0] - bone.a[0], bone.b[1] - bone.a[1]) - LENGTHS[type]) < 1e-8);
      }
    }
  }
});

test('angle interpolation takes the short path and reaches authored poses', () => {
  assert.equal(lerpAngle(170, -170, .5), 180);
  const track = [[0, IDLE], [1, { ...IDLE, torso: 26, shift: 10 }]];
  assert.equal(sampleAngles(track, .5).torso, (IDLE.torso + 26) / 2);
  assert.equal(sampleAngles(track, .5).shift, 5);
  assert.deepEqual(sampleAngles(track, 1), track[1][1]);
});

test('keyframes carry velocity through intermediate poses without overshoot', () => {
  const track = [[0, IDLE], [.3, { ...IDLE, shift: 5 }], [1, { ...IDLE, shift: 10 }]];
  const at = t => sampleAngles(track, t).shift;
  assert.ok(at(.3) - at(.299) > .001);
  assert.ok(at(.301) - at(.3) > .001);
  for (let i = 0; i <= 100; i++) assert.ok(at(i / 100) >= 0 && at(i / 100) <= 10);
});

test('landing briefly compresses the stance and settles', () => {
  const weight = landingWeight(1000, 1040);
  assert.ok(weight > 0);
  assert.equal(landingWeight(1000, 1180), 0);
  assert.equal(landingWeight(1000, 990), 0);
  assert.ok(poseAngles({}, { landing: weight }).frontKnee > poseAngles({}, {}).frontKnee);
});

test('walking plants the supporting foot and preserves leg lengths', () => {
  for (const role of ['hero', 'boss']) {
    const at = cycle => skeletonFor({}, { role, walkWeight: 1, gait: cycle * Math.PI * 2 });
    const a = at(.1), b = at(.2);
    assert.ok(Math.abs(a.frontFoot.b[1] - 198) < .01);
    assert.ok(Math.abs(b.frontFoot.b[1] - 198) < .01);
    assert.ok(Math.abs((b.frontFoot.b[0] - a.frontFoot.b[0]) + (70 / .62) * .1) < .01);
    assert.ok(at(.8).frontFoot.b[1] < 190);
    for (let i = 0; i < 100; i++) for (const side of ['front', 'back']) {
      const bones = at(i / 100);
      for (const [part, length] of [['Thigh', 42], ['Shin', 41], ['Foot', 19]]) {
        const bone = bones[side + part];
        assert.ok(Math.abs(Math.hypot(bone.b[0] - bone.a[0], bone.b[1] - bone.a[1]) - length) < 1e-7);
      }
    }
  }
});

test('idle, walking, crouching, high kicks and punches have distinct poses', () => {
  const idle = poseAngles({}, {});
  assert.notDeepEqual(poseAngles({}, { breath: 1 }), idle);
  assert.notDeepEqual(poseAngles({}, { walkWeight: 1, gait: Math.PI / 2 }), idle);
  const kick = skeletonFor({ action: 'kick' }, { progress: .5 });
  const low = skeletonFor({ action: 'kick', crouch: true }, { progress: .5 });
  const punch = skeletonFor({ action: 'punch' }, { progress: .5 });
  assert.ok(kick.frontFoot.b[1] < low.frontFoot.b[1] - 40);
  assert.ok(punch.frontHand.b[0] > skeletonFor({}).frontHand.b[0] + 20);
  assert.ok(Math.abs(Math.max(kick.backFoot.b[1], kick.frontFoot.b[1]) - 198) < 1e-8);
});

test('ready stance keeps a wide base and both hands forward of the torso', () => {
  const bones = skeletonFor({});
  assert.ok(bones.frontFoot.b[0] - bones.backFoot.b[0] > 60);
  assert.ok(bones.frontHand.b[0] > bones.backHand.b[0] + 15);
  assert.ok(bones.backHand.b[0] > bones.torso.b[0] + 12);
  assert.ok(Math.abs(bones.frontFoot.b[1] - bones.backFoot.b[1]) < 5);
});

test('Hero ready stance uses a lower palm and a wider base', () => {
  const hero = skeletonFor({}, { role: 'hero' }), boss = skeletonFor({}, { role: 'boss' });
  assert.ok(hero.frontHand.b[1] > hero.backHand.b[1] + 10);
  assert.ok(hero.frontHand.b[0] > hero.backHand.b[0]);
  assert.ok(hero.frontFoot.b[0] - hero.backFoot.b[0] > boss.frontFoot.b[0] - boss.backFoot.b[0]);
});

test('Boss stands upright on a moderately wide base', () => {
  const boss = skeletonFor({}, { role: 'boss' }), crouch = skeletonFor({ crouch: true }, { role: 'boss' });
  const width = boss.frontFoot.b[0] - boss.backFoot.b[0];
  assert.ok(width > 35 && width < 70);
  assert.ok(boss.torso.a[1] < crouch.torso.a[1] - 10);
});

test('hitboxes follow the striking joint and only exist during strike frames', () => {
  for (const action of ['punch', 'kick']) {
    const fighter = { action }, bones = skeletonFor(fighter, { progress: .5 });
    assert.equal(activeHitbox(action, STRIKE_START - .01, bones), null);
    assert.equal(activeHitbox(action, STRIKE_END + .01, bones), null);
    const box = activeHitbox(action, .5, bones);
    const joint = bones[action === 'punch' ? 'frontHand' : 'frontFoot'];
    assert.deepEqual(box.a, joint.a);
    assert.deepEqual(box.b, joint.b);
    assert.deepEqual(strikeTip('hero', fighter, { progress: .5 }), joint.b);
  }
  assert.equal(activeHitbox('block', .5, {}), null);
});

test('world transforms mirror joints and capsule intersections handle crossings', () => {
  const p = [150, 100], a = { x: 300, y: 20, facing: 1 }, b = { ...a, facing: -1 };
  assert.ok(Math.abs(worldPoint(p, a, 'hero')[0] + worldPoint(p, b, 'hero')[0] - 600) < 1e-8);
  assert.equal(closestSegments([0, 0], [10, 10], [0, 10], [10, 0]).distance, 0);
  const target = { x: 430, y: 0, facing: -1 };
  const bodies = bodyHitboxes(forwardKinematics(IDLE), target, 'boss');
  const headCenter = worldPoint(forwardKinematics(IDLE).head.b, target, 'boss');
  const hit = intersectHitboxes({ a: headCenter, b: headCenter, radius: 5 }, bodies);
  assert.equal(hit.zone, 'face');
  assert.equal(intersectHitboxes({ a: [0, 0], b: [1, 1], radius: 1 }, bodies), null);
  const box = activeHitbox('punch', .5, skeletonFor({ action: 'punch' }, { progress: .5 }));
  assert.ok(worldHitbox(box, target, 'boss').radius > box.radius);
});

test('silhouette rendering creates and transforms every joint for both fighters', () => {
  class Node {
    attrs = {}; children = [];
    setAttribute(k, v) { this.attrs[k] = v; }
    append(...nodes) { this.children.push(...nodes); }
  }
  const original = globalThis.document;
  globalThis.document = { createElementNS: () => new Node() };
  try {
    for (const role of ['hero', 'boss']) {
      const rig = createFighterRig(role);
      const bones = renderFighterRig(rig, { action: 'kick' }, { progress: .5 });
      // The continuous silhouette is an additional root child; assert its presence
      // directly instead of relying on the old articulated-shape child count.
      assert.ok(rig.root.children.includes(rig.bodyPath));
      assert.ok(rig.bodyPath.attrs.d && rig.bodyPath.attrs.d.length > 0);
      assert.equal(rig.bodyPath.attrs.stroke, 'none');
      assert.equal(rig.shapes.torso.attrs.visibility, 'hidden');
      for (const name of Object.keys(bones).filter(name => name !== 'head'))
        assert.equal(rig.shapes[name].attrs.visibility, 'hidden');
      for (const name of Object.keys(bones)) assert.ok(rig.shapes[name].attrs.transform);
      assert.equal(rig.shapes.head.children.length, role === 'boss' ? 5 : 7);
      if (role === 'hero') {
        renderFighterRig(rig, {}, { breath: 1, gait: 1, walkWeight: 1 });
        assert.ok(rig.ribbons.attrs.transform);
      }
    }
  } finally { globalThis.document = original; }
});
