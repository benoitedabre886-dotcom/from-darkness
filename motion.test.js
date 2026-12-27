import test from 'node:test';
import assert from 'node:assert/strict';
import { MotionClock, sampleFighter, attackEnvelope, createRig, updateRig, updateLocal, reactionFor, blockEnvelope, keyboardAxis } from './public/motion.js';

test('keyboard forward and backward follow either fighter facing', () => {
  for (const facing of [1, -1]) {
    assert.equal(keyboardAxis(true, false, facing), facing);
    assert.equal(keyboardAxis(false, true, facing), -facing);
    assert.equal(keyboardAxis(true, true, facing), 0);
  }
});

test('clock smooths jitter and adapts interpolation delay', () => {
  const clock = new MotionClock();
  clock.observe(1100, 1000, 1100);
  assert.equal(clock.now(1100), 1150);
  const initial = clock.delay;
  clock.observe(1300, 1100, 1400);
  assert.ok(clock.delay > initial);
  clock.reset();
  assert.equal(clock.now(1000), 1000);
});

test('remote interpolation blends positions without showing future actions early', () => {
  const snapshots = [
    { serverTime: 1000, fighters: { hero: { x: 100, y: 0, vy: 0, axis: 0, action: null } } },
    { serverTime: 1100, fighters: { hero: { x: 120, y: 10, vy: 100, axis: 1, action: 'kick' } } }
  ];
  const middle = sampleFighter(snapshots, 'hero', 1050);
  assert.equal(middle.x, 110);
  assert.equal(middle.y, 5);
  assert.equal(middle.action, null);
  assert.equal(sampleFighter(snapshots, 'hero', 1100).action, 'kick');
});

test('attack and stance transitions ease in and return to neutral', () => {
  assert.equal(attackEnvelope(0), 0);
  assert.ok(attackEnvelope(.22) < 0);
  assert.equal(attackEnvelope(.45), 1);
  assert.equal(attackEnvelope(1), 0);
  const rig = createRig();
  const crouch = updateRig(rig, { crouch: true, y: 0, axis: 1, blockStart: 980 }, 1000, 16);
  assert.ok(crouch.crouch > 0 && crouch.crouch < 1);
  assert.ok(crouch.guard > 0 && crouch.guard < 1);
  const standing = updateRig(rig, { crouch: false, y: 0, axis: 0 }, 2000, 16);
  assert.ok(standing.crouch < crouch.crouch);
});

test('block sweeps up quickly and returns to guard', () => {
  assert.equal(blockEnvelope(1000, 999), 0);
  assert.equal(blockEnvelope(1000, 1045), 1);
  assert.equal(blockEnvelope(1000, 1140), 1);
  assert.ok(blockEnvelope(1000, 1250) > 0 && blockEnvelope(1000, 1250) < 1);
  assert.equal(blockEnvelope(1000, 1380), 0);
});

test('local prediction moves immediately and corrects toward the server', () => {
  const f = { x: 300, y: 0, vy: 0, crouch: false };
  const first = updateLocal(null, f, { axis: 1 }, 1000, 1000, 16);
  const next = updateLocal(first, f, { axis: 1 }, 1020, 1000, 20);
  assert.ok(next.x > first.x);
});

test('walking follows rendered displacement and stops at the arena edge', () => {
  const rig = createRig(), fighter = { facing: 1, axis: 1 };
  updateRig(rig, fighter, 0, 16, false, { x: 100, scale: 1 });
  const moving = updateRig(rig, fighter, 16, 16, false, { x: 104, scale: 1 });
  assert.ok(moving.gait > 0 && moving.walkWeight > 0);
  const stopped = updateRig(rig, fighter, 32, 16, false, { x: 104, scale: 1 });
  assert.equal(stopped.gait, moving.gait);
  assert.ok(stopped.walkWeight < moving.walkWeight);
  const backward = updateRig(rig, fighter, 48, 16, false, { x: 100, scale: 1 });
  assert.ok(Math.abs(backward.gait) < .001);
});

test('reactions follow the target and render clock', () => {
  const hits = [{ target: 'hero', at: 1000, zone: 'face', direction: -1 }];
  assert.deepEqual(reactionFor(hits, 'hero', 1050, 1), { age: 50, zone: 'face', direction: -1 });
  assert.equal(reactionFor(hits, 'boss', 1050, -1), null);
  assert.equal(reactionFor(hits, 'hero', 990, 1), null);
  assert.equal(reactionFor(hits, 'hero', 1400, 1), null);
});
