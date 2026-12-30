import { UNITS } from '../../shared/config.js';
import { bearing, dist, headingTo, TAU } from '../../shared/math.js';
/** @import { ShipClass, UnitView, Vec2, WeaponView } from '../../shared/types.js' */

/** Everything the phone layout works out without touching the page. */

/** The buttons under the right thumb, top row first. What few vessels have is at the top, where a gap does not show. */
const KEYS = /** @type {const} */ (['helo', 'tow', 'torpedo', 'missile', 'gun', 'buoy']);
/** @typedef {typeof KEYS[number] | 'ping' | 'crew'} Key */
/** @typedef {{ x0: number, y0: number, x1: number, y1: number }} Rect */

/** @param {ShipClass} cls @param {Key} key */
export function has(cls, key) {
  const s = UNITS[cls]; return key === 'torpedo' ? s.tubes > 0 : key === 'missile' ? s.missiles > 0 : key === 'gun' ? s.gun > 0 : key === 'buoy' ? s.buoys > 0 : key === 'helo' ? !!s.pad : key === 'tow' ? !!s.tow : true;
}
/**
 * Gives every button of a fleet its own place in two columns, so none of them moves when another vessel is
 * picked. Ping and crew are what every vessel has, and sit in the lowest row.
 * @param {ShipClass[]} fleet @returns {{ key: Key, col: number, row: number }[]}
 */
export function places(fleet) {
  /** @type {Key[]} */
  const keys = KEYS.filter((k) => fleet.some((c) => has(c, k))); const rows = Math.ceil(keys.length / 2);
  // With an odd number the gap is at the top left, furthest from the thumb.
  return [...keys.map((key, i) => { const n = i + (keys.length % 2); return { key, col: n % 2, row: Math.floor(n / 2) }; }), { key: /** @type {Key} */ ('ping'), col: 0, row: rows }, { key: /** @type {Key} */ ('crew'), col: 1, row: rows }];
}

/**
 * What is coming at the fleet, for the alarm: how many of the kind that arrives first, and the one that is nearest.
 * @param {UnitView[]} units @param {WeaponView[]} weapons
 * @returns {{ kind: 'torpedo' | 'missile', count: number, at: WeaponView, unit: UnitView, bearing: number } | null}
 */
export function threat(units, weapons) {
  const foes = weapons.filter((w) => !w.own && (w.kind === 'torpedo' || w.kind === 'missile')); if (!foes.length || !units.length) return null;
  const all = foes.map((at) => { const unit = units.reduce((a, b) => (dist(b, at) < dist(a, at) ? b : a)); return { at, unit, eta: dist(unit, at) / (at.kind === 'missile' ? 300 : 74) }; }).sort((a, b) => a.eta - b.eta), { at, unit } = all[0];
  return { kind: /** @type {'torpedo' | 'missile'} */ (at.kind), count: foes.filter((w) => w.kind === at.kind).length, at, unit, bearing: bearing(headingTo(unit, at)) };
}

/** Angles of `n` choices around a wheel, starting at the top. @param {number} n */
export const around = (n) => Array.from({ length: n }, (_, i) => (i / n) * TAU - Math.PI / 2);

/** @param {{ x: number, y: number }} p @param {Rect[]} plates */
export const covered = (p, plates) => plates.some((r) => p.x > r.x0 && p.x < r.x1 && p.y > r.y0 && p.y < r.y1);
/**
 * Moves a marker out from under the thumb plates, along the line to the middle of the screen it points away from.
 * @param {{ x: number, y: number }} p @param {{ x: number, y: number }} mid @param {Rect[]} plates @param {number} [gap] @returns {{ x: number, y: number }}
 */
export function aside(p, mid, plates, gap = 14) {
  let out = p;
  // Plates stand next to each other, so clear of one it can still be under the next.
  for (let round = 0; round < plates.length; round++) for (const r of plates) {
    const x0 = r.x0 - gap, x1 = r.x1 + gap, y0 = r.y0 - gap, y1 = r.y1 + gap; if (!(out.x > x0 && out.x < x1 && out.y > y0 && out.y < y1)) continue;
    const dx = mid.x - out.x, dy = mid.y - out.y, k = Math.min(dx > 0 ? (x1 - out.x) / dx : dx < 0 ? (x0 - out.x) / dx : Infinity, dy > 0 ? (y1 - out.y) / dy : dy < 0 ? (y0 - out.y) / dy : Infinity);
    if (k < 1) out = { x: out.x + dx * k, y: out.y + dy * k };
  }
  return out;
}
/** Where to look so that a threat and the vessel it is coming for are both in view, and from how high. @param {Vec2} a @param {Vec2} b @param {number} H now */
export const frame = (a, b, H) => ({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, H: Math.min(Math.max(H, dist(a, b) * 2.2), 9000) });
