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
let session = null, state = null, phaseKey = '', generation = 0, clockOffset = 0;
let snapshots = [], events = [], sequence = 0, sending = false, busy = false;
let joyX = 0, joyY = 0, joyPointer = null, keys = new Set(), errorTimer;
let lastConnectionError = false, partsReady = false;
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
  generation++; saveSession(null); state = null; phaseKey = '';
  snapshots = []; events = []; sequence = 0; resetInput();
  renderPhase(); showError('');
}
function applyState(next, sentAt = Date.now()) {
  const receivedAt = Date.now();
  clockOffset = next.serverTime - (sentAt + receivedAt) / 2;
  state = next;
  if (!snapshots.length || next.serverTime > snapshots.at(-1).serverTime) {
    snapshots.push(next);
    if (snapshots.length > 12) snapshots.shift();
  }
  const ack = next.fighters[next.role].ack;
  sequence = Math.max(sequence, ack);
  events = events.filter(e => e.id > ack);
  lastConnectionError = false;
  $('sync-status')?.remove();
  document.querySelector('.sync-indicator').innerHTML = '<i></i> Live sync';
  renderPhase();
}
async function enterRoom(route, code) {
  if (busy) return;
  busy = true; showError('');
  $('controls').querySelectorAll('button,input').forEach(el => el.disabled = true);
  try {
    const result = await api(route, code ? { code } : {});
    generation++; snapshots = []; events = []; sequence = 0; phaseKey = '';
    saveSession({ code: result.state.code, token: result.token });
    applyState(result.state);
  } catch (error) { showError(error.message || 'Could not connect.'); }
  finally {
    busy = false;
    $('controls').querySelectorAll('button,input').forEach(el => el.disabled = false);
  }
}
function queue(move) {
  if (state?.phase !== 'battle') return;
  if (events.length < 16) events.push({ id: ++sequence, move });
}
function movement() {
  const left = keys.has('KeyA') || keys.has('ArrowLeft');
  const right = keys.has('KeyD') || keys.has('ArrowRight');
  return { axis: Math.abs(joyX) > .15 ? joyX : Number(right) - Number(left),
    crouch: keys.has('KeyS') || keys.has('ArrowDown') || joyY > .55 };
}
async function syncLoop() {
  if (session && !sending && !busy) {
    sending = true;
    const version = generation, sent = Date.now();
    try {
      const live = state?.phase === 'battle';
      const result = await api(live ? 'frame' : 'state', live
        ? { ...session, input: { ...movement(), events: events.slice(0, 16) } } : session);
      if (version === generation) applyState(result.state, sent);
    } catch (error) {
      if (version === generation) {
        if (error.status === 403 || error.status === 404) {
          leaveRoom(); showError(error.message);
        } else {
          lastConnectionError = true;
          document.querySelector('.sync-indicator').innerHTML = '<i style="background:#e66b51"></i> Reconnecting';
        }
      }
    } finally { sending = false; }
  }
  setTimeout(syncLoop, state?.phase === 'battle' ? 50 : 1000);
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
  if (!state) { controls.innerHTML = homeControls; return; }
  const role = roleNames[state.role];
  const kicker = `<div class="panel-kicker"><span class="kicker-mark"></span> ${role.toUpperCase()} · ${phase === 'lobby' ? 'LOBBY' : 'LIVE DUEL'}</div>`;
  if (phase === 'lobby') {
    controls.innerHTML = `${kicker}<h2>Waiting for Boss</h2><p class="panel-copy">Share the room code to start the live duel.</p>
      <div class="room-code-display"><strong>${state.code}</strong><button class="copy-button" data-copy>Copy</button></div>
      <div class="status-pill"><i></i> Waiting for player 2</div><button class="text-button" data-leave>Leave room</button>`;
  } else if (playing) {
    $('special-button').innerHTML = state.role === 'hero' ? 'Spirit Heal <kbd>I</kbd>' : 'Iron Ward <kbd>I</kbd>';
    $('special-button').setAttribute('aria-label', state.role === 'hero' ? 'Spirit Heal' : 'Iron Ward');
    $('scene-status').textContent = phase === 'resolution' ? 'MATCH RESOLUTION' : 'LIVE BATTLE';
    $('round-badge').textContent = role.toUpperCase() + ' · PLAYER ' + (state.role === 'hero' ? '01' : '02');
    if (phase === 'resolution') resetInput();
  } else if (phase === 'finished') {
    const result = state.winner === 'draw' ? 'Draw' : state.winner === state.role ? 'Victory' : 'Defeat';
    controls.innerHTML = `${kicker}<h2>${result}</h2><p class="panel-copy">${state.winner === 'draw' ? 'Both fighters were knocked out.' : roleNames[state.winner] + ' wins the duel.'}</p>
      <button class="primary" data-leave>Back to lobby <span>→</span></button>`;
  }
}

const parts = {
  hero: ['scarf','rear-leg','front-leg','torso','back-arm','front-arm','head'],
  boss: ['mantle','front-leg','rear-leg','torso','back-arm','front-arm','head']
};
const partNodes = {};
async function prepareFighters() {
  try {
    const response = await fetch('/fighters.svg');
    const doc = new DOMParser().parseFromString(await response.text(), 'image/svg+xml');
    const defs = document.importNode(doc.querySelector('defs'), true);
    $('arena-svg').prepend(defs);
    for (const role of ['hero', 'boss']) {
      const sprite = document.createElementNS(ns, 'g');
      sprite.id = role + '-sprite';
      partNodes[role] = {};
      for (const part of parts[role]) {
        const node = document.createElementNS(ns, 'use');
        node.setAttribute('href', '#' + role + '-' + part);
        sprite.append(node); partNodes[role][part] = node;
      }
      $(role + '-sprite').replaceWith(sprite);
    }
    partsReady = true;
  } catch { /* The original idle sprites remain available. */ }
}
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
function interpolated(role, targetTime) {
  if (!snapshots.length) return null;
  let a = snapshots[0], b = snapshots.at(-1);
  for (let i = 1; i < snapshots.length; i++) {
    if (snapshots[i].serverTime >= targetTime) {
      a = snapshots[i-1]; b = snapshots[i]; break;
    }
    a = snapshots[i];
  }
  const t = a === b ? 0 : clamp((targetTime - a.serverTime) / (b.serverTime - a.serverTime), 0, 1);
  const f = { ...b.fighters[role] };
  for (const prop of ['x','y','vy']) f[prop] = a.fighters[role][prop] + (b.fighters[role][prop] - a.fighters[role][prop]) * t;
  return f;
}
function pose(role, f, now, time) {
  if (!partsReady) return;
  const nodes = partNodes[role];
  const transforms = {};
  const progress = f.action && f.actionEnd > f.actionStart ? clamp((now - f.actionStart) / (f.actionEnd - f.actionStart), 0, 1) : 0;
  const pulse = Math.sin(Math.PI * progress);
  const guard = f.blockUntil > now ? clamp(Math.min((1000 - (f.blockUntil - now)) / 120, (f.blockUntil - now) / 120), 0, 1) : 0;
  const walk = Math.abs(f.axis || 0) > .1 ? Math.sin(time / 85) * 13 : Math.sin(time / 580) * 1.2;
  if (role === 'hero') {
    transforms['rear-leg'] = `rotate(${walk} 85 120)`;
    transforms['front-leg'] = `rotate(${-walk - (f.action === 'kick' ? 48 * pulse : 0)} 95 120)`;
    transforms.torso = `rotate(${(f.action === 'heavy' ? 18 * pulse : f.action === 'kick' ? -15 * pulse : 5 * pulse)} 95 120)`;
    transforms['front-arm'] = f.action === 'punch' || f.action === 'heavy'
      ? `translate(${18 * pulse} ${-5 * pulse}) rotate(${-12 * pulse} 110 65)`
      : `rotate(${-60 * guard + 25 * (f.action === 'kick' ? pulse : 0)} 110 65)`;
    transforms['back-arm'] = `translate(${24 * guard} ${-4 * guard}) rotate(${-35 * guard} 70 90)`;
    transforms.head = `translate(${f.action === 'heavy' ? 18 * pulse : 4 * pulse} 0)`;
  } else {
    transforms['front-leg'] = `rotate(${walk + (f.action === 'kick' ? 47 * pulse : 0)} 100 120)`;
    transforms['rear-leg'] = `rotate(${-walk} 115 120)`;
    transforms.torso = `rotate(${f.action === 'heavy' ? -18 * pulse : f.action === 'kick' ? 13 * pulse : -5 * pulse} 100 120)`;
    transforms['front-arm'] = f.action === 'punch' || f.action === 'heavy'
      ? `translate(${-18 * pulse} ${-5 * pulse}) rotate(${12 * pulse} 60 65)`
      : `rotate(${55 * guard - 22 * (f.action === 'kick' ? pulse : 0)} 60 65)`;
    transforms['back-arm'] = `translate(${-25 * guard} ${-3 * guard}) rotate(${35 * guard} 150 90)`;
    transforms.head = `translate(${f.action === 'heavy' ? -18 * pulse : -4 * pulse} 0)`;
  }
  for (const part of parts[role]) nodes[part].setAttribute('transform', transforms[part] || '');
}
function draw(time) {
  const now = Date.now() + clockOffset;
  if (state) {
    for (const [role, max] of [['hero',100], ['boss',150]]) {
      const hp = state.hp[role];
      $(role + '-hp').textContent = hp + ' / ' + max;
      $(role + '-bar').style.width = hp / max * 100 + '%';
      $(role + '-track').setAttribute('aria-valuenow', hp);
    }
    $('ward-indicator').hidden = !state.shield;
    $('ward-indicator').textContent = state.shield ? 'WARD · ' + state.shield : '';
    for (const role of ['hero','boss']) {
      const own = role === state.role;
      const f = interpolated(role, own ? now : now - 85) || state.fighters[role];
      let x = f.x, y = f.y;
      if (own && state.phase === 'battle') {
        const lag = clamp(now - snapshots.at(-1).serverTime, 0, 100) / 1000;
        x = clamp(x + movement().axis * 245 * (f.crouch && y === 0 ? .45 : 1) * lag, 85, 715);
        if (y > 0 || f.vy > 0) y = Math.max(0, y + f.vy * lag - 525 * lag * lag);
      }
      const size = role === 'hero' ? 1.05 : 1.15;
      const flip = role === 'hero' ? f.facing : -f.facing;
      const crouch = f.crouch && y < 1 ? .72 : 1;
      const bob = state.phase === 'battle' && !f.axis && y < 1 ? Math.sin(time / 420) * 1.3 : 0;
      $(role + '-position').setAttribute('transform', `translate(${x} ${309-y+bob}) scale(${flip*size} ${size*crouch}) translate(-100 -203)`);
      $(role + '-shadow').setAttribute('cx', x);
      $(role + '-shadow').setAttribute('opacity', Math.max(.25, .7 - y / 500));
      pose(role, f, now, time);
      const guarding = f.blockUntil > now;
      $(role + '-fighter').style.filter = guarding ? 'drop-shadow(0 0 8px #f3b86e)' :
        f.action === 'special' ? 'drop-shadow(0 0 13px #d39aff)' : '';
    }
    const remaining = Math.max(0, Math.ceil((state.fighters[state.role].cooldown - now) / 1000));
    const special = $('special-button');
    special.disabled = remaining > 0;
    special.title = remaining ? 'Recharge ' + remaining + 's' : 'Use special';
    const keyHint = special.querySelector('kbd');
    if (keyHint) {
      const hint = remaining ? remaining + 's' : 'I';
      if (keyHint.textContent !== hint) keyHint.textContent = hint;
    }
    const block = document.querySelector('[data-action="block"]');
    const blockLeft = clamp(state.fighters[state.role].blockUntil - now, 0, 1000);
    block.classList.toggle('blocking', blockLeft > 0);
    block.style.setProperty('--block-progress', blockLeft / 10 + '%');
    const reveal = $('move-reveal');
    const recent = state.last && now - state.last.at < 700;
    reveal.hidden = !recent;
    if (recent) reveal.textContent = state.last.type === 'hit' ?
      roleNames[state.last.role].toUpperCase() + ' −' + state.last.amount + ' HP' : state.last.type.toUpperCase();
    $('scene-status').textContent = ({ lobby: 'WAITING FOR OPPONENT', battle: 'LIVE BATTLE',
      resolution: 'MATCH RESOLUTION', finished: 'MATCH COMPLETE' })[state.phase];
    if (state.phase === 'finished') $('round-badge').textContent = 'FINAL';
  } else {
    for (const role of ['hero','boss']) pose(role, { axis: 0 }, now, time);
  }
  requestAnimationFrame(draw);
}

$('controls').addEventListener('submit', event => {
  if (event.target.id !== 'join-form') return;
  event.preventDefault();
  const code = $('room-code').value.trim().toUpperCase();
  if (code.length !== 6) return showError('Enter a six-character room code.');
  enterRoom('join', code);
});
$('controls').addEventListener('input', event => {
  if (event.target.id === 'room-code') event.target.value = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
});
$('controls').addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.id === 'create-room') enterRoom('create');
  else if (button.hasAttribute('data-leave')) leaveRoom();
  else if (button.hasAttribute('data-copy') && state) {
    try { await navigator.clipboard.writeText(state.code); button.textContent = 'Copied'; }
    catch { showError('Room code: ' + state.code); }
  }
});
const actionKeys = { KeyJ: 'punch', KeyK: 'kick', KeyL: 'heavy', KeyB: 'block', KeyI: 'special',
  KeyW: 'jump', ArrowUp: 'jump', Space: 'jump' };
const movementKeys = ['KeyA','KeyD','KeyS','ArrowLeft','ArrowRight','ArrowDown'];
window.addEventListener('keydown', event => {
  if (state?.phase !== 'battle' || $('help-dialog').open || event.target.matches('input,textarea')) return;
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
$('help-open').addEventListener('click', () => { resetInput(); help.showModal(); });
$('help-close').addEventListener('click', () => help.close());
$('help-done').addEventListener('click', () => help.close());
help.addEventListener('click', event => { if (event.target === help) help.close(); });
try {
  const saved = JSON.parse(sessionStorage.getItem('shadow-circuit-session') || 'null');
  if (saved?.code && saved?.token) saveSession(saved);
} catch { saveSession(null); }
prepareFighters();
syncLoop();
requestAnimationFrame(draw);
