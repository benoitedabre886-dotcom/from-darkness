import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoom, joinRoom, applyInput, advanceRoom, publicState, BLOCK_MS, BLOCK_RECOVERY_MS,
  HERO_CHARGE, WAVE_CAST_MS, WAVE_SPEED, SPECIAL_MS } from './game.js';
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
  input(room, 'hero', 'heavy', 1, 1000);
  advanceRoom(room, 33, 1350);
  assert.equal(room.hp.boss, 150);
  advanceRoom(room, 33, 1800);
  input(room, 'hero', 'heavy', 1, 1800);
  assert.equal(room.fighters.hero.action, null);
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
  assert.equal(hits[0].x, 422);
  assert.equal(hits[0].zone, 'face');
  assert.equal(hits[0].direction, 1);
  assert.ok(hits[0].y > 0 && hits[0].y < 309);
  advanceRoom(room, 33, 1900);
  assert.equal(publicState(room, hero.token, 1900).hits.length, 0);
});

test('Hero charges from actual regular damage and spends charge on the wave', () => {
  const { room } = pair();
  room.fighters.hero.x = 350;
  room.fighters.boss.x = 430;
  input(room, 'hero', 'special', 1, 1000);
  assert.equal(room.waves.length, 0);
  input(room, 'hero', 'heavy', 2, 1100);
  advanceRoom(room, 0, 1424);
  assert.equal(room.fighters.hero.charge, 150 - room.hp.boss);
  advanceRoom(room, 0, 1820);
  input(room, 'hero', 'heavy', 3, 1900);
  advanceRoom(room, 0, 2224);
  assert.equal(room.fighters.hero.charge, HERO_CHARGE);
  advanceRoom(room, 0, 2620);
  const hp = room.hp.boss;
  input(room, 'hero', 'special', 4, 2700);
  assert.equal(room.fighters.hero.charge, 0);
  advanceRoom(room, 0, 3000);
  assert.equal(room.hp.boss, hp - 25);
  assert.equal(room.fighters.hero.charge, 0);
});

test('wave crosses the arena, ignores jumping and can only be blocked', () => {
  for (const blocked of [false, true]) {
    const { room } = pair();
    room.fighters.hero.x = 85;
    room.fighters.boss.x = 715;
    room.fighters.boss.y = 100;
    room.fighters.hero.charge = HERO_CHARGE;
    room.shield = 25;
    input(room, 'hero', 'special', 1, 1000);
    const contact = 1000 + WAVE_CAST_MS + Math.ceil(630 / WAVE_SPEED * 1000);
    if (blocked) input(room, 'boss', 'block', 1, contact - 50);
    advanceRoom(room, 0, contact - 1);
    assert.equal(room.hp.boss, 150);
    advanceRoom(room, 0, contact);
    assert.equal(room.hp.boss, blocked ? 150 : 125);
    assert.equal(room.shield, 25);
    advanceRoom(room, 0, contact + 20);
    assert.equal(room.hp.boss, blocked ? 150 : 125);
  }
});

test('Boss Iron Ward retains its cooldown', () => {
  const { room } = pair();
  input(room, 'boss', 'special', 1, 1000);
  assert.equal(room.shield, 25);
  assert.equal(room.fighters.boss.cooldown, 1000 + SPECIAL_MS);
});

test('simultaneous knockout enters resolution then finishes', () => {
  const { room } = pair();
  room.hp = { hero: 1, boss: 1 };
  room.fighters.hero.x = 350;
  room.fighters.boss.x = 430;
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
    const a = await post('create', {});
    assert.equal(a.state.phase, 'lobby');
    const b = await post('join', { code: a.state.code });
    assert.equal(b.state.role, 'boss');
    assert.equal(b.state.phase, 'battle');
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
