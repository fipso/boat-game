import { BUOY, DRAFT, FIX_ERROR, HELO, PERISCOPE, PING, THERMAL_LAYER, TOW, VISUAL_RANGE, KNOT } from '../shared/config.js';
import { bearing, clamp, dist, headingTo, TAU } from '../shared/math.js';
import { MAST } from '../shared/terrain.js';
import { enemyOf } from './world.js';
/** @import { ContactView, Side, UnitClass, UnitSpec, Vec2 } from '../shared/types.js' */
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
 * @property {'surface' | 'sub' | 'land' | null} domain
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
  if (u.spec.land) return 0;
  const f = u.v / (u.spec.knots * KNOT);
  const cavitation = u.spec.sub && u.depth < 60 && f > 0.75 ? 0.35 : 0;
  return u.spec.noise * ((u.spec.sub ? 0.1 : 0.4) + 0.9 * f * f) + cavitation + (u.cd.gun > 0 ? 0.3 : 0);
}

/** What is left of a sound between two depths. @param {number} a @param {number} b */
export const layer = (a, b) => (a < THERMAL_LAYER !== b < THERMAL_LAYER ? 0.38 : 1);

/** @param {Unit} u @returns {Contact['domain']} */
export const domainOf = (u) => (u.spec.land ? 'land' : u.spec.sub ? 'sub' : 'surface');
/** Land in the line of sight to something that reaches up to `top`. A fort looks out from the hill it stands on. @param {World} w @param {Unit} u @param {Vec2} o @param {number} top */
export const hidden = (w, u, o, top) => w.terrain.blocked(u, o, top, u.y + MAST);
/** First deep water in front of a fort, null when there is none near by. @param {World} w @param {Vec2} u @param {number} h @returns {Vec2 | null} */
export function shoreline(w, u, h) {
  for (let d = 20; d < 460; d += 20) { const p = { x: u.x + Math.cos(h) * d, z: u.z + Math.sin(h) * d }; if (w.terrain.height(p.x, p.z) < -DRAFT) return p; }
  return null;
}
/** Where a unit listens. A fort has its hydrophones off the beach. @param {World} w @param {Vec2 & { spec?: UnitSpec }} u @param {Vec2} o */
const ear = (w, u, o) => (u.spec?.land ? shoreline(w, u, headingTo(u, o)) ?? u : u);
/** Land keeps the sound of one from the other. @param {World} w @param {Vec2 & { spec?: UnitSpec }} a @param {Vec2 & { spec?: UnitSpec }} b */
export const muffled = (w, a, b) => w.terrain.muffled(ear(w, a, b), ear(w, b, a));

/** Whether a unit notices an enemy weapon. @param {World} w @param {Unit} u @param {Weapon} o */
export function notices(w, u, o) {
  // A submerged submarine only hears a helicopter ping, which is no more than a bearing.
  if (o.kind === 'helo' && u.depth > PERISCOPE + 3) return false;
  if (o.kind === 'torpedo') return o.state !== 'drop' && u.spec.sonar > 0 && dist(u, o) < NOTICE.torpedo && !muffled(w, u, o);
  return dist(u, o) < (!u.radar ? NOTICE.eyes : u.spec.land ? u.spec.radar : NOTICE.radar) && !hidden(w, u, o, o.y);
}

/** Firing gives a vessel away, unless land hides it from every enemy. @param {World} w @param {Unit} u @param {number} err */
export function flash(w, u, err) {
  if (w.units.some((e) => e.side !== u.side && !hidden(w, e, u, u.y + MAST))) reveal(w, enemyOf(u.side), u, err);
}

/**
 * Where a side believes a contact is: off the truth, but always inside the ellipse the player sees.
 * @param {Vec2} e the true place @param {Pick<Contact, 'ang' | 'err' | 'ratio' | 'axis'>} c @returns {Vec2}
 */
export function guess(e, c) {
  const k = c.err <= FIX_ERROR ? 0 : c.err * 0.55, a = Math.cos(c.ang) * k, b = Math.sin(c.ang) * k * c.ratio;
  return { x: e.x + Math.cos(c.axis) * a - Math.sin(c.axis) * b, z: e.z + Math.sin(c.axis) * a + Math.cos(c.axis) * b };
}

/** @param {World} w @param {number} dt */
export function stepSensors(w, dt) {
  const pass = Math.floor(w.time / EVERY) !== Math.floor((w.time - dt) / EVERY);
  for (const side of /** @type {Side[]} */ (['blue', 'red'])) {
    if (pass) for (const e of w.units) if (e.side !== side) sense(w, side, e);
    for (const [id, c] of w.contacts[side]) {
      if (c.live) {
        c.ang += dt * 0.05;
        const p = guess(c.unit, c); c.x += (p.x - c.x) * Math.min(1, dt * 2.5); c.z += (p.z - c.z) * Math.min(1, dt * 2.5);
        if (c.err <= FIX_ERROR) { c.x = c.unit.x; c.z = c.unit.z; }
        if (c.err < 500) { c.h = c.unit.h; c.v = c.unit.v; }
      } else if (c.domain !== 'land') { // a fort stays where it was found
        c.x += Math.cos(c.h) * c.v * dt * 0.7; c.z += Math.sin(c.h) * c.v * dt * 0.7;
        const grow = (9 + c.v * 0.55) * dt; c.ratio = Math.min(1, (c.err * c.ratio + grow) / (c.err + grow)); c.err += grow;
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
    if ((shallow && (u.depth <= PERISCOPE + 3) && d < VISUAL_RANGE * (e.spec.sub ? 0.6 : 1) && !hidden(w, u, e, e.y + MAST))
      || (u.radar && !e.spec.sub && d < u.spec.radar && !hidden(w, u, e, e.y + MAST))) {
      err = Math.min(err, d < 4500 ? 20 : 40); ratio = 1; sees = true; by ??= { kind: 'ship', name: u.name, from: u };
    }
    const rush = u.v ? (u.v / (u.spec.knots * KNOT)) ** 1.5 : 0, tail = u.tow?.out === 1 ? TOW.sonar * (1 - 0.35 * rush) * layer(u.tow.depth, e.depth) : 0;
    // The tail and the hull hear for the same crew, so the better of the two counts.
    const range = noise * Math.max(u.spec.sonar * (1 - 0.65 * rush) * layer(u.depth, e.depth), tail);
    if (d < range && !muffled(w, u, e)) {
      ears++; const q = clamp(d / range, 0.15, 1), mine = Math.max(70, d * 0.32 * q);
      if (mine < err) { err = mine; ratio = 0.4; axis = headingTo(u, e); by ??= { kind: 'ship', name: u.name, from: u }; }
    }
  }
  let k = 0;
  for (const b of w.weapons) {
    if (b.side !== side || (b.kind !== 'buoy' && b.kind !== 'helo')) continue;
    const helo = b.kind === 'helo', d = dist(b, e), name = helo ? `${b.from?.name}'s helicopter` : `Buoy ${++k}`;
    if (helo && shallow && d < VISUAL_RANGE * (e.spec.sub ? 0.6 : 1) && !w.terrain.blocked(b, e, e.y + MAST, b.y)) { err = Math.min(err, 20); ratio = 1; sees = true; by ??= { kind: 'ship', name, from: b }; }
    const range = helo ? (b.dome ? HELO.sonar * noise * layer(b.dome, e.depth) : 0) : BUOY.sonar * noise * layer(60, e.depth) * 1.25;
    if (d < range && !w.terrain.muffled(b, e)) {
      ears++; if (!helo) b.hears = Math.max(b.hears ?? 0, 1 - d / range); buoyBearing = headingTo(b, e);
      const mine = Math.max(60, d * 0.36);
      if (mine < err) { err = mine; ratio = 0.45; axis = buoyBearing; }
      by ??= { kind: 'buoy', name, from: b };
    }
  }
  // Electronic listening: a radar can be heard far beyond the range it sees. Only vessels carry the gear.
  if (e.radar && err > 700) for (const u of w.of(side)) if (u.depth <= PERISCOPE + 3 && dist(u, e) < 11000 && !hidden(w, u, e, e.y + MAST)) {
    const d = dist(u, e), mine = Math.max(500, d * 0.12); if (mine < err) { err = mine; ratio = 0.35; axis = headingTo(u, e); by ??= { kind: 'ship', name: u.name, from: u }; }
  }
  if (!sees && ears === 2) { err *= 0.45; ratio = 0.7; }
  if (!sees && ears >= 3) { err = Math.min(err * 0.2, 90); ratio = 1; }

  const list = w.contacts[side], old = list.get(e.id);
  if (err === Infinity || !by) { if (old) { old.live = false; old.dwell = 0; } return; }
  const c = old ?? add(w, side, e, err, ratio, axis);
  if (!old) w.log(side, `${by.name}: contact, bearing ${String(bearing(headingTo(by.from, e))).padStart(3, '0')}`, 'info', c);
  c.live = true; c.seen = w.time; c.dwell += EVERY;
  if (!sees) err = Math.max(55, err / (1 + c.dwell / 22));
  if (e.spec.land) err = Math.min(err, c.err); // it cannot have moved, so what was learned still holds
  c.err = err < c.err ? c.err + (err - c.err) * 0.4 : Math.min(c.err + 25, err);
  c.ratio = ratio; c.axis = axis;
  if (sees || c.err < 700 || e.spec.land) c.domain = domainOf(e);
  if ((sees && c.err < 160) || (c.err < 130 && c.dwell > 14)) c.cls = e.cls;
}

/** @param {World} w @param {Side} side @param {Unit} e @param {number} err @param {number} [ratio] @param {number} [axis] @returns {Contact} */
function add(w, side, e, err, ratio = 1, axis = 0) {
  const ang = w.rand() * TAU;
  /** @type {Contact} */
  const c = { id: `c${w.nextId++}`, unit: e, ...guess(e, { ang, err, ratio, axis }), ang, err, ratio, axis, cls: null, domain: null, h: e.h, v: 0, live: true, seen: w.time, dwell: 0 };
  w.contacts[side].set(e.id, c);
  return c;
}

/** Something gave a unit away, such as a shot or an echo. @param {World} w @param {Side} side @param {Unit} e @param {number} err */
export function reveal(w, side, e, err) {
  const c = w.contacts[side].get(e.id) ?? add(w, side, e, err);
  c.seen = w.time;
  if (err < c.err) {
    c.err = err; c.ratio = 1; c.h = e.h; c.v = e.v;
    Object.assign(c, guess(e, c));
  }
  return c;
}

/** How far a ping carries between two depths. @param {number} range @param {number} a @param {number} b */
export const carries = (range, a, b) => range * (layer(a, b) < 1 ? PING.layer : 1);

/** Active sonar finds everything nearby, and everyone in earshot learns roughly where it came from. @param {World} w @param {Unit} u */
export function sensePing(w, u) {
  w.tell(u.side, { type: 'ping', x: u.x, z: u.z, r: PING.range, own: u.side });
  let found = 0;
  for (const e of w.of(enemyOf(u.side))) {
    const d = dist(u, e); if (d >= carries(PING.range, u.depth, e.depth) || muffled(w, u, e)) continue;
    const c = reveal(w, u.side, e, 40); c.domain = domainOf(e); if (d < PING.range * 0.6) c.cls = e.cls; found++;
  }
  overhear(w, enemyOf(u.side), u);
  w.log(u.side, found ? `${u.name}: ${found} echo${found > 1 ? 'es' : ''}` : `${u.name}: no echo`, found ? 'good' : 'info', u);
}

/**
 * Everyone on a side who hears a ping, and the name of the first. A towed sonar and that of a helicopter listen from their own depth.
 * @param {World} w @param {Side} side @param {Vec2 & { depth: number }} at @param {number} [k] how far it carries next to a ship's
 * @returns {{ ears: Vec2[], name: string }}
 */
export function listeners(w, side, at, k = 1) {
  const deep = (/** @type {Unit} */ o) => (o.tow?.out === 1 && layer(o.tow.depth, at.depth) === 1 ? o.tow.depth : o.depth);
  const ships = w.units.filter((o) => o.side === side && o.spec.sonar > 0 && dist(o, at) < carries(PING.heard * k, deep(o), at.depth) && !muffled(w, o, at));
  const others = w.weapons.filter((o) => o.side === side && (o.kind === 'buoy' ? o.state !== 'air' && dist(o, at) < carries(BUOY.heard * k, 60, at.depth) : o.kind === 'helo' && !!o.dome && dist(o, at) < carries(PING.heard * k, o.dome, at.depth)) && !w.terrain.muffled(o, at));
  return { ears: [...ships, ...others], name: ships[0]?.name ?? (others[0]?.kind === 'helo' ? `${others[0].from?.name}'s helicopter` : 'Buoy') };
}
/** The ellipse those listeners put around a ping. @param {Vec2[]} ears @param {Vec2} at @returns {{ err: number, ratio: number, axis: number }} */
export function crossing(ears, at) {
  // Adds up what each one knows as an inverse covariance [xx, xz; xz, zz]. Its axes are those of the ellipse.
  let xx = 0, xz = 0, zz = 0;
  for (const o of ears) {
    const d = Math.max(1, dist(o, at)), h = headingTo(o, at), c = Math.cos(h), s = Math.sin(h), along = (d * PING.far) ** -2, across = (d * PING.wide) ** -2;
    xx += along * c * c + across * s * s; zz += along * s * s + across * c * c; xz += (along - across) * c * s;
  }
  const mid = (xx + zz) / 2, spread = Math.hypot((xx - zz) / 2, xz);
  const err = Math.max(PING.close, (mid - spread) ** -0.5);
  return { err, ratio: Math.max(PING.close, (mid + spread) ** -0.5) / err, axis: (Math.atan2(2 * xz, xx - zz) + Math.PI) / 2 };
}

/**
 * What a side makes of an enemy's ping. Each listener knows the direction well and the distance badly,
 * so one alone gets a long ellipse. Only bearings that cross pin the ship down: listeners close
 * together, or in a row with it, hardly help each other.
 * @param {World} w @param {Side} side @param {Unit} u the one that pinged
 */
function overhear(w, side, u) {
  const { ears, name } = listeners(w, side, u); if (!ears.length) return;
  const { err, ratio, axis } = crossing(ears, u), old = w.contacts[side].get(u.id), c = old ?? add(w, side, u, err, ratio, axis);
  // `ang` stays, so the guess is wrong the same way every time. Otherwise a few pings would average out to the true place.
  const p = guess(u, { ang: c.ang, err, ratio, axis });
  c.seen = w.time;
  if (!old) {
    c.live = false; c.h = 0; // heard once, nobody is tracking it
    w.log(side, `${name}: ping, bearing ${String(bearing(headingTo(ears[0], p))).padStart(3, '0')}`, 'warn', p);
  }
  if (!old || err < c.err || err * err * ratio < c.err * c.err * c.ratio) { Object.assign(c, p, { err, ratio, axis }); if (err < 500) { c.h = u.h; c.v = u.v; } }
  // The effect must not say more than the contact does, so the true place is only for those who see the ship.
  const seen = c.live && c.err <= FIX_ERROR;
  w.tell(side, { type: 'ping', ...(seen ? { x: u.x, z: u.z } : { ...p, ears: ears.map(({ x, z }) => ({ x, z })) }), r: PING.range, own: u.side });
}

/** @param {World} w @param {Contact} c @returns {ContactView} */
export function contactView(w, c) {
  const near = c.live && c.err <= FIX_ERROR, moving = c.err < 500 || !c.live;
  return {
    id: c.id, x: c.x, z: c.z, err: c.err, ratio: c.ratio, axis: c.axis, cls: c.cls, domain: c.domain,
    h: moving ? c.h : 0, v: moving ? c.v : 0, depth: near ? c.unit.depth : 0, live: c.live, age: Math.max(0, w.time - c.seen),
    hp: near ? c.unit.hp / c.unit.spec.hp : null, ...(near && c.unit.helo ? { away: !!c.unit.helo.out || c.unit.helo.lost } : {}),
  };
}

