import { createTerrain } from '../shared/terrain.js';
import { Sound } from './audio/sound.js';
import { Game } from './game.js';
import { Hud } from './hud/hud.js';
import { bindInput } from './input.js';
import { localTransport, Session, socketTransport } from './net.js';
import { Overlay } from './overlay.js';
import { World3D } from './view/world3d.js';

const GRAIN = 0.15, CAMPAIGN = 'clear-water';
/** @template {HTMLElement} T @param {string} id @returns {T} */
const byId = (id) => /** @type {T} */ (document.getElementById(id));

/** `?room=name` joins an online match on the game server; without it the campaign runs in this tab. */
async function connect() {
  const room = new URLSearchParams(location.search).get('room');
  if (!room) return localTransport(CAMPAIGN);
  return socketTransport(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?room=${encodeURIComponent(room)}`, () => { byId('hud').innerHTML = '<div class="sheet card open"><div><h2>Connection lost</h2><p>The game server stopped answering. Reload to join again.</p></div></div>'; });
}

async function boot() {
  const session = new Session(await connect()), welcome = await session.ready;
  const terrain = createTerrain(welcome.map), sea = byId('sea'), view = new World3D(/** @type {HTMLCanvasElement} */ (sea), terrain);
  view.grain = GRAIN;
  const game = new Game(session, view, terrain), overlay = new Overlay(byId('ink'), game), sound = new Sound(game), hud = new Hud(byId('hud'), game, sound);
  const glide = bindInput(sea, game, { help: () => hud.toggleHelp(), pause: () => hud.togglePause() });

  let quality = Math.min(devicePixelRatio || 1, 2);
  const fit = () => { view.resize(innerWidth, innerHeight, quality); overlay.resize(innerWidth, innerHeight); hud.resize(); };
  addEventListener('resize', fit); fit();

  const group = session.latest?.units ?? [], mid = { x: group.reduce((a, u) => a + u.x, 0) / group.length, z: group.reduce((a, u) => a + u.z, 0) / group.length };
  view.cam = { x: mid.x - 190, z: mid.z - 190, H: 1150 }; view.goal = { ...view.cam };
  session.pause(true);
  hud.open(welcome.mission, () => { game.menu = false; session.pause(false); game.select([group[0].id]); view.lookAt(mid.x + 90, mid.z + 40, 900); });

  let last = performance.now(), slow = 0;
  /** @param {number} now */
  const frame = (now) => {
    requestAnimationFrame(frame);
    const real = Math.max(0, (now - last) / 1000), dt = Math.min(0.1, real), before = session.time; last = now;
    // Trade resolution for smoothness on slower graphics cards. Resizing clears the canvas, so it has to happen before drawing.
    slow = slow * 0.96 + (real > 0.024 ? 0.04 : 0);
    if (slow > 0.6 && quality > 0.7 && real < 0.4) { quality = Math.max(0.7, quality * 0.85); slow = 0; view.resize(innerWidth, innerHeight, quality); }
    for (const e of session.advance(dt)) {
      view.handle(e); hud.handle(e); sound.handle(e);
      if (e.type === 'ping') game.pings.push({ x: e.x, z: e.z, r: e.r, t: 0 });
      if (e.type === 'boom' && e.unit !== undefined && game.units.some((u) => u.id === e.unit)) view.alarm = 1;
    }
    game.prune(); glide(dt);
    view.sync(session.units, session.contacts, session.weapons, session.time, Math.max(0, Math.min(0.5, session.time - before)));
    view.render(dt); overlay.draw(session.time, dt); hud.update(dt); sound.update(dt);
  };
  requestAnimationFrame(frame);
  if (import.meta.env.DEV) Object.assign(window, { game, hud, sound });
}

boot().catch((e) => { byId('hud').innerHTML = '<div class="sheet card open"><div><h2>Could not start</h2><p></p></div></div>'; const p = document.querySelector('#hud p'); if (p) p.textContent = e.message; console.error(e); });
