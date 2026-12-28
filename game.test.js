import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoom, joinRoom, applyInput, advanceRoom, publicState, BLOCK_MS, BLOCK_RECOVERY_MS,
  HERO_CHARGE, SPECIAL_CHARGE, WAVE_CAST_MS, SLAM_CAST_MS, WAVE_SPEED, WAVE_DODGE_HEIGHT } from './game.js';
import { makeServer } from './server.js';

function pair() {
  const room = createRoom('ABC123', 1000);
  const hero = joinRoom(room, 1000);
  const boss = joinRoom(room, 1000);
  return { room, hero, boss };
}
function input(room, role, move, id, now) {
  applyInput(room, role, { events: [{ id, move }] }, now);
}

test('shadow form is synchronized without changing fighter health', () => {
  const { room, hero, boss } = pair();
  applyInput(room, 'hero', { shadow: true, frame: 1 }, 1000);
  assert.equal(publicState(room, boss.token).fighters.hero.shadow, true);
  assert.equal(publicState(room, hero.token).hp.hero, 100);
  applyInput(room, 'hero', { shadow: false, frame: 2 }, 1100);
  assert.equal(publicState(room, boss.token).fighters.hero.shadow, false);
});

test('3D renderer and Three.js modules are served', async () => {
  const server = makeServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    for (const file of ['/arena-3d.js', '/vendor/three.module.js', '/vendor/three.core.js']) {
      const response = await fetch(base + file);
      assert.equal(response.status, 200, file);
      assert.match(response.headers.get('content-type'), /javascript/);
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('movement, jump, crouch and input timeout', () => {
  const { room } = pair();
  assert.equal(room.phase, 'battle');
  applyInput(room, 'hero', { axis: 1, events: [{ id: 1, move: 'jump' }] }, 1000);
  advanceRoom(room, 100, 1100);
  assert.ok(room.fighters.hero.x > 255);
  assert.ok(room.fighters.hero.y > 0);
  const x = room.fighters.hero.x;
  advanceRoom(room, 100, 1500);
  assert.equal(room.fighters.hero.x, x);
  room.fighters.hero.y = room.fighters.hero.vy = 0;
  applyInput(room, 'hero', { crouch: true }, 1500);
  assert.equal(room.fighters.hero.crouch, true);
});

test('block has a short contact window and cannot be chained during recovery', () => {
  const { room } = pair();
  room.fighters.hero.x = 350;
  room.fighters.boss.x = 430;
  input(room, 'hero', 'block', 1, 1000);
  input(room, 'hero', 'block', 2, 1300);
  assert.equal(room.fighters.hero.blockUntil, 1000 + BLOCK_MS);
  assert.equal(room.fighters.hero.blockRecoveryUntil, 1000 + BLOCK_RECOVERY_MS);
  input(room, 'boss', 'punch', 1, 1000);
  advanceRoom(room, 33, 1180);
  assert.equal(room.hp.hero, 100);
  advanceRoom(room, 33, 2200);
  input(room, 'boss', 'punch', 2, 2200);
  advanceRoom(room, 33, 2400);
  assert.ok(room.hp.hero < 100);
});

test('attacks require range and input events are only applied once', () => {
  const { room } = pair();
  input(room, 'hero', 'kick', 1, 1000);
  advanceRoom(room, 33, 1250);
  assert.equal(room.hp.boss, 150);
  advanceRoom(room, 33, 1800);
  input(room, 'hero', 'kick', 1, 1800);
  assert.equal(room.fighters.hero.action, null);
});

test('a target entering after the strike window is not hit', () => {
  const { room } = pair();
  room.fighters.hero.x = 350;
  room.fighters.boss.x = 600;
  input(room, 'hero', 'punch', 1, 1000);
  advanceRoom(room, 0, 1250);
  room.fighters.boss.x = 430;
  advanceRoom(room, 0, 1300);
  assert.equal(room.hp.boss, 150);
  assert.equal(room.hits.length, 0);
});

test('both fighters can strike from crouch and air and block in either stance', () => {
  for (const role of ['hero', 'boss']) {
    const other = role === 'hero' ? 'boss' : 'hero';
    for (const stance of ['crouch', 'air']) {
      for (const blocking of [false, true]) {
        const { room } = pair();
        const fighter = room.fighters[role], target = room.fighters[other];
        fighter.x = role === 'hero' ? 350 : 430;
        target.x = role === 'hero' ? 430 : 350;
        fighter.y = stance === 'air' ? 90 : 0;
        target.y = stance === 'air' ? 90 : 0;
        fighter.crouch = stance === 'crouch';
        applyInput(room, role, { crouch: fighter.crouch, events: [{ id: 1, move: 'punch' }] }, 1000);
        if (blocking) {
          applyInput(room, other, { crouch: stance === 'crouch', events: [{ id: 1, move: 'block' }] }, 1150);
        }
        advanceRoom(room, 0, 1200);
        assert.equal(fighter.crouch, stance === 'crouch');
        assert.equal(fighter.y, stance === 'air' ? 90 : 0);
        if (blocking) assert.equal(room.hp[other], other === 'hero' ? 100 : 150);
        else assert.ok(room.hp[other] < (other === 'hero' ? 100 : 150));
      }
    }
  }
});

test('late input frames do not reverse movement or replay actions', () => {
  const { room } = pair();
  applyInput(room, 'hero', { frame: 3, axis: 1, events: [{ id: 1, move: 'block' }] }, 1000);
  applyInput(room, 'hero', { frame: 2, axis: -1, events: [{ id: 2, move: 'jump' }] }, 1050);
  assert.equal(room.fighters.hero.axis, 1);
  assert.equal(room.fighters.hero.vy, 0);
  assert.equal(room.fighters.hero.ack, 1);
  applyInput(room, 'hero', { frame: 4, axis: 0, events: [{ id: 2, move: 'jump' }] }, 1100);
  assert.ok(room.fighters.hero.vy > 0);
});

test('landed hits carry contact coordinates and misses do not spark', () => {
  const { room, hero } = pair();
  room.fighters.hero.x = 350;
  room.fighters.boss.x = 430;
  input(room, 'hero', 'punch', 1, 1000);
  advanceRoom(room, 33, 1200);
  const hits = publicState(room, hero.token, 1200).hits;
  assert.equal(hits.length, 1);
  assert.ok(Math.abs(hits[0].x - 430) < 25);
  assert.ok(['face', 'chest'].includes(hits[0].zone));
  assert.equal(hits[0].direction, 1);
  assert.ok(hits[0].y > 0 && hits[0].y < 309);
  advanceRoom(room, 33, 1900);
  assert.equal(publicState(room, hero.token, 1900).hits.length, 0);
});

test('kicks and crouched punches report contact on the torso', () => {
  for (const [move, crouch] of [['kick', false], ['punch', true]]) {
    const { room, hero } = pair();
    room.fighters.hero.x = 350;
    room.fighters.boss.x = 430;
    applyInput(room, 'hero', { crouch, events: [{ id: 1, move }] }, 1000);
    advanceRoom(room, 0, 1300);
    const hit = publicState(room, hero.token, 1300).hits[0];
    assert.ok(['stomach', 'chest'].includes(hit.zone));
    assert.ok(hit.y > 140 && hit.y < 230);
  }
});

test('jumping kicks react at the actual contact height and can pass above a target', () => {
  for (const [height, zone] of [[0, 'chest'], [30, 'chest'], [45, 'face'], [60, 'face'], [105, null]]) {
    const { room, hero } = pair();
    room.fighters.hero.x = 350;
    room.fighters.hero.y = height;
    room.fighters.boss.x = 430;
    input(room, 'hero', 'kick', 1, 1000);
    advanceRoom(room, 0, 1300);
    const hit = publicState(room, hero.token, 1300).hits[0];
    assert.equal(hit?.zone || null, zone);
    if (hit) assert.ok(hit.y < 220);
  }
});

test('crouching kicks hit below the hips and trigger leg reactions', () => {
  for (const role of ['hero', 'boss']) {
    const other = role === 'hero' ? 'boss' : 'hero';
    for (const targetCrouched of [false, true]) {
      const { room } = pair();
      room.fighters[role].x = 350;
      room.fighters[other].x = 430;
      room.fighters[other].crouch = targetCrouched;
      applyInput(room, role, { crouch: true, events: [{ id: 1, move: 'kick' }] }, 1000);
      advanceRoom(room, 0, 1300);
      const hit = room.hits.at(-1);
      assert.equal(hit.target, other);
      assert.equal(hit.zone, 'leg');
      assert.ok(hit.y > 235 && hit.y < 310);
    }
  }
});

test('Hero charges from actual regular damage and spends charge on the wave', () => {
  const { room } = pair();
  room.fighters.hero.x = 350;
  room.fighters.boss.x = 430;
  input(room, 'hero', 'special', 1, 1000);
  assert.equal(room.waves.length, 0);
  for (let i = 0; i < 4 && room.fighters.hero.charge < HERO_CHARGE; i++) {
    const start = 1100 + i * 600;
    input(room, 'hero', 'kick', i + 2, start);
    advanceRoom(room, 0, start + 234);
    assert.equal(room.fighters.hero.charge, Math.min(HERO_CHARGE, 150 - room.hp.boss));
    advanceRoom(room, 0, start + 520);
  }
  assert.equal(room.fighters.hero.charge, HERO_CHARGE);
  const hp = room.hp.boss;
  input(room, 'hero', 'special', 6, 3500);
  assert.equal(room.fighters.hero.charge, 0);
  advanceRoom(room, 0, 3800);
  assert.equal(room.hp.boss, hp - 25);
  assert.equal(room.fighters.hero.charge, 0);
});

test('both waves cross the arena and only jumping dodges them', () => {
  for (const owner of ['hero', 'boss']) {
    const target = owner === 'hero' ? 'boss' : 'hero';
    for (const defense of ['none', 'block', 'jump']) {
      const { room, hero } = pair();
      room.fighters.hero.x = 85;
      room.fighters.boss.x = 715;
      const caster = room.fighters[owner], victim = room.fighters[target];
      caster.charge = SPECIAL_CHARGE;
      input(room, owner, 'special', 1, 1000);
      assert.equal(caster.charge, 0);
      const wave = publicState(room, hero.token, 1000).waves[0];
      assert.equal(wave.owner, owner);
      assert.equal(wave.at, 1000 + (owner === 'hero' ? WAVE_CAST_MS : SLAM_CAST_MS));
      const contact = wave.at + Math.ceil(Math.abs(victim.x - wave.x) / WAVE_SPEED * 1000);
      if (defense === 'block') input(room, target, 'block', 1, contact - 50);
      if (defense === 'jump') victim.y = WAVE_DODGE_HEIGHT;
      advanceRoom(room, 0, contact - 1);
      const hp = room.hp[target];
      advanceRoom(room, 0, contact);
      assert.equal(room.hp[target], hp - (defense === 'jump' ? 0 : 25));
      assert.equal(caster.charge, 0);
      advanceRoom(room, 0, contact + 20);
      assert.equal(room.hp[target], hp - (defense === 'jump' ? 0 : 25));
    }
  }
});

test('Boss charges Ground Slam with regular damage', () => {
  const { room } = pair();
  room.fighters.hero.x = 350;
  room.fighters.boss.x = 430;
  input(room, 'boss', 'special', 1, 1000);
  assert.equal(room.waves.length, 0);
  for (let i = 0; i < 4 && room.fighters.boss.charge < SPECIAL_CHARGE; i++) {
    const start = 1100 + i * 600;
    input(room, 'boss', 'kick', i + 2, start);
    advanceRoom(room, 0, start + 234);
    assert.equal(room.fighters.boss.charge, Math.min(SPECIAL_CHARGE, 100 - room.hp.hero));
    advanceRoom(room, 0, start + 520);
  }
  assert.equal(room.fighters.boss.charge, SPECIAL_CHARGE);
  input(room, 'boss', 'special', 6, 3500);
  assert.equal(room.fighters.boss.action, 'slam');
  assert.equal(room.fighters.boss.charge, 0);
});

test('simultaneous knockout enters resolution then finishes', () => {
  const { room } = pair();
  room.hp = { hero: 1, boss: 1 };
  room.fighters.hero.x = 350;
  room.fighters.boss.x = 440;
  input(room, 'hero', 'punch', 1, 1000);
  input(room, 'boss', 'punch', 1, 1000);
  advanceRoom(room, 33, 1200);
  assert.equal(room.winner, 'draw');
  assert.equal(room.phase, 'resolution');
  advanceRoom(room, 33, 3200);
  assert.equal(room.phase, 'finished');
});

test('two clients join and receive live input state', async () => {
  const server = makeServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  async function post(route, data) {
    const response = await fetch(base + '/api/' + route, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
    });
    return { status: response.status, ...await response.json() };
  }
  try {
    assert.equal((await fetch(base + '/health')).status, 200);
    assert.equal((await fetch(base + '/skeleton.js')).status, 200);
    const a = await post('create', {});
    assert.equal(a.state.phase, 'lobby');
    assert.equal((await post('room-roles', { code: a.state.code })).taken, 'hero');
    const occupiedHero = await post('join', { code: a.state.code, role: 'hero' });
    assert.equal(occupiedHero.status, 400);
    assert.match(occupiedHero.error, /Hero is already taken/);
    assert.equal((await post('state', { code: a.state.code, token: a.token })).state.phase, 'lobby');
    const b = await post('join', { code: a.state.code, role: 'boss' });
    assert.equal(b.state.role, 'boss');
    assert.equal(b.state.phase, 'battle');
    const bossCreator = await post('create', { role: 'boss' });
    assert.equal(bossCreator.state.role, 'boss');
    assert.equal((await post('room-roles', { code: bossCreator.state.code })).taken, 'boss');
    const occupiedBoss = await post('join', { code: bossCreator.state.code, role: 'boss' });
    assert.equal(occupiedBoss.status, 400);
    assert.match(occupiedBoss.error, /Boss is already taken/);
    const heroJoiner = await post('join', { code: bossCreator.state.code, role: 'hero' });
    assert.equal(heroJoiner.state.role, 'hero');
    assert.equal(heroJoiner.state.phase, 'battle');
    const bossFrame = await post('frame', { code: bossCreator.state.code, token: bossCreator.token,
      input: { events: [{ id: 1, move: 'block' }] } });
    assert.equal(bossFrame.state.fighters.boss.ack, 1);
    assert.ok(bossFrame.state.fighters.boss.blockUntil > bossFrame.state.serverTime);
    const frame = await post('frame', { code: a.state.code, token: a.token,
      input: { axis: 1, events: [{ id: 1, move: 'block' }] } });
    assert.equal(frame.state.fighters.hero.ack, 1);
    assert.ok(frame.state.fighters.hero.blockUntil > frame.state.serverTime);
    const other = await post('state', { code: a.state.code, token: b.token });
    assert.equal(other.state.fighters.hero.ack, 1);
    assert.equal((await post('state', { code: a.state.code, token: 'wrong' })).status, 403);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
