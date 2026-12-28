import { clamp, MotionClock, sampleFighter, createRig, updateRig, updateLocal, reactionFor, keyboardAxis } from './motion.js';
import { createFighterRig, renderFighterRig, strikeTip } from './fighter-rig.js';

const $ = id => document.getElementById(id);
const ns = 'http://www.w3.org/2000/svg';
const icon = name => {
  const paths = {
    punch: 'M5 12l4-4 3 2 3-4 4 3-1 7-6 4-6-4zM9 8l2 4m2-5 2 4',
    defend: 'M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11zM9 12l2 2 4-5',
    special: 'm13 2-8 12h7l-1 8 9-13h-7z'
  };
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
};
for (const [id, name] of [['attack-icon','punch'], ['defend-icon','defend'], ['special-icon','special']]) {
  $(id).innerHTML = icon(name);
}

const homeControls = $('controls').innerHTML;
let session = null, state = null, phaseKey = '', generation = 0;
let snapshots = [], events = [], sequence = 0, frameSequence = 0, inFlight = 0, busy = false;
let lastSuccess = 0, lastLobbyPoll = 0;
let joyX = 0, joyY = 0, joyPointer = null, keys = new Set(), errorTimer;
let lastConnectionError = false;
let arena3d = null, shadowMode = null;
let joinAvailability = null, lookupVersion = 0;
let selectedRole = null, pendingFighterAction = null;
const clock = new MotionClock();
const rigs = { hero: createRig(), boss: createRig() };
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let localTrack = null, lastFrame = 0, lastHitId = 0, lastHudSecond = -1;
const sparks = [], sparkNodes = [];
const attributes = new WeakMap();
function attr(node, name, value) {
  let cache = attributes.get(node);
  if (!cache) { cache = {}; attributes.set(node, cache); }
  if (cache[name] !== value) { node.setAttribute(name, value); cache[name] = value; }
}
function text(node, value) { if (node.textContent !== value) node.textContent = value; }
const roleNames = { hero: 'Hero', boss: 'Boss' };

function showError(message) {
  $('error').textContent = message;
  $('error').hidden = !message;
  clearTimeout(errorTimer);
  if (message) errorTimer = setTimeout(() => { $('error').hidden = true; }, 6000);
}
async function api(route, data) {
  const response = await fetch('/api/' + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data), signal: AbortSignal.timeout(5000)
  });
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error || 'Connection failed.');
    error.status = response.status;
    throw error;
  }
  return result;
}
function saveSession(value) {
  session = value;
  if (value) sessionStorage.setItem('shadow-circuit-session', JSON.stringify(value));
  else sessionStorage.removeItem('shadow-circuit-session');
}
function resetInput() {
  keys.clear(); joyX = joyY = 0; joyPointer = null;
  $('joy-knob').style.transform = 'translate(0px, 0px)';
}
function leaveRoom() {
  generation++; saveSession(null); state = null; phaseKey = ''; shadowMode = null;
    $('shadow-button').setAttribute('aria-pressed', 'false');
  snapshots = []; events = []; sequence = 0; resetInput();
  clock.reset(); localTrack = null; lastHitId = 0; sparks.length = 0; frameSequence = 0;
  updateHud(null);
  renderPhase(); showError('');
}
function applyState(next, sentAt = Date.now()) {
  const receivedAt = Date.now();
  if (state && next.serverTime < state.serverTime) return;
  clock.observe(next.serverTime, sentAt, receivedAt);
  state = next;
    if (shadowMode === null) {
      shadowMode = Boolean(next.fighters[next.role].shadow);
      $('shadow-button').setAttribute('aria-pressed', String(shadowMode));
    }
  if (!snapshots.length || next.serverTime > snapshots.at(-1).serverTime) {
    snapshots.push(next);
    if (snapshots.length > 40) snapshots.shift();
  }
  for (const hit of next.hits || []) {
    if (hit.id <= lastHitId) continue;
    lastHitId = hit.id;
    if (clock.now(receivedAt) - hit.at < 500) {
      const visualDelay = hit.target === next.role ? clock.delay : 0;
      const wait = Math.max(0, hit.at + visualDelay - clock.now(receivedAt));
      sparks.push({ ...hit, start: performance.now() + wait });
      if (sparks.length > 8) sparks.shift();
    }
  }
  updateHud(next);
  const ack = next.fighters[next.role].ack;
  sequence = Math.max(sequence, ack);
  frameSequence = Math.max(frameSequence, next.fighters[next.role].frame || 0);
  events = events.filter(e => e.id > ack);
  lastConnectionError = false;
  $('sync-status')?.remove();
  document.querySelector('.sync-indicator').innerHTML = '<i></i> Live sync';
  renderPhase();
}
async function enterRoom(route, code) {
  if (busy) return;
  if (!selectedRole) {
    pendingFighterAction = () => enterRoom(route, code);
    $('fighter-dialog').showModal();
    return;
  }
  if (route === 'join' && joinAvailability?.code === code && joinAvailability.taken === selectedRole) {
    showRoleNotice();
    return;
  }
  busy = true; showError('');
  const role = selectedRole;
  $('controls').querySelectorAll('button,input,select').forEach(el => el.disabled = true);
  try {
    const result = await api(route, code ? { code, role } : { role });
    generation++; snapshots = []; events = []; sequence = 0; frameSequence = 0; phaseKey = '';
    clock.reset(); localTrack = null; lastHitId = 0; sparks.length = 0;
    saveSession({ code: result.state.code, token: result.token });
    applyState(result.state);
  } catch (error) { showError(error.message || 'Could not connect.'); }
  finally {
    busy = false;
    $('controls').querySelectorAll('button,input,select').forEach(el => el.disabled = false);
  }
}
function queue(move) {
  if (state?.phase !== 'battle') return;
  if (events.length < 16) events.push({ id: ++sequence, move });
}
function movement() {
  const backward = keys.has('KeyA') || keys.has('ArrowLeft');
  const forward = keys.has('KeyD') || keys.has('ArrowRight');
  const facing = state?.fighters[state.role]?.facing || 1;
  return { axis: Math.abs(joyX) > .15 ? joyX : keyboardAxis(forward, backward, facing),
    crouch: keys.has('KeyS') || keys.has('ArrowDown') || joyY > .55 };
}
async function sendFrame() {
  const version = generation, sent = Date.now(), live = state?.phase === 'battle';
  inFlight++;
  try {
    const result = await api(live ? 'frame' : 'state', live
      ? { ...session, input: { ...movement(), shadow: Boolean(shadowMode), frame: ++frameSequence, events: events.slice(0, 16) } } : session);
    if (version === generation) {
      lastSuccess = Math.max(lastSuccess, sent);
      applyState(result.state, sent);
    }
  } catch (error) {
    if (version === generation && sent >= lastSuccess) {
      if (error.status === 403 || error.status === 404) {
        leaveRoom(); showError(error.message);
      } else {
        lastConnectionError = true;
        document.querySelector('.sync-indicator').innerHTML = '<i style="background:#e66b51"></i> Reconnecting';
      }
    }
  } finally { inFlight--; }
}
function syncLoop() {
  const live = state?.phase === 'battle';
  const now = Date.now();
  if (session && !busy && inFlight < (live ? 5 : 1) && (live || now - lastLobbyPoll >= 1000)) {
    if (!live) lastLobbyPoll = now;
    sendFrame();
  }
  setTimeout(syncLoop, 50);
}

function renderPhase() {
  const phase = state?.phase || 'home';
  const key = phase + ':' + (state?.role || '') + ':' + (state?.winner || '');
  if (key === phaseKey) return;
  phaseKey = key;
  const playing = phase === 'battle' || phase === 'resolution';
  document.body.classList.toggle('in-game', playing);
  $('game-grid').classList.toggle('playing', playing);
  $('live-controls').hidden = phase !== 'battle';
  const controls = $('controls');
  if (!state) { controls.innerHTML = homeControls; updateFighterSelection(); return; }
  const role = roleNames[state.role];
  const kicker = `<div class="panel-kicker"><span class="kicker-mark"></span> ${role.toUpperCase()} · ${phase === 'lobby' ? 'LOBBY' : 'LIVE DUEL'}</div>`;
  if (phase === 'lobby') {
    controls.innerHTML = `${kicker}<h2>Waiting for ${role === 'Hero' ? 'Boss' : 'Hero'}</h2><p class="panel-copy">Share the room code to start the live duel.</p>
      <div class="room-code-display"><strong>${state.code}</strong><button class="copy-button" data-copy>Copy</button></div>
      <div class="status-pill"><i></i> Waiting for player 2</div><button class="text-button" data-leave>Leave room</button>`;
  } else if (playing) {
    $('special-button').innerHTML = state.role === 'hero' ? 'Destructive Death <kbd>I</kbd>' : 'Monstrous Ground Slam <kbd>I</kbd>';
    $('special-button').setAttribute('aria-label', state.role === 'hero' ? 'Destructive Death' : 'Monstrous Ground Slam');
    $('scene-status').textContent = phase === 'resolution' ? 'MATCH RESOLUTION' : 'LIVE BATTLE';
    $('round-badge').textContent = role.toUpperCase() + ' · PLAYER ' + (state.role === 'hero' ? '01' : '02');
    if (phase === 'resolution') resetInput();
  } else if (phase === 'finished') {
    const result = state.winner === 'draw' ? 'Draw' : state.winner === state.role ? 'Victory' : 'Defeat';
    controls.innerHTML = `${kicker}<h2>${result}</h2><p class="panel-copy">${state.winner === 'draw' ? 'Both fighters were knocked out.' : roleNames[state.winner] + ' wins the duel.'}</p>
      <button class="primary" data-leave>Back to lobby <span>→</span></button>`;
  }
}

const skeletons = {};
function prepareFighters() {
  for (const role of ['hero', 'boss']) {
    const rig = createFighterRig(role);
    $(role + '-sprite').replaceWith(rig.root);
    skeletons[role] = rig;
  }
}
function updateHud(next) {
  const hp = next?.hp || { hero: 100, boss: 150 };
  for (const [role, max] of [['hero',100], ['boss',150]]) {
    text($(role + '-hp'), hp[role] + ' / ' + max);
    $(role + '-bar').style.width = hp[role] / max * 100 + '%';
    $(role + '-track').setAttribute('aria-valuenow', hp[role]);
  }
  text($('scene-status'), next ? ({ lobby: 'WAITING FOR OPPONENT', battle: 'LIVE BATTLE',
    resolution: 'MATCH RESOLUTION', finished: 'MATCH COMPLETE' })[next.phase] : 'ARENA PREVIEW');
  if (!next) text($('round-badge'), 'STANDBY');
  else if (next.phase === 'finished') text($('round-badge'), 'FINAL');
  else if (next.phase === 'lobby') text($('round-badge'), 'LOBBY');
}

const num = n => Math.round(n * 10) / 10;
const rot = (angle, x, y) => 'rotate(' + num(angle) + ' ' + x + ' ' + y + ')';
const translate = (x, y) => 'translate(' + num(x) + ' ' + num(y) + ')';
function pose(role, f, motion) {
  renderFighterRig(skeletons[role], f, motion);
}

function prepareSparks() {
  for (let i = 0; i < 8; i++) {
    const g = document.createElementNS(ns, 'g');
    g.innerHTML = '<path d="M0 -11 2 -3 9 0 2 2 0 10 -2 2 -9 0 -2 -3Z" fill="#ffe5a4"/>' +
      '<path d="M-10 -5l-4 -3 M7 -7l4 -4 M8 5l5 3" fill="none" stroke="#ffad61" stroke-width="1.5" stroke-linecap="round"/>';
    g.setAttribute('visibility', 'hidden');
    $('hit-sparks').append(g); sparkNodes.push(g);
  }
}
const svgNode = (tag, attrs = {}) => {
  const node = document.createElementNS(ns, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
};
const trails = {};
for (const role of ['hero', 'boss']) {
  const color = role === 'hero' ? '#35baff' : '#ff344f';
  trails[role] = [18, 7, 2].map((width, i) => {
    const path = svgNode('path', { fill: 'none', stroke: i === 2 ? role === 'hero' ? '#e5f8ff' : '#ffe3e6' : color,
      'stroke-width': width, 'stroke-linecap': 'round', opacity: [0.16, 0.6, 0.95][i] });
    $(role + '-trail').append(path);
    return path;
  });
}
function drawTrail(role, fighter, motion) {
  const active = ['punch', 'kick'].includes(fighter.action);
  const p = motion.progress, visible = active && p > .15 && p < .92;
  attr($(role + '-trail'), 'visibility', visible ? 'visible' : 'hidden');
  if (!visible) return;
  const points = [];
  for (let i = 0; i <= 6; i++) {
    points.push(strikeTip(role, fighter, { ...motion, progress: Math.max(0, p - .22 + .22 * i / 6), reaction: null }));
  }
  const d = 'M' + points[0].map(num).join(' ') + points.slice(1).map(pt => ' L' + pt.map(num).join(' ')).join('');
  const fade = Math.min(1, (p - .15) / .12, (.92 - p) / .25);
  trails[role].forEach((node, i) => {
    attr(node, 'd', d);
    attr(node, 'opacity', [0.16, 0.6, 0.95][i] * fade);
  });
}
const waveGroup = $('energy-waves');
const waveEffects = {};
for (const role of ['hero', 'boss']) {
  const red = role === 'boss', color = red ? '#ff304c' : '#29b6ff';
  const group = svgNode('g', { visibility: 'hidden' });
  const ring = svgNode('ellipse', { fill: color, 'fill-opacity': '.08', stroke: color, 'stroke-width': 3 });
  group.append(ring);
  const cracks = svgNode('g');
  const shards = [];
  if (red) {
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6, dx = Math.cos(a) * 62, dy = Math.sin(a) * 15;
      const d = 'M0 0 L' + num(dx * .38) + ' ' + num(dy * .38) +
        ' l' + num(dx * .12 - 5) + ' ' + num(dy * .12 + 2) +
        ' L' + num(dx * .75) + ' ' + num(dy * .75 - 2) + ' ' + num(dx) + ' ' + num(dy);
      cracks.append(svgNode('path', { d, fill: 'none', stroke: '#421723', 'stroke-width': 4 }),
        svgNode('path', { d, fill: 'none', stroke: '#ff4d55', 'stroke-width': 1.5 }));
    }
    for (let i = 0; i < 9; i++) {
      const shard = svgNode('path', { d: 'M-5 2 L-2 -5 5 -2 7 3 0 5Z',
        fill: '#69404a', stroke: '#ff6a64', 'stroke-width': 1.3 });
      shards.push(shard); cracks.append(shard);
    }
  }
  group.append(cracks);
  const fronts = [-1, 1].map(() => {
    const paths = [20, 8, 2].map((width, i) => {
      const p = svgNode('path', { fill: 'none', stroke: i === 2 ? (red ? '#ffe0d9' : '#e7faff') : color,
        'stroke-width': width, 'stroke-linecap': 'round', opacity: [0.2, .7, 1][i] });
      group.append(p); return p;
    });
    const lightning = svgNode('path', { fill: 'none', stroke: '#ffb4a5', 'stroke-width': 2.5,
      'stroke-linejoin': 'round' });
    group.append(lightning);
    return { paths, lightning };
  });
  waveGroup.append(group);
  waveEffects[role] = { group, ring, cracks, shards, fronts };
}
function drawWaves(serverNow) {
  for (const role of ['hero', 'boss']) {
    const now = state?.role === role ? serverNow : serverNow - clock.delay;
    const wave = state?.waves?.find(w => w.owner === role && now >= w.at && now - w.at < 700);
    const { group, ring, cracks, shards, fronts } = waveEffects[role];
    attr(group, 'visibility', wave ? 'visible' : 'hidden');
    if (!wave) continue;
    const age = now - wave.at, r = Math.max(4, age * 1.2), red = role === 'boss';
    const height = red ? Math.min(50, 12 + r * .25) : Math.min(150, 18 + r * .42);
    attr(group, 'opacity', Math.min(1, (700 - age) / 100));
    attr(ring, 'cx', wave.x); attr(ring, 'cy', 309);
    attr(ring, 'rx', r); attr(ring, 'ry', Math.max(3, r * .075));
    if (red) {
      attr(cracks, 'transform', translate(wave.x, 309) + ' scale(' + num(Math.min(1, .2 + age / 70)) + ')');
      attr(cracks, 'opacity', Math.min(1, (700 - age) / 320));
      shards.forEach((node, i) => {
        const t = clamp(age / (360 + i * 15), 0, 1), a = i * 2.4;
        const x = Math.cos(a) * (12 + t * 45), y = Math.sin(a) * 9 - Math.sin(t * Math.PI) * (17 + i);
        attr(node, 'transform', translate(x, y) + ' rotate(' + num(t * (i % 2 ? 180 : -180)) + ')');
        attr(node, 'opacity', 1 - t);
      });
    }
    fronts.forEach((front, i) => {
      const dir = i ? 1 : -1, edge = wave.x + dir * r;
      front.paths.forEach((node, j) => {
        const x = edge - dir * j * 7;
        attr(node, 'd', 'M' + num(x - dir * 18) + ' 309 Q' + num(x + dir * 28) + ' ' +
          num(309 - height * .55) + ' ' + num(x - dir * 30) + ' ' + num(309 - height));
      });
      attr(front.lightning, 'visibility', red ? 'visible' : 'hidden');
      if (red) {
        const jitter = Math.floor(age / 55) % 3;
        attr(front.lightning, 'd', 'M' + num(edge - dir * 40) + ' 309 l' + num(dir * 15) + ' -10 ' +
          num(-dir * 9) + ' -8 ' + num(dir * (18 + jitter * 3)) + ' -10 ' +
          num(-dir * 5) + ' -8 ' + num(dir * 12) + ' -8');
      }
    });
  }
}
function drawSparks(time) {
  for (let i = sparks.length - 1; i >= 0; i--) {
    if (time - sparks[i].start >= 220) sparks.splice(i, 1);
  }
  sparkNodes.forEach((node, i) => {
    const spark = sparks[i];
    const visible = spark && time >= spark.start;
    attr(node, 'visibility', visible ? 'visible' : 'hidden');
    if (!visible) return;
    const p = clamp((time - spark.start) / 220, 0, 1);
    const scale = (.65 + .55 * (1 - Math.pow(1 - p, 3))) * (1 - p);
    attr(node, 'transform', translate(spark.x, spark.y) + ' rotate(' + (spark.id * 37 % 90) + ') scale(' + num(scale) + ')');
    attr(node, 'opacity', num(1 - p));
  });
}
function updateControlsHud(now) {
  if (!state) return;
  const fighter = state.fighters[state.role];
  const special = $('special-button');
  const hero = state.role === 'hero', charge = fighter.charge || 0;
  special.disabled = charge < 40;
  special.title = 'Charge by dealing regular damage';
  $('charge-display').hidden = false;
  $('charge-display').classList.toggle('boss-charge', !hero);
  text($('charge-label'), hero ? 'Destructive Death' : 'Monstrous Ground Slam');
  text($('charge-value'), charge + ' / 40');
  $('charge-bar').style.width = charge / 40 * 100 + '%';
  document.querySelector('.charge-track').setAttribute('aria-valuenow', charge);
  document.querySelector('.charge-track').setAttribute('aria-label', hero ? 'Destructive Death charge' : 'Ground Slam charge');
  const keyHint = special.querySelector('kbd');
  if (keyHint) text(keyHint, 'I');
  const block = document.querySelector('[data-action="block"]');
  const left = clamp(fighter.blockUntil - now, 0, 240);
  block.classList.toggle('blocking', left > 0);
  block.style.setProperty('--block-progress', Math.round(left / 240 * 100) + '%');
  const recent = state.last && now - state.last.at < 700;
  const reveal = $('move-reveal');
  reveal.hidden = !recent;
  if (recent) text(reveal, state.last.type === 'hit' ?
    roleNames[state.last.role].toUpperCase() + ' −' + state.last.amount + ' HP' : state.last.type.toUpperCase());
}
function draw(time) {
  const elapsed = lastFrame ? time - lastFrame : 16.67;
  const dt = clamp(elapsed, 0, 50);
  lastFrame = time;
  if (elapsed > 250) localTrack = null;
  const now = clock.now(Date.now());
  const frames = {};
  for (const role of ['hero','boss']) {
    const own = state?.role === role;
    const renderTime = own ? now : now - clock.delay;
    const f = state ? sampleFighter(snapshots, role, renderTime) : {
      x: role === 'hero' ? 255 : 545, y: 0, vy: 0, axis: 0, facing: role === 'hero' ? 1 : -1
    };
    if (!f) continue;
    let x = f.x, y = f.y;
    if (own && state.phase === 'battle') {
      const latest = snapshots.at(-1);
      localTrack = updateLocal(localTrack, latest.fighters[role], movement(), now, latest.serverTime, dt);
      x = localTrack.x; y = localTrack.y;
      f.y = y;
      f.axis = movement().axis;
      f.shadow = Boolean(shadowMode);
    } else if (own) localTrack = null;
    const size = role === 'hero' ? 1.05 : 1.15;
    const motion = updateRig(rigs[role], f, renderTime, dt, reducedMotion.matches, { x, scale: size });
    motion.reaction = reactionFor(state?.hits || [], role, renderTime, f.facing);
    frames[role] = { fighter: { ...f, x, y }, motion };
    if (arena3d) continue;
    attr($(role + '-position'), 'transform', translate(x, 309 - y) +
      ' scale(' + num(f.facing * size * 100) / 100 + ' ' + size + ') translate(-100 -203)');
    attr($(role + '-shadow'), 'cx', num(x));
    attr($(role + '-shadow'), 'opacity', num(Math.max(.25, .7 - y / 500)));
    pose(role, f, motion);
    drawTrail(role, f, motion);
    const filter = f.action === 'destructive' ? 'drop-shadow(0 0 9px #35baff)' :
      f.action === 'slam' ? 'drop-shadow(0 0 9px #ff344f)' : '';
    const body = $(role + '-fighter');
    if (body.style.filter !== filter) body.style.filter = filter;
  }
  if (arena3d) {
    try { arena3d.render(frames, state, now, dt); }
    catch { disable3D(); }
  }
  if (state && Math.floor(now / 100) !== lastHudSecond) {
    lastHudSecond = Math.floor(now / 100); updateControlsHud(now);
  } else if (!state) $('move-reveal').hidden = true;
  if (!arena3d) { drawSparks(time); drawWaves(now); }
  requestAnimationFrame(draw);
}
prepareSparks();

function updateFighterSelection() {
  const status = $('fighter-selection');
  if (!status) return;
  status.hidden = !selectedRole;
  status.textContent = selectedRole ? `Selected: ${roleNames[selectedRole]}` : '';
}

function showRoleNotice() {
  const notice = $('role-notice'), selected = selectedRole;
  if (!notice) return;
  const taken = joinAvailability?.taken;
  const name = taken === 'hero' ? 'Hero' : 'Boss';
  const other = taken === 'hero' ? 'Boss' : 'Hero';
  notice.hidden = !taken;
  notice.textContent = taken ? (selected === taken
    ? `${name} is already occupied. Change your fighter to ${other} to join.`
    : `${name} is already occupied. ${other} is available.`) : '';
}

async function checkJoinRoles() {
  const code = $('room-code')?.value.trim().toUpperCase();
  const version = ++lookupVersion;
  joinAvailability = null;
  showRoleNotice();
  if (code?.length !== 6) return;
  try {
    const result = await api('room-roles', { code });
    if (version !== lookupVersion || $('room-code')?.value !== code) return;
    joinAvailability = { code, taken: result.taken };
    showRoleNotice();
  } catch {
    // The join request will show the current room error if the player submits.
  }
}

$('controls').addEventListener('submit', async event => {
  if (event.target.id !== 'join-form') return;
  event.preventDefault();
  const code = $('room-code').value.trim().toUpperCase();
  if (code.length !== 6) return showError('Enter a six-character room code.');
  await checkJoinRoles();
  if (joinAvailability?.code === code && joinAvailability.taken === selectedRole) {
    showRoleNotice();
    return;
  }
  enterRoom('join', code);
});
$('controls').addEventListener('input', event => {
  if (event.target.id === 'room-code') {
    event.target.value = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    checkJoinRoles();
  }
});
$('controls').addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.id === 'fighter-picker') { pendingFighterAction = null; $('fighter-dialog').showModal(); }
  else if (button.id === 'create-room') enterRoom('create');
  else if (button.hasAttribute('data-leave')) leaveRoom();
  else if (button.hasAttribute('data-copy') && state) {
    try { await navigator.clipboard.writeText(state.code); button.textContent = 'Copied'; }
    catch { showError('Room code: ' + state.code); }
  }
});
function toggleShadow() {
  if (state?.phase !== 'battle') return;
  shadowMode = !shadowMode;
  $('shadow-button').setAttribute('aria-pressed', String(shadowMode));
}
$('shadow-button').addEventListener('click', toggleShadow);
const actionKeys = { KeyJ: 'punch', KeyK: 'kick', KeyB: 'block', KeyI: 'special',
  KeyW: 'jump', ArrowUp: 'jump' };
const movementKeys = ['KeyA','KeyD','KeyS','ArrowLeft','ArrowRight','ArrowDown'];
window.addEventListener('keydown', event => {
  if (state?.phase !== 'battle' || $('help-dialog').open || event.target.matches('input,textarea')) return;
  if (event.code === 'Space') {
    event.preventDefault();
    if (!event.repeat) toggleShadow();
    return;
  }
  if (actionKeys[event.code] || movementKeys.includes(event.code)) {
    event.preventDefault(); keys.add(event.code);
    if (!event.repeat && actionKeys[event.code]) queue(actionKeys[event.code]);
  }
});
window.addEventListener('keyup', event => keys.delete(event.code));
window.addEventListener('blur', resetInput);
document.addEventListener('visibilitychange', () => { if (document.hidden) resetInput(); });
for (const button of document.querySelectorAll('[data-action]')) {
  button.addEventListener('pointerdown', event => {
    event.preventDefault(); queue(button.dataset.action);
  });
  button.addEventListener('click', event => { if (event.detail === 0) queue(button.dataset.action); });
}
const joystick = $('joystick');
function stick(event) {
  const rect = joystick.getBoundingClientRect(), radius = rect.width * .32;
  let x = (event.clientX - rect.left - rect.width / 2) / radius;
  let y = (event.clientY - rect.top - rect.height / 2) / radius;
  const length = Math.max(1, Math.hypot(x,y)); x /= length; y /= length;
  if (y < -.55 && joyY >= -.55) queue('jump');
  joyX = x; joyY = y;
  $('joy-knob').style.transform = `translate(${x*radius}px, ${y*radius}px)`;
}
joystick.addEventListener('pointerdown', event => {
  event.preventDefault(); joyPointer = event.pointerId;
  joystick.setPointerCapture(event.pointerId); stick(event);
});
joystick.addEventListener('pointermove', event => { if (event.pointerId === joyPointer) stick(event); });
for (const type of ['pointerup','pointercancel','lostpointercapture']) {
  joystick.addEventListener(type, event => {
    if (event.pointerId === joyPointer) {
      joyPointer = null; joyX = joyY = 0; $('joy-knob').style.transform = 'translate(0px, 0px)';
    }
  });
}
const help = $('help-dialog');
const fighterDialog = $('fighter-dialog');
$('fighter-close').addEventListener('click', () => fighterDialog.close());
fighterDialog.addEventListener('close', () => { pendingFighterAction = null; });
for (const button of fighterDialog.querySelectorAll('[data-fighter]')) {
  button.addEventListener('click', () => {
    selectedRole = button.dataset.fighter;
    const action = pendingFighterAction;
    pendingFighterAction = null;
    fighterDialog.close();
    updateFighterSelection();
    showRoleNotice();
    if (action) action();
  });
}
$('help-open').addEventListener('click', () => { resetInput(); help.showModal(); });
$('help-close').addEventListener('click', () => help.close());
$('help-done').addEventListener('click', () => help.close());
help.addEventListener('click', event => { if (event.target === help) help.close(); });
try {
  const saved = JSON.parse(sessionStorage.getItem('shadow-circuit-session') || 'null');
  if (saved?.code && saved?.token) saveSession(saved);
} catch { saveSession(null); }
prepareFighters();
function disable3D() {
  arena3d?.dispose(); arena3d = null;
  $('scene').classList.remove('webgl-ready'); $('arena-3d').hidden = true;
}
import('./arena-3d.js').then(({ createArena3D }) => {
  $('arena-3d').hidden = false;
  arena3d = createArena3D($('arena-3d'));
  if (!arena3d) { disable3D(); return; }
  $('scene').classList.add('webgl-ready');
  $('arena-3d').addEventListener('webglcontextlost', disable3D, { once: true });
}).catch(disable3D);
syncLoop();
requestAnimationFrame(draw);
