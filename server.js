import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { randomInt } from 'node:crypto';
import { createRoom, joinRoom, applyInput, advanceRoom, publicState } from './game.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const rooms = new Map();
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/motion.js', ['motion.js', 'text/javascript; charset=utf-8']],
  ['/fighter-rig.js', ['fighter-rig.js', 'text/javascript; charset=utf-8']],
  ['/skeleton.js', ['skeleton.js', 'text/javascript; charset=utf-8']],
  ['/arena-3d.js', ['arena-3d.js', 'text/javascript; charset=utf-8']],
  ['/vendor/three.module.js', ['../node_modules/three/build/three.module.js', 'text/javascript; charset=utf-8']],
  ['/vendor/three.core.js', ['../node_modules/three/build/three.core.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/arena.svg', ['arena.svg', 'image/svg+xml']],
  ['/arena-brush.svg', ['arena-brush.svg', 'image/svg+xml']],
  ['/fighters.svg', ['fighters.svg', 'image/svg+xml']]
]);

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function body(req) {
  let data = '';
  for await (const chunk of req) {
    data += chunk;
    if (data.length > 2048) throw new Error('Request too large.');
  }
  try { return JSON.parse(data || '{}'); } catch { throw new Error('Invalid request.'); }
}

function makeCode() {
  let code;
  do {
    code = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('');
  } while (rooms.has(code));
  return code;
}

export function makeServer() {
  let previousTick = Date.now();
  const timer = setInterval(() => {
    const now = Date.now();
    const elapsed = now - previousTick;
    previousTick = now;
    for (const room of rooms.values()) advanceRoom(room, elapsed, now);
  }, 1000 / 30);
  timer.unref();
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/health') {
        return json(res, 200, { status: 'ok' });
      }
      if (req.method === 'GET' && assets.has(url.pathname)) {
        const [file, type] = assets.get(url.pathname);
        const content = await readFile(path.join(root, file));
        res.writeHead(200, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' });
        return res.end(content);
      }
      if (req.method === 'POST' && url.pathname === '/api/create') {
        if (rooms.size >= 1000) return json(res, 503, { error: 'Room capacity reached. Try again later.' });
        const input = await body(req);
        const room = createRoom(makeCode());
        const player = joinRoom(room, Date.now(), input.role);
        rooms.set(room.code, room);
        return json(res, 200, { token: player.token, state: publicState(room, player.token) });
      }
      if (req.method === 'POST' && url.pathname === '/api/room-roles') {
        const input = await body(req);
        const room = rooms.get(String(input.code || '').trim().toUpperCase());
        if (!room) return json(res, 404, { error: 'Room not found. Check the code and try again.' });
        if (room.phase !== 'lobby') return json(res, 409, { error: 'Room is full or already started.' });
        return json(res, 200, { taken: room.players[0].role });
      }
      if (req.method === 'POST' && url.pathname === '/api/join') {
        const input = await body(req);
        const room = rooms.get(String(input.code || '').trim().toUpperCase());
        if (!room) return json(res, 404, { error: 'Room not found. Check the code and try again.' });
        const player = joinRoom(room, Date.now(), input.role);
        return json(res, 200, { token: player.token, state: publicState(room, player.token) });
      }
      if (['/api/state', '/api/frame'].includes(url.pathname) && req.method === 'POST') {
        const input = await body(req);
        const room = rooms.get(String(input.code || '').toUpperCase());
        if (!room) return json(res, 404, { error: 'Room no longer exists.' });
        const player = room.players.find(p => p.token === input.token);
        if (!player) return json(res, 403, { error: 'Invalid session.' });
        if (url.pathname === '/api/frame') applyInput(room, player.role, input.input);
        room.lastSeen = Date.now();
        return json(res, 200, { state: publicState(room, player.token) });
      }
      return json(res, 404, { error: 'Not found.' });
    } catch (error) {
      return json(res, 400, { error: error.message || 'Request failed.' });
    }
  });
  server.on('close', () => clearInterval(timer));
  return server;
}

const cleanup = setInterval(() => {
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const [code, room] of rooms) {
    if ((room.lastSeen || room.updated) < cutoff) rooms.delete(code);
  }
}, 60000);
cleanup.unref();

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  makeServer().listen(port, '0.0.0.0', () => console.log(`From Darkness is listening on http://localhost:${port}`));
}
