import { createTerrain } from '../shared/terrain.js';
import { dist } from '../shared/math.js';
import { Sound } from './audio/sound.js';
import { chosen, setSail } from './campaign.js';
import { Game } from './game.js';
import { Hud } from './hud/hud.js';
import { opening } from './hud/thumbs.js';
import { bindInput } from './input.js';
import { Meter } from './meter.js';
import { localTransport, Session, socketTransport } from './net.js';
import { Overlay } from './overlay.js';
import { World3D } from './view/world3d.js';

const GRAIN = 0.15;
/** @template {HTMLElement} T @param {string} id @returns {T} */
const byId = (id) => /** @type {T} */ (document.getElementById(id));

/** `?room=name` joins an online match on the game server; without it the campaign runs in this tab. */
async function connect() {
  const room = new URLSearchParams(location.search).get('room');
  if (!room) return localTransport(chosen());
  return socketTransport(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?room=${encodeURIComponent(room)}`, () => { byId('hud').innerHTML = '<div class="sheet card open"><div><h2>Connection lost</h2><p>The game server stopped answering. Reload to join again.</p></div></div>'; });
}

async function boot() {
  const session = new Session(await connect()), welcome = await session.ready;
  const terrain = createTerrain(welcome.map), sea = byId('sea'), view = new World3D(/** @type {HTMLCanvasElement} */ (sea), terrain);
  view.grain = GRAIN;
  const game = new Game(session, view, terrain), overlay = new Overlay(byId('ink'), game), sound = new Sound(game), hud = new Hud(byId('hud'), game, sound);
  const glide = bindInput(sea, game, { help: () => hud.toggleHelp(), pause: () => hud.togglePause(), shut: () => hud.pad.shut() });

  // Phones tell the window's size too early or wrongly while the address bar moves or the screen turns. What the page really covers is always right.
  const page = byId('hud'), meter = new Meter(view, () => view.resize(page.clientWidth, page.clientHeight, meter.scale));
  const fit = () => { meter.fit(); overlay.resize(page.clientWidth, page.clientHeight); hud.resize(); };
  let moved = false; const later = () => { moved = true; }; // resizing clears the picture, so it waits for the next frame
  addEventListener('resize', later); new ResizeObserver(later).observe(page); fit();
  meter.note = () => hud.pad.report();
  if (meter.software) hud.warn('This browser is drawing without your graphics card, so the game will be slow. Turn on graphics acceleration in the browser settings, then check chrome://gpu.');

  // Vessels that start far apart don't fit the title picture together, so it shows the first and whoever is near.
  const group = (session.latest?.units ?? []).filter((u, _, all) => dist(u, all[0]) < 500), mid = { x: group.reduce((a, u) => a + u.x, 0) / group.length, z: group.reduce((a, u) => a + u.z, 0) / group.length };
  view.cam = { x: mid.x - 190, z: mid.z - 190, H: 1150 }; view.goal = { ...view.cam };
  session.pause(true);
  hud.open(welcome.mission, () => { game.menu = false; session.pause(false); game.select([group[0].id]); if (hud.pad.on) { const v = opening(group, view); view.lookAt(v.x, v.z, v.H); } else view.lookAt(mid.x + 90, mid.z + 40, 900); if (hud.pad.on && session.latest && session.latest.time < 60) game.muster(session.latest.units); }, welcome.canPause && setSail(welcome.mission.id));

  let last = performance.now();
  /** @param {number} now */
  const frame = (now) => {
    requestAnimationFrame(frame); if (moved) { moved = false; fit(); }
    const real = Math.max(0, (now - last) / 1000), dt = Math.min(0.1, real), before = session.time; last = now;
    for (const e of session.advance(dt)) {
      view.handle(e); hud.handle(e); sound.handle(e);
      if (e.type === 'ping') game.pings.push({ x: e.x, z: e.z, r: e.r, ears: e.ears, t: 0 });
      if (e.type === 'boom' && e.unit !== undefined && game.units.some((u) => u.id === e.unit)) view.alarm = 1;
    }
    game.prune(); glide(dt);
    view.sync(session.units, session.forts, session.contacts, session.weapons, session.time, Math.max(0, Math.min(0.5, session.time - before)));
    meter.run(real * 1000, () => view.render(dt)); overlay.draw(session.time, dt); hud.update(dt); sound.update(dt);
  };
  requestAnimationFrame(frame);
  if (import.meta.env.DEV) Object.assign(window, { game, hud, sound, meter });
}

boot().catch((e) => { byId('hud').innerHTML = '<div class="sheet card open"><div><h2>Could not start</h2><p></p></div></div>'; const p = document.querySelector('#hud p'); if (p) p.textContent = e.message; console.error(e); });
