import { BUOY, FIX_ERROR, PERISCOPE, PING, THERMAL_LAYER, VISUAL_RANGE, KNOT } from '../shared/config.js';
import { bearing, clamp, dist, headingTo, TAU } from '../shared/math.js';
import { enemyOf } from './world.js';
/** @import { ContactView, Side, UnitClass, Vec2 } from '../shared/types.js' */
/** @import { Weapon } from './weapons.js' */
/** @import { Unit, World } from './world.js' */

/**
 * What a side knows about one enemy. The true position never leaves the server unless the
 * uncertainty is small enough that the player would see the ship anyway.
 *
 * @typedef {object} Contact
 * @property {string} id
 * @property {Unit} unit
 * @property {number} x        Best guess, already offset by the error.
 * @property {number} z
 * @property {number} ang      Direction of the current error.
 * @property {number} err
 * @property {number} ratio
 * @property {number} axis
 * @property {UnitClass | null} cls
 * @property {'surface' | 'sub' | null} domain
 * @property {number} h
 * @property {number} v
 * @property {boolean} live
 * @property {number} seen
 * @property {number} dwell
 */

const EVERY = 0.5;
/** How far off a weapon is noticed: a torpedo by its sound, a missile by radar or by eye. */
const NOTICE = { torpedo: 2500, radar: 4200, eyes: 1500 };

/** How loud a unit is right now. @param {Unit} u */
export function loudness(u) {
  const f = u.v / (u.spec.knots * KNOT);
  const cavitation = u.spec.sub && u.depth < 60 && f > 0.75 ? 0.35 : 0;
  return u.spec.noise * ((u.spec.sub ? 0.1 : 0.4) + 0.9 * f * f) + cavitation + (u.cd.gun > 0 ? 0.3 : 0);
}

/** @param {number} a @param {number} b */
const layer = (a, b) => (a < THERMAL_LAYER !== b < THERMAL_LAYER ? 0.38 : 1);

/** Whether a vessel notices an enemy weapon. @param {World} w @param {Unit} u @param {Weapon} o */
export function notices(w, u, o) {
  return o.kind === 'torpedo' ? dist(u, o) < NOTICE.torpedo && !w.terrain.muffled(u, o) : dist(u, o) < (u.radar ? NOTICE.radar : NOTICE.eyes) && !w.terrain.blocked(u, o, o.y);
}

/** Firing gives a vessel away, unless land hides it from every enemy. @param {World} w @param {Unit} u @param {number} err */
export function flash(w, u, err) {
  if (w.units.some((e) => e.side !== u.side && !w.terrain.blocked(e, u))) reveal(w, enemyOf(u.side), u, err);
}

/** @param {World} w @param {number} dt */
export function stepSensors(w, dt) {
  const pass = Math.floor(w.time / EVERY) !== Math.floor((w.time - dt) / EVERY);
  for (const side of /** @type {Side[]} */ (['blue', 'red'])) {
    if (pass) for (const e of w.units) if (e.side !== side) sense(w, side, e);
    for (const [id, c] of w.contacts[side]) {
      if (c.live) {
        c.ang += dt * 0.05;
        const k = c.err <= FIX_ERROR ? 0 : c.err * 0.55;
        c.x += (c.unit.x + Math.cos(c.ang) * k - c.x) * Math.min(1, dt * 2.5);
        c.z += (c.unit.z + Math.sin(c.ang) * k - c.z) * Math.min(1, dt * 2.5);
        if (c.err <= FIX_ERROR) { c.x = c.unit.x; c.z = c.unit.z; }
        if (c.err < 500) { c.h = c.unit.h; c.v = c.unit.v; }
      } else {
        c.x += Math.cos(c.h) * c.v * dt * 0.7; c.z += Math.sin(c.h) * c.v * dt * 0.7;
        c.err += (9 + c.v * 0.55) * dt; c.ratio = Math.min(1, c.ratio + dt * 0.03);
        if (c.err > 2400 || w.time - c.seen > 150) w.contacts[side].delete(id);
      }
    }
  }
}

/** @param {World} w @param {Side} side @param {Unit} e */
function sense(w, side, e) {
  const noise = Math.pow(loudness(e), 0.7), shallow = e.depth <= PERISCOPE + 3;
  let err = Infinity, ratio = 1, axis = 0, ears = 0, sees = false, buoyBearing = 0;
  /** @type {{ kind: 'buoy' | 'ship', name: string, from: Vec2 } | null} */
  let by = null;

  for (const u of w.units) {
    if (u.side !== side) continue;
    const d = dist(u, e);
    if ((shallow && (u.depth <= PERISCOPE + 3) && d < VISUAL_RANGE * (e.spec.sub ? 0.6 : 1) && !w.terrain.blocked(u, e))
      || (u.radar && !e.spec.sub && d < u.spec.radar && !w.terrain.blocked(u, e))) {
      err = Math.min(err, d < 4500 ? 20 : 40); ratio = 1; sees = true; by ??= { kind: 'ship', name: u.name, from: u };
    }
    const self = 1 - 0.65 * (u.v / (u.spec.knots * KNOT)) ** 1.5;
    const range = u.spec.sonar * noise * self * layer(u.depth, e.depth);
    if (d < range && !w.terrain.muffled(u, e)) {
      ears++; const q = clamp(d / range, 0.15, 1), mine = Math.max(70, d * 0.32 * q);
      if (mine < err) { err = mine; ratio = 0.4; axis = headingTo(u, e); by ??= { kind: 'ship', name: u.name, from: u }; }
    }
  }
  let k = 0;
  for (const b of w.weapons) {
    if (b.kind !== 'buoy') continue;
    if (b.side !== side) continue;
    k++;
    const d = dist(b, e), range = BUOY.sonar * noise * layer(60, e.depth) * 1.25;
    if (d < range && !w.terrain.muffled(b, e)) {
      ears++; b.hears = Math.max(b.hears ?? 0, 1 - d / range); buoyBearing = headingTo(b, e);
      const mine = Math.max(60, d * 0.36);
      if (mine < err) { err = mine; ratio = 0.45; axis = buoyBearing; }
      by ??= { kind: 'buoy', name: `Buoy ${k}`, from: b };
    }
  }
  // Electronic listening: a radar can be heard far beyond the range it sees.
  if (e.radar && err > 700) for (const u of w.units) if (u.side === side && u.depth <= PERISCOPE + 3 && dist(u, e) < 11000 && !w.terrain.blocked(u, e)) {
    const d = dist(u, e), mine = Math.max(500, d * 0.12); if (mine < err) { err = mine; ratio = 0.35; axis = headingTo(u, e); by ??= { kind: 'ship', name: u.name, from: u }; }
  }
  if (!sees && ears === 2) { err *= 0.45; ratio = 0.7; }
  if (!sees && ears >= 3) { err = Math.min(err * 0.2, 90); ratio = 1; }

  const list = w.contacts[side], old = list.get(e.id);
  if (err === Infinity || !by) { if (old) { old.live = false; old.dwell = 0; } return; }
  const c = old ?? add(w, side, e, err);
  if (!old) w.log(side, `${by.name}: contact, bearing ${String(bearing(headingTo(by.from, e))).padStart(3, '0')}`, 'info', c);
  c.live = true; c.seen = w.time; c.dwell += EVERY;
  if (!sees) err = Math.max(55, err / (1 + c.dwell / 22));
  c.err = err < c.err ? c.err + (err - c.err) * 0.4 : Math.min(c.err + 25, err);
  c.ratio = ratio; c.axis = axis;
  if (sees || c.err < 700) c.domain = e.spec.sub ? 'sub' : 'surface';
  if ((sees && c.err < 160) || (c.err < 130 && c.dwell > 14)) c.cls = e.cls;
}

/** @param {World} w @param {Side} side @param {Unit} e @param {number} err @returns {Contact} */
function add(w, side, e, err) {
  const ang = w.rand() * TAU;
  /** @type {Contact} */
  const c = { id: `c${w.nextId++}`, unit: e, x: e.x + Math.cos(ang) * err * 0.55, z: e.z + Math.sin(ang) * err * 0.55, ang, err, ratio: 1, axis: 0, cls: null, domain: null, h: e.h, v: 0, live: true, seen: w.time, dwell: 0 };
  w.contacts[side].set(e.id, c);
  return c;
}

/** Something gave a unit away, such as a shot or a ping. @param {World} w @param {Side} side @param {Unit} e @param {number} err */
export function reveal(w, side, e, err) {
  const c = w.contacts[side].get(e.id) ?? add(w, side, e, err);
  c.seen = w.time;
  if (err < c.err) {
    c.err = err; c.ratio = 1; c.h = e.h; c.v = e.v;
    const k = err <= FIX_ERROR ? 0 : err * 0.55; c.x = e.x + Math.cos(c.ang) * k; c.z = e.z + Math.sin(c.ang) * k;
  }
  return c;
}

/** Active sonar finds everything nearby and tells everyone where you are. @param {World} w @param {Unit} u */
export function sensePing(w, u) {
  w.show({ type: 'ping', x: u.x, z: u.z, r: PING.range, own: u.side }, u.side);
  let found = 0;
  for (const e of w.units) {
    if (e.side === u.side) continue;
    const d = dist(u, e); if (d >= PING.range * 2 || w.terrain.muffled(u, e)) continue;
    if (d < PING.range * (layer(u.depth, e.depth) < 1 ? 0.55 : 1)) {
      const c = reveal(w, u.side, e, 40); c.domain = e.spec.sub ? 'sub' : 'surface'; if (d < PING.range * 0.6) c.cls = e.cls; found++;
    }
    reveal(w, enemyOf(u.side), u, 60);
  }
  w.log(u.side, found ? `${u.name}: ${found} echo${found > 1 ? 'es' : ''}` : `${u.name}: no echo`, found ? 'good' : 'info', u);
}

/** @param {World} w @param {Contact} c @returns {ContactView} */
export function contactView(w, c) {
  const near = c.live && c.err <= FIX_ERROR, moving = c.err < 500 || !c.live;
  return {
    id: c.id, x: c.x, z: c.z, err: c.err, ratio: c.ratio, axis: c.axis, cls: c.cls, domain: c.domain,
    h: moving ? c.h : 0, v: moving ? c.v : 0, depth: near ? c.unit.depth : 0, live: c.live, age: Math.max(0, w.time - c.seen),
    hp: near ? c.unit.hp / c.unit.spec.hp : null,
  };
}

