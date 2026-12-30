import { UNITS } from '../../shared/config.js';
import { bearing, dist, headingTo, TAU } from '../../shared/math.js';
/** @import { ShipClass, UnitView, Vec2, WeaponView } from '../../shared/types.js' */

/** Everything the phone layout works out without touching the page. */

/** The buttons under the right thumb, the ones used most nearest to it. Ping and crew are what every vessel has, and sit below them. */
const KEYS = /** @type {const} */ (['torpedo', 'missile', 'gun', 'buoy', 'helo', 'tow']);
/** Those that stand on the right when they share a row, so they are found on the same side on most vessels. @type {Set<string>} */
const RIGHT = new Set(['missile', 'buoy', 'tow']);
/** @typedef {typeof KEYS[number] | 'ping' | 'crew'} Key */
/** @typedef {{ x0: number, y0: number, x1: number, y1: number }} Rect */

/** @param {ShipClass} cls @param {Key} key */
export function has(cls, key) {
  const s = UNITS[cls]; return key === 'torpedo' ? s.tubes > 0 : key === 'missile' ? s.missiles > 0 : key === 'gun' ? s.gun > 0 : key === 'buoy' ? s.buoys > 0 : key === 'helo' ? !!s.pad : key === 'tow' ? !!s.tow : true;
}
/**
 * Stacks the buttons of a vessel in two columns from the bottom up, without gaps. One that is left over takes the whole row.
 * @param {ShipClass} cls @returns {{ key: Key, col: number, row: number, wide: boolean }[]}
 */
export function places(cls) {
  /** @type {Key[][]} */
  const rows = [['ping', 'crew']], keys = KEYS.filter((k) => has(cls, k));
  for (let i = 0; i < keys.length; i += 2) { const [a, b] = keys.slice(i, i + 2); rows.unshift(b && RIGHT.has(a) && !RIGHT.has(b) ? [b, a] : b ? [a, b] : [a]); }
  return rows.flatMap((r, row) => r.map((key, col) => ({ key, col, row, wide: r.length === 1 })));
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
/**
 * Whether the browser already keeps the page out of the notch. Chrome on iPhones does, and still tells the page to stay
 * clear of it, so the plates would do so twice. A bar beside the page is never as wide as a notch on both sides.
 * @param {number} width of the page @param {{ width: number, height: number }} screen @param {number} notch how wide the browser says it is
 */
export const boxed = (width, screen, notch) => notch > 0 && Math.max(screen.width, screen.height) - width >= notch * 2 - 1;
/** Where to look at the start, so the vessels stand between the thumb plates and as large as they can. @param {Vec2[]} group @param {{ width: number, height: number }} screen */
export function opening(group, { width, height }) {
  const span = (/** @type {number[]} */ v) => ({ mid: (Math.min(...v) + Math.max(...v)) / 2, len: Math.max(...v) - Math.min(...v) }), x = span(group.map((u) => u.x)), z = span(group.map((u) => u.z));
  // Pixels the plates take on each side, and metres that stay free around the outermost vessels.
  const l = 194, r = 146, t = 58, b = 16, k = Math.min((width - l - r) / (x.len + 240), (height - t - b) / (z.len + 150)), H = Math.min(Math.max(height / k, 440), 1600), m = H / height;
  return { x: x.mid - ((l - r) / 2) * m, z: z.mid - ((t - b) / 2) * m, H };
}
