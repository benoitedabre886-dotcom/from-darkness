import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePose, solveLimb, sampleTrack, walkFoot, hitRecoil, stomachRecoil, createFighterRig } from './public/fighter-rig.js';

test('two bone joints retain their lengths for vertical and unreachable targets', () => {
  for (const target of [[0, 60], [100, 0], [0, 0], [-30, 25]]) {
    const { joint, end } = solveLimb([0, 0], target, [20, 10], 32, 30);
    assert.ok(Math.abs(Math.hypot(...joint) - 32) < .001);
    assert.ok(Math.abs(Math.hypot(end[0]-joint[0], end[1]-joint[1]) - 30) < .001);
  }
});

test('combat poses shift the body and extend the striking limb', () => {
  const idle = calculatePose({}, {});
  const punch = calculatePose({ action: 'punch' }, { progress: .45 });
  const kick = calculatePose({ action: 'kick' }, { progress: .45 });
  const guard = calculatePose({}, { guard: 1 });
  const crouch = calculatePose({}, { crouch: 1 });
  assert.ok(punch.root[0] > idle.root[0]);
  assert.ok(punch.frontHand[0] > idle.frontHand[0]);
  assert.ok(kick.frontFoot[1] < idle.frontFoot[1]);
  assert.ok(guard.frontHand[1] < idle.frontHand[1]);
  assert.ok(crouch.root[1] > idle.root[1]);
});

test('crouch and jump remain visible during strikes and blocks', () => {
  for (const [fighter, motion] of [
    [{ action: 'punch' }, { progress: .45 }],
    [{ action: 'kick' }, { progress: .45 }],
    [{}, { guard: 1 }]
  ]) {
    const standing = calculatePose(fighter, motion);
    const low = calculatePose(fighter, { ...motion, crouch: 1 });
    assert.equal(low.root[1], standing.root[1] + 22);
    assert.deepEqual(low.backFoot, standing.backFoot);
    const air = calculatePose({ ...fighter, y: 60 }, motion);
    assert.ok(air.backFoot[1] < standing.backFoot[1]);
  }
});

test('cubic tracks pass through authored poses', () => {
  const a = calculatePose({}, {});
  const b = { ...a, root: [10, 0] };
  assert.deepEqual(sampleTrack([[0, a], [.5, b], [1, a]], .5).root, b.root);
});

test('walking alternates planted steps and lifted swings', () => {
  const planted = walkFoot(Math.PI / 2);
  const swing = walkFoot(1.62 * Math.PI);
  assert.ok(planted[1] >= 185);
  assert.ok(swing[1] < planted[1] - 10);
  assert.deepEqual(walkFoot(0), walkFoot(2 * Math.PI));
  const idle = calculatePose({}, {});
  assert.ok(idle.frontFoot[0] - idle.backFoot[0] < 65);
});

test('face impacts snap the head back and settle into the stance', () => {
  const idle = calculatePose({}, {});
  const hit = calculatePose({}, { reaction: { age: 55, zone: 'face', direction: -1 } });
  const bodyHit = calculatePose({}, { reaction: { age: 55, zone: 'body', direction: -1 } });
  assert.ok(hit.head < bodyHit.head && bodyHit.head < idle.head);
  assert.equal(hitRecoil(380), 0);
  assert.deepEqual(calculatePose({}, { reaction: { age: 400, zone: 'face', direction: -1 } }), idle);
});

test('stomach impacts fold the torso and draw the hands down before recovery', () => {
  const idle = calculatePose({}, {});
  const hit = calculatePose({}, { reaction: { age: 80, zone: 'stomach', direction: -1 } });
  assert.ok(hit.lean > idle.lean + 20);
  assert.ok(hit.frontHand[1] > idle.frontHand[1]);
  assert.ok(hit.backHand[1] > idle.backHand[1]);
  assert.equal(stomachRecoil(480), 0);
  assert.deepEqual(calculatePose({}, { reaction: { age: 480, zone: 'stomach' } }), idle);
});

test('crouching kicks extend low and leg hits buckle the stance', () => {
  const fighter = { action: 'kick', y: 0 };
  const standing = calculatePose(fighter, { progress: .45, crouch: 0 });
  const low = calculatePose(fighter, { progress: .45, crouch: 1 });
  assert.ok(low.frontFoot[1] > low.root[1] + 140);
  assert.ok(low.frontFoot[1] > standing.frontFoot[1] + 40);
  const idle = calculatePose({}, {});
  const hit = calculatePose({}, { reaction: { age: 55, zone: 'leg', direction: -1 } });
  assert.ok(hit.root[1] > idle.root[1] + 10);
  assert.deepEqual(calculatePose({}, { reaction: { age: 400, zone: 'leg' } }), idle);
});

test('both fighters keep the rear forearm and fist in front of the torso', () => {
  class Node {
    children = [];
    setAttribute() {}
    append(...nodes) {
      for (const node of nodes) {
        if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1);
        node.parent = this;
        this.children.push(node);
      }
    }
  }
  const original = globalThis.document;
  globalThis.document = { createElementNS: () => new Node() };
  try {
    for (const role of ['hero', 'boss']) {
      const rig = createFighterRig(role);
      const order = rig.root.children;
      assert.ok(order.indexOf(rig.limbs.backArm.b) > order.indexOf(rig.body));
      assert.ok(order.indexOf(rig.limbs.backArm.tip) > order.indexOf(rig.body));
      const ready = calculatePose({}, {});
      assert.ok(ready.backHand[0] > 110);
      assert.ok(ready.frontHand[0] - ready.backHand[0] > 20);
    }
  } finally { globalThis.document = original; }
});
