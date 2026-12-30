import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Match } from './match.js';
import { missions } from './missions/index.js';
/** @import { Player } from './match.js' */

/** Online host. Serves the built client and runs one match per room code. */
const DIST = join(fileURLToPath(new URL('.', import.meta.url)), '../dist');
/** @type {Record<string, string>} */
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const MAX_ROOMS = 50;

/** @param {number} port */
export function start(port) {
  /** @type {Map<string, Match>} */
  const rooms = new Map();
  const http = createServer((req, res) => {
    let path; try { path = normalize(decodeURIComponent((req.url ?? '/').split('?')[0])); } catch { res.writeHead(400).end(); return; }
    let file = join(DIST, path);
    if (!file.startsWith(DIST)) { res.writeHead(403).end(); return; }
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html');
    if (!existsSync(file)) { res.writeHead(404).end('Run "npm run build" first.'); return; }
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 16 * 1024 });
  wss.on('connection', (ws, req) => {
    const q = new URL(req.url ?? '/', 'http://x').searchParams;
    const code = (q.get('room') ?? 'open').slice(0, 32), mission = missions[q.get('mission') ?? 'skirmish'] ?? missions.skirmish;
    let room = rooms.get(code);
    if (!room) {
      if (rooms.size >= MAX_ROOMS) { ws.close(1013, 'Server is full'); return; }
      room = new Match(mission, { solo: false, seed: Date.now() }); rooms.set(code, room);
    }
    const match = room;
    /** @type {Player | null} */
    let player = null;
    ws.on('message', (raw) => {
      let msg; try { msg = JSON.parse(String(raw)); } catch { return; }
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'join') player ??= match.join((m) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); });
      else if (player) match.receive(player, msg);
    });
    // The socket closes itself after a protocol error such as an oversized message. Unheard, the event would end the process.
    ws.on('error', () => {});
    ws.on('close', () => { if (player) match.leave(player); if (!match.players.size) rooms.delete(code); });
  });
  let last = performance.now();
  const timer = setInterval(() => { const now = performance.now(); for (const m of rooms.values()) m.advance((now - last) / 1000); last = now; }, 25);
  http.listen(port);
  return { http, rooms, close: () => { clearInterval(timer); for (const c of wss.clients) c.terminate(); wss.close(); http.close(); } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 8787);
  start(port);
  console.log(`Listening on http://localhost:${port}`);
}
