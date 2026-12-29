import { CREW, HELO, LIGHT_TORPEDO, PING, SAM, UNITS } from '../shared/config.js';
import { angleDiff, approach, bearing, clamp, dist, headingTo, TAU } from '../shared/math.js';
import { carries, crossing, domainOf, guess, listeners, muffled, notices, reveal } from './sensors.js';
import { spawn } from './weapons.js';
import { enemyOf } from './world.js';
/** @import { Side, Vec2 } from '../shared/types.js' */
/** @import { Contact } from './sensors.js' */
/** @import { Weapon } from './weapons.js' */
/** @import { Unit, World } from './world.js' */

/**
 * The submarine hunter's helicopter. The player only says where; the crew lowers its sonar, follows
 * what it finds and drops torpedoes. Like every crew it knows no more than the side's contacts, and
 * its level is in CREW. In the air it is a weapon and not a unit: rockets and turrets chase it, but
 * it has no hull to hit and takes no other orders.
 *
 * `state`: rise from the deck, go to a place, dip the sonar, haul it up again, strike, come home, land.
 * @typedef {object} Flight
 * @property {number} vx
 * @property {number} vz
 * @property {Vec2} spot      Where it was sent.
 * @property {Vec2} post      Where it dips next.
 * @property {'go' | 'strike'} next  What follows once the sonar is up.
 * @property {number} hop     Places around the spot already tried.
 * @property {boolean} idle   The crew already said that nothing is here.
 * @property {number} fish    Torpedoes under it.
 * @property {number} load    What it took off with.
 * @property {string | null} aim  Contact it is about to attack.
 * @property {number} hull
 * @property {number} until   Listens at this place until then.
 * @property {(Vec2 & { err: number, ratio: number, axis: number }) | null} heard  Where the enemy heard it ping, as well as they can tell.
 * @property {number} ang     How that guess is off, the same way every time.
 * @property {number} ping    Seconds until the next ping.
 * @property {number} rest    Seconds until the next torpedo.
 *
 * What a vessel knows about its helicopter.
 * @typedef {{ out: Weapon | null, wait: number, stock: number, lost: boolean }} Hangar
 */

/** @param {Unit} u @param {number} [stock] Torpedoes on board for it, when that is not a full load. @returns {Hangar | null} */
export const hangar = (u, stock = u.spec.lightTorpedoes ?? 0) => (u.spec.pad ? { out: null, wait: 0, stock, lost: false } : null);
/** Torpedoes hanging under it, or ready for its next flight. @param {Hangar} b */
export const loaded = (b) => (b.lost ? 0 : b.out ? b.out.flight?.fish ?? 0 : Math.min(HELO.load, b.stock));
/** @param {Weapon} o */
export const callsign = (o) => `${o.from?.name}'s helicopter`;

/** Where the landing deck is right now. @param {Unit} u */
function deck(u) {
  const [a, b, y] = u.spec.pad ?? [0, 0, 8], c = Math.cos(u.h), s = Math.sin(u.h);
  return { x: u.x + c * a - s * b, z: u.z + s * a + c * b, y };
}
/** How deep the sonar can hang here, 0 where the water is too shallow for it. @param {World} w @param {Vec2} p */
function plumb(w, p) { const deep = -w.terrain.height(p.x, p.z) - 12; return deep < 25 ? 0 : Math.min(HELO.dip, deep); }

/** Whether an enemy the side knows of could shoot a helicopter down there. @param {World} w @param {Side} side @param {Vec2} p */
export const covered = (w, side, p) => [...w.contacts[side].values()].some((c) => (c.domain === 'surface' || c.domain === 'land') && (!c.cls || UNITS[c.cls].sams > 0 || UNITS[c.cls].turrets.length > 0) && dist(c, p) < (c.cls && UNITS[c.cls].reach || SAM.range) + 300);

// ---------------------------------------------------------------- orders

/** Sends it off, or somewhere else when it is already flying. @param {World} w @param {Unit} u @param {Vec2} p */
export function orderHelo(w, u, p) {
  const b = u.helo; if (!b) return false;
  const no = (/** @type {string} */ why) => { w.log(u.side, `${u.name}: ${why}`, 'warn', u); return false; };
  if (b.lost) return no('the helicopter is lost');
  if (dist(u, p) > HELO.range) return no('too far for the helicopter');
  if (!plumb(w, p)) return no('the helicopter needs deeper water to search');
  const spot = { x: p.x, z: p.z }, o = b.out, f = o?.flight;
  if (o && f) {
    if (o.state === 'land' || o.left < 60) return no('the helicopter has to refuel first');
    Object.assign(f, { spot, post: spot, hop: 0, idle: false, aim: null, next: 'go' }); if (o.state !== 'rise') o.state = o.dome ? 'haul' : 'go';
    return true;
  }
  if (b.wait > 0) return no(`the helicopter is ready in ${Math.ceil(b.wait)} s`);
  const at = deck(u), fish = loaded(b);
  b.out = spawn(w, {
    side: u.side, kind: 'helo', ...at, h: u.h, left: HELO.fuel, from: u, state: 'rise', dome: 0,
    flight: { vx: Math.cos(u.h) * u.v, vz: Math.sin(u.h) * u.v, spot, post: spot, next: 'go', hop: 0, idle: false, fish, load: fish, aim: null, hull: HELO.hull, until: 0, heard: null, ang: w.rand() * TAU, ping: 0, rest: 0 },
  });
  w.log(u.side, `${u.name}: helicopter is taking off`, 'info', u);
  return true;
}

/** @param {World} w @param {Weapon} o @param {string} [why] */
export function recall(w, o, why = 'coming back') {
  if (o.state === 'home' || o.state === 'land') return;
  o.state = 'home'; w.log(o.side, `${callsign(o)}: ${why}`, 'info', o);
}

/** Refuelling and rearming. @param {World} w @param {Unit} u @param {number} dt */
export function stepDeck(w, u, dt) {
  const b = u.helo; if (!b || b.out || b.wait <= 0) return;
  b.wait -= dt; if (b.wait <= 0) { b.wait = 0; w.log(u.side, `${u.name}: helicopter is ready${b.stock ? '' : ', no torpedoes left for it'}`, 'good', u); }
}

/** It is gone for good. @param {World} w @param {Weapon} o */
function lose(w, o) { o.dead = true; const b = o.from?.helo; if (b) { b.out = null; b.lost = true; } }
/** @param {World} w @param {Weapon} o */
export function shootDown(w, o) {
  if (o.dead) return; lose(w, o);
  w.show({ type: 'boom', kind: 'air', x: o.x, z: o.z, y: o.y, size: 1.1 }, o.side); w.show({ type: 'splash', x: o.x, z: o.z, size: 1.2, land: w.terrain.height(o.x, o.z) > 0 }, o.side);
  w.log(o.side, `${callsign(o)} was shot down`, 'warn', o); w.log(enemyOf(o.side), 'Helicopter shot down', 'good', o);
}

// ---------------------------------------------------------------- flying

/**
 * Flies to a point and stops over it. It drifts with `vx`, `vz`, which is how it stays over a moving deck.
 * @param {World} w @param {Weapon} o @param {Flight} f @param {Vec2} to @param {number} y @param {number} dt @param {number} [vx] @param {number} [vz]
 */
function fly(w, o, f, to, y, dt, vx = 0, vz = 0) {
  const d = dist(o, to), want = Math.min(HELO.speed, Math.sqrt(1.3 * HELO.accel * d)), h = headingTo(o, to);
  const ax = vx + Math.cos(h) * want - f.vx, az = vz + Math.sin(h) * want - f.vz, k = Math.min(1, (HELO.accel * dt) / (Math.hypot(ax, az) || 1));
  f.vx += ax * k; f.vz += az * k; o.x += f.vx * dt; o.z += f.vz * dt;
  const v = Math.hypot(f.vx, f.vz); if (v > 6) o.h += clamp(angleDiff(o.h, Math.atan2(f.vz, f.vx)), -1.7 * dt, 1.7 * dt);
  let hill = 0; for (const t of [0, 1.3, 2.6, 4]) hill = Math.max(hill, w.terrain.height(o.x + f.vx * t, o.z + f.vz * t));
  o.y = approach(o.y, hill > 0 ? Math.max(y, hill + 26) : y, 20 * dt);
}

/** @param {World} w @param {Weapon} o @param {number} dt */
export function stepHelo(w, o, dt) {
  const f = o.flight, u = o.from, b = u?.helo; if (!f || !u || !b) { o.dead = true; return; }
  const home = u.hp > 0 ? deck(u) : null, s = CREW.helo[Math.max(1, u.crew.helo) - 1], dome = o.dome ?? 0, still = Math.hypot(f.vx, f.vz) < 7;
  o.left -= dt; f.ping -= dt; f.rest -= dt;
  if (o.left <= 0) { lose(w, o); w.show({ type: 'splash', x: o.x, z: o.z, size: 1.2 }, o.side); w.log(o.side, `${callsign(o)} ran out of fuel and ditched`, 'warn', o); return; }
  if (home && o.state !== 'home' && o.state !== 'land') {
    if (o.left < dist(o, home) / (HELO.speed * 0.8) + dome / HELO.haul + HELO.reserve) recall(w, o, 'low on fuel, coming back');
    else if (w.weapons.some((q) => q.kind === 'sam' && q.target === o && !q.dead)) recall(w, o, 'under fire, coming back');
    else if (f.load && !f.fish && b.stock && !w.weapons.some((q) => q.light && q.from === u)) recall(w, o, 'torpedoes gone, coming back');
  }

  switch (o.state) {
    case 'rise': {
      const at = home ?? o; o.y += 7 * dt; if (home) { o.x = at.x; o.z = at.z; f.vx = Math.cos(u.h) * u.v; f.vz = Math.sin(u.h) * u.v; }
      if (!home || o.y > home.y + 16) o.state = 'go'; return;
    }
    case 'go': {
      const c = quarry(w, o, f); if (c && ready(w, o, f, s, c)) { f.aim = c.id; o.state = 'strike'; return; }
      if (c && dist(f.post, c) > 1300) f.post = beside(w, o, f, c);
      fly(w, o, f, f.post, HELO.cruise, dt); if (dist(o, f.post) < 25 && still) { o.state = 'dip'; f.until = 0; f.heard = null; } return;
    }
    case 'dip': return dip(w, o, f, s, dt);
    case 'haul': fly(w, o, f, o, HELO.hover, dt); o.dome = Math.max(0, dome - HELO.haul * dt); if (!o.dome) { o.state = f.next; f.heard = null; } return;
    case 'strike': return strike(w, o, f, s, dt);
    case 'home':
      if (dome) { fly(w, o, f, o, HELO.hover, dt); o.dome = Math.max(0, dome - HELO.haul * dt); f.heard = null; return; }
      if (!home) { o.state = 'go'; return; } // nowhere to land: it fights on until the fuel is gone
      fly(w, o, f, home, dist(o, home) < 160 ? home.y + 13 : HELO.cruise, dt, Math.cos(u.h) * u.v, Math.sin(u.h) * u.v);
      if (dist(o, home) < 9 && o.y < home.y + 16) o.state = 'land'; return;
    case 'land':
      if (!home) { o.state = 'go'; return; }
      { const y = o.y; fly(w, o, f, home, home.y, dt, Math.cos(u.h) * u.v, Math.sin(u.h) * u.v); o.y = approach(y, home.y, 6 * dt); }
      o.h += clamp(angleDiff(o.h, u.h), -1.2 * dt, 1.2 * dt);
      if (o.y <= home.y + 0.3) { o.dead = true; b.out = null; b.wait = HELO.deck * Math.max(0.35, 1 - o.left / o.full, f.fish < f.load ? 0.8 : 0); w.log(u.side, `${u.name}: helicopter is on deck`, 'info', u); }
  }
}

// ---------------------------------------------------------------- the hunt

/** The submarine it is after, the better known the better. It stays near where it was sent, so that a chase never takes it to rockets nobody has seen yet. @param {World} w @param {Weapon} o @param {Flight} f @returns {Contact | null} */
function quarry(w, o, f) {
  let best = null, bs = Infinity;
  for (const c of w.contacts[o.side].values()) {
    if (c.domain === 'surface' || c.domain === 'land' || c.err > 900 || dist(c, f.spot) > HELO.search) continue;
    const s = c.err + dist(c, o) * 0.15; if (s < bs) { bs = s; best = c; }
  }
  return best;
}
/** Whether a torpedo may go. @param {World} w @param {Weapon} o @param {Flight} f @param {{ err: number, fish: number }} s @param {Contact} c */
const ready = (w, o, f, s, c) => !!o.from?.duty.helo && f.fish > 0 && f.rest <= 0 && c.domain === 'sub' && c.err <= s.err
  && w.weapons.filter((q) => q.kind === 'torpedo' && q.side === o.side && q.contact === c.id).length < s.fish;
/** A place to listen from, close to a contact but not on top of it. @param {World} w @param {Weapon} o @param {Flight} f @param {Vec2} c @returns {Vec2} */
function beside(w, o, f, c) {
  const h = headingTo(c, o);
  for (const a of [0, 0.8, -0.8, 1.6, -1.6, 3.1]) { const p = { x: c.x + Math.cos(h + a) * 500, z: c.z + Math.sin(h + a) * 500 }; if (plumb(w, p) && !covered(w, o.side, p)) return p; }
  return f.spot;
}

/** Hovers with the sonar in the water. @param {World} w @param {Weapon} o @param {Flight} f @param {(typeof CREW)['helo'][number]} s @param {number} dt */
function dip(w, o, f, s, dt) {
  fly(w, o, f, f.post, HELO.hover, dt); if (o.y > HELO.hover + 2) return;
  const deep = plumb(w, o); o.dome = approach(o.dome ?? 0, deep, HELO.winch * dt); if (o.dome < deep - 1) return;
  const c = quarry(w, o, f), leave = (/** @type {'go' | 'strike'} */ next) => { f.next = next; o.state = 'haul'; };
  if (c && ready(w, o, f, s, c)) { f.aim = c.id; return leave('strike'); }
  if (f.ping <= 0 && !(c?.live && c.err < s.err)) { f.ping = s.ping; f.until = w.time + 2; ping(w, o, f); return; }
  if (!f.until || w.time < f.until) return;
  if (c) { f.idle = false; if (dist(o, c) > 1500) { f.post = beside(w, o, f, c); leave('go'); } return; }
  const far = f.idle ? undefined : [...w.contacts[o.side].values()].find((k) => k.domain === 'sub' && k.live && k.err < 900 && dist(k, o) < HELO.ping);
  if (far) { f.idle = true; w.log(o.side, `${callsign(o)}: submarine outside the search area`, 'good', far); }
  // Nothing here. The next place is on a ring around the first, out of reach of rockets as far as the crew knows.
  for (let i = 0; i <= s.hops; i++) {
    f.hop = (f.hop + 1) % (s.hops + 1); const a = f.hop * (TAU / s.hops), p = f.hop ? { x: f.spot.x + Math.cos(a) * 1300, z: f.spot.z + Math.sin(a) * 1300 } : f.spot;
    if (!f.hop && !f.idle) { f.idle = true; w.log(o.side, `${callsign(o)}: nothing found here`, 'info', o); }
    if (plumb(w, p) && dist(w.inside(p), p) < 1 && (!f.hop || !covered(w, o.side, p))) { f.post = p; return leave('go'); }
  }
}

/** Pings under the helicopter. Whoever hears it learns roughly where the helicopter is, but nothing about the ship. @param {World} w @param {Weapon} o @param {Flight} f */
function ping(w, o, f) {
  const at = { x: o.x, z: o.z, depth: o.dome ?? 0 }, foe = enemyOf(o.side), ev = { type: 'ping', r: HELO.ping, own: o.side, air: true }; let found = 0;
  for (const e of w.of(foe)) {
    const d = dist(at, e); if (d >= carries(HELO.ping, at.depth, e.depth) || muffled(w, at, e)) continue;
    const c = reveal(w, o.side, e, 40); c.domain = domainOf(e); if (d < HELO.ping * 0.6) c.cls = e.cls; found++;
  }
  w.tell(o.side, { ...ev, x: o.x, z: o.z }); if (found) w.log(o.side, `${callsign(o)}: ${found} echo${found > 1 ? 'es' : ''}`, 'good', o);

  const { ears, name } = listeners(w, foe, at, HELO.ping / PING.range); if (!ears.length) return;
  const fix = crossing(ears, at), p = guess(at, { ang: f.ang, ...fix });
  if (!f.heard) w.log(foe, `${name}: helicopter sonar, bearing ${String(bearing(headingTo(ears[0], p))).padStart(3, '0')}`, 'warn', p);
  f.heard = { ...p, ...fix };
  const seen = w.of(foe).some((e) => notices(w, e, o)); w.tell(foe, { ...ev, ...(seen ? { x: o.x, z: o.z } : { ...p, ears: ears.map(({ x, z }) => ({ x, z })) }) });
}

/** Flies at the submarine and drops a torpedo just short of it. @param {World} w @param {Weapon} o @param {Flight} f @param {{ rest: number, cone: number }} s @param {number} dt */
function strike(w, o, f, s, dt) {
  const c = [...w.contacts[o.side].values()].find((k) => k.id === f.aim);
  if (!c || c.err > 480 || !o.from?.duty.helo) { f.post = c ? beside(w, o, f, c) : { x: o.x, z: o.z }; if (!plumb(w, f.post)) f.post = f.spot; o.state = 'go'; return; }
  const T = dist(o, c) / HELO.speed + 2, aim = { x: c.x + Math.cos(c.h) * c.v * T, z: c.z + Math.sin(c.h) * c.v * T }, h = headingTo(o, aim);
  fly(w, o, f, { x: aim.x + Math.cos(h) * 200, z: aim.z + Math.sin(h) * 200 }, HELO.cruise * 0.7, dt); if (dist(o, aim) > 190) return;
  const b = o.from.helo; f.fish--; if (b) b.stock--; f.rest = s.rest;
  spawn(w, { side: o.side, kind: 'torpedo', light: true, state: 'drop', x: o.x, z: o.z, y: o.y - 2, h, left: LIGHT_TORPEDO.range, from: o.from, mode: 'search', pattern: 'spiral', path: [], runDepth: HELO.dip - 25, cone: s.cone, fooled: [], contact: c.id });
  w.log(o.side, `${callsign(o)}: torpedo dropped`, 'info', o); f.post = beside(w, o, f, c); o.state = 'go';
}
