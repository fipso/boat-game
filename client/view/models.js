import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { UNITS } from '../../shared/config.js';
/** @import { UnitClass } from '../../shared/types.js' */

/**
 * Ships are built in code: +x is the bow, y = 0 the waterline, one unit is one metre.
 * Everything is merged into one vertex-coloured mesh per class; turrets stay separate so they can train.
 */

const HAZE = 0xb1bbc0, PALE = 0xd0d7da, DECK = 0x8b969d, DARK = 0x4a565d, GLASS = 0x26343c, WHITE = 0xeef2f3, BLACK = 0x2a343a, FIN = 0x333f47;

/** @param {THREE.BufferGeometry} g @param {number} color */
function paint(g, color) {
  const n = g.index ? g.toNonIndexed() : g, c = new THREE.Color(color), count = n.attributes.position.count, a = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) c.toArray(a, i * 3);
  n.setAttribute('color', new THREE.BufferAttribute(a, 3));
  n.deleteAttribute('uv'); n.computeVertexNormals();
  return n;
}
/** @param {number[]} pos flat triangle list @param {number} color */
function mesh(pos, color) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); return paint(g, color); }

/**
 * Block with sloped sides, the basic shape of every modern superstructure.
 * @param {number} x @param {number} y @param {number} z @param {number} l @param {number} h @param {number} w @param {number} color
 * @param {{ fore?: number, aft?: number, side?: number }} [slope]  How far each top edge leans in.
 */
function block(x, y, z, l, h, w, color, { fore = 0, aft = 0, side = 0 } = {}) {
  const a = [x + l / 2, y, z + w / 2], b = [x + l / 2, y, z - w / 2], c = [x - l / 2, y, z - w / 2], d = [x - l / 2, y, z + w / 2];
  const A = [x + l / 2 - fore, y + h, z + w / 2 - side], B = [x + l / 2 - fore, y + h, z - w / 2 + side], C = [x - l / 2 + aft, y + h, z - w / 2 + side], D = [x - l / 2 + aft, y + h, z + w / 2 - side];
  const q = (/** @type {number[]} */ p, /** @type {number[]} */ r, /** @type {number[]} */ s, /** @type {number[]} */ t) => [...p, ...r, ...s, ...p, ...s, ...t];
  return mesh([...q(a, b, B, A), ...q(b, c, C, B), ...q(c, d, D, C), ...q(d, a, A, D), ...q(A, B, C, D)], color);
}
/** @param {number} x @param {number} y @param {number} z @param {number} r @param {number} color */
const dome = (x, y, z, r, color = WHITE) => paint(new THREE.SphereGeometry(r, 10, 7).translate(x, y, z), color);
/** @param {number} x @param {number} y @param {number} z @param {number} r0 @param {number} r1 @param {number} h @param {number} color */
const post = (x, y, z, r0, r1, h, color) => paint(new THREE.CylinderGeometry(r1, r0, h, 8).translate(x, y + h / 2, z), color);
/** Vertical launch cells. @param {number} x @param {number} y @param {number} nx @param {number} nz */
function cells(x, y, nx, nz) {
  const out = [block(x, y, 0, nx * 2 + 1.4, 0.5, nz * 2 + 1.4, PALE)];
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) out.push(block(x + (i - (nx - 1) / 2) * 2, y + 0.5, (k - (nz - 1) / 2) * 2, 1.5, 0.28, 1.5, DARK));
  return out;
}
/** Helicopter deck markings. @param {number} x @param {number} y @param {number} l @param {number} w */
function pad(x, y, l, w) {
  const line = (/** @type {number} */ px, /** @type {number} */ pz, /** @type {number} */ a, /** @type {number} */ b) => block(px, y, pz, a, 0.08, b, WHITE);
  return [
    paint(new THREE.RingGeometry(w * 0.27, w * 0.27 + 0.6, 28).rotateX(-Math.PI / 2).translate(x, y + 0.12, 0), WHITE),
    line(x, w / 2, l, 0.4), line(x, -w / 2, l, 0.4), line(x - l / 2, 0, 0.4, w), line(x + l / 2, 0, 0.4, w), line(x, 0, l, 0.3),
    line(x, 1.6, 3.6, 0.6), line(x, -1.6, 3.6, 0.6), line(x, 0, 0.6, 3.4),
  ];
}

/**
 * Hull lofted from deck and waterline outlines.
 * @param {number} L @param {number} B @param {{ deck: number, rise: number, stern: number, entry: number }} o
 */
function hull(L, B, o) {
  const N = 30, half = B / 2;
  /** @param {number} u @param {number} from @param {number} pow */
  const plan = (u, from, pow) => u < 0.3 ? o.stern + (1 - o.stern) * Math.sin((u / 0.3) * Math.PI / 2) : u < from ? 1 : Math.max(0, 1 - ((u - from) / (1 - from)) ** pow);
  /** @type {number[]} */
  const side = [], deck = [];
  const at = (/** @type {number} */ i) => {
    const u = i / N, x = (u - 0.5) * L, y = o.deck + o.rise * Math.max(0, (u - 0.55) / 0.45) ** 2;
    return { x, y, d: half * plan(u, o.entry, 2.1), w: half * 0.88 * plan(u, o.entry - 0.13, 1.75), xw: x - Math.max(0, u - 0.6) * L * 0.075 };
  };
  for (let i = 0; i < N; i++) {
    const a = at(i), b = at(i + 1);
    for (const s of [1, -1]) {
      const wa = [a.xw, -4, a.w * s], wb = [b.xw, -4, b.w * s], da = [a.x, a.y, a.d * s], db = [b.x, b.y, b.d * s];
      side.push(...(s > 0 ? [...wa, ...wb, ...db, ...wa, ...db, ...da] : [...wa, ...db, ...wb, ...wa, ...da, ...db]));
    }
    deck.push(a.x, a.y, a.d, b.x, b.y, b.d, b.x, b.y, -b.d, a.x, a.y, a.d, b.x, b.y, -b.d, a.x, a.y, -a.d);
  }
  const t = at(0);
  side.push(t.x, -4, -t.w, t.x, -4, t.w, t.x, t.y, t.d, t.x, -4, -t.w, t.x, t.y, t.d, t.x, t.y, -t.d);
  return [mesh(side, HAZE), mesh(deck, DECK)];
}

/** @param {number} y @param {number} s */
function gunMount(y, s) {
  return mergeGeometries([block(0, y, 0, 7 * s, 3.4 * s, 5.4 * s, PALE, { fore: 2.4 * s, aft: 0.7 * s, side: 1.1 * s }), paint(new THREE.CylinderGeometry(0.32 * s, 0.4 * s, 10 * s, 6).rotateZ(-Math.PI / 2).translate(7 * s, y + 2 * s, 0), DARK)]);
}
/** Close-in turrets, where the rules place them. Those at the side point outwards. @param {UnitClass} cls */
const turrets = (cls) => UNITS[cls].turrets.flatMap(([x, z, y]) => [post(0, 0, 0, 1.5, 1.3, 1.6, HAZE), block(0, 1.6, 0, 2.4, 1.6, 2.2, WHITE), dome(0, 4, 0, 1.25), paint(new THREE.CylinderGeometry(0.28, 0.28, 3.4, 6).rotateZ(-Math.PI / 2).translate(2.4, 2.4, 0), DARK)]
  .map((g) => g.rotateY(z ? -Math.sign(z) * Math.PI / 2 : x < -10 ? Math.PI : 0).translate(x, y, z)));
/** Deck edge rails and boats, small things that sell the scale. @param {number} x @param {number} y @param {number} z */
const boat = (x, y, z) => block(x, y, z, 7, 1.4, 2.2, 0xd8765a, { fore: 2, side: 0.4 });

/** @typedef {{ body: THREE.BufferGeometry, gun: THREE.BufferGeometry | null, gunAt: number, sub: boolean }} Model */

/** @returns {Model} */
function destroyer() {
  const d = 6.4;
  return {
    sub: false, gunAt: 49, gun: gunMount(d + 1, 1.1), body: mergeGeometries([
      ...hull(155, 20, { deck: d, rise: 4.2, stern: 0.84, entry: 0.55 }), ...cells(33, d + 0.2, 4, 4), post(49, d, 0, 4, 3.6, 1.6, HAZE),
      block(24, d, 0, 5, 3, 9, HAZE, { fore: 1.4, side: 0.8 }), ...turrets('destroyer'),
      block(9, d, 0, 25, 7, 18, HAZE, { fore: 3, aft: 1, side: 1.7 }), block(11, d + 7, 0, 17, 5, 13.5, PALE, { fore: 2.6, aft: 1.4, side: 1.8 }), block(17.6, d + 9.3, 0, 1.4, 1.3, 10.4, GLASS, { fore: 0.7 }),
      block(9, d + 12, 0, 8, 3, 7, HAZE, { fore: 1.6, aft: 1.2, side: 1.4 }), block(5, d + 15, 0, 4.4, 9, 4.4, HAZE, { fore: 1.6, aft: 1.4, side: 1.5 }), post(5, d + 24, 0, 0.5, 0.2, 9, DARK),
      block(5, d + 21, 0, 0.7, 0.5, 13, DARK), block(5, d + 25.5, 0, 0.6, 0.4, 8, DARK), dome(9.6, d + 16.6, 0, 1.6), dome(1, d + 13.4, 4.6, 1.2), dome(1, d + 13.4, -4.6, 1.2),
      block(-9, d, 0, 13, 6, 14, HAZE, { side: 1.2 }), block(-9, d + 6, 0, 8, 5.6, 7.6, PALE, { fore: 1.6, aft: 0.6, side: 1.3 }), block(-9.4, d + 11.6, 0, 4.6, 0.5, 4.2, BLACK),
      block(-26, d, 0, 18, 5.6, 16, HAZE, { aft: 0.8, side: 1.4 }), block(-22, d + 5.6, 0, 8, 5, 7.4, PALE, { fore: 1.4, aft: 0.8, side: 1.3 }), block(-22.4, d + 10.6, 0, 4.4, 0.5, 4, BLACK),
      dome(-15.8, d + 7.6, 0, 1.5), ...cells(-31, d + 5.6, 3, 4), boat(-6, d + 0.6, 8.4), boat(-6, d + 0.6, -8.4), ...pad(-59, d, 27, 14.6),
    ]),
  };
}

/** @returns {Model} */
function frigate() {
  const d = 6;
  return {
    sub: false, gunAt: 40, gun: gunMount(d + 0.6, 0.9), body: mergeGeometries([
      ...hull(124, 16, { deck: d, rise: 3.2, stern: 0.88, entry: 0.52 }), post(40, d, 0, 3.2, 3, 1, HAZE), ...cells(27, d + 0.2, 3, 4),
      block(4, d, 0, 36, 7, 15.2, HAZE, { fore: 6, aft: 1, side: 2 }), block(6, d + 7, 0, 22, 4.4, 10.6, PALE, { fore: 4, aft: 2, side: 1.7 }), block(14.6, d + 8.6, 0, 1.6, 1.2, 8.6, GLASS, { fore: 1 }),
      block(4, d + 11.4, 0, 9, 11, 7.4, HAZE, { fore: 3.2, aft: 3, side: 2.7 }), dome(4, d + 23.4, 0, 2), post(-1.5, d + 11, 0, 0.35, 0.15, 11, DARK),
      block(-10, d + 7, 0, 8, 4.6, 7, PALE, { fore: 1.4, aft: 1, side: 1.4 }), block(-10.4, d + 11.6, 0, 4, 0.5, 3.2, BLACK),
      block(-24, d, 0, 20, 6.4, 14.6, HAZE, { aft: 0.6, side: 1.7 }), ...turrets('frigate'), block(-33.8, d + 0.4, 0, 0.8, 4.8, 8, DARK), boat(-4, d + 0.4, 6.8), boat(-4, d + 0.4, -6.8), ...pad(-48, d, 22, 12.4),
    ]),
  };
}

/** @returns {Model} */
function corvette() {
  const d = 4.6;
  const tubes = [-1, 1].flatMap((s) => [0, 1].map((i) => paint(new THREE.CylinderGeometry(0.95, 0.95, 9, 7).rotateX(Math.PI / 2 - s * 0.24).translate(-9 - i * 2.4, d + 2.6, s * 1.3), PALE)));
  return {
    sub: false, gunAt: 24, gun: gunMount(d + 0.4, 0.72), body: mergeGeometries([
      ...hull(80, 12, { deck: d, rise: 2.6, stern: 0.9, entry: 0.5 }), post(24, d, 0, 2.4, 2.2, 0.8, HAZE),
      block(7, d, 0, 19, 5, 11, HAZE, { fore: 4, aft: 1, side: 1.8 }), block(8, d + 5, 0, 11, 3.4, 7, PALE, { fore: 2.6, aft: 1.4, side: 1.2 }), block(11.8, d + 6.2, 0, 1.4, 1, 5.6, GLASS, { fore: 0.8 }),
      block(5, d + 8.4, 0, 4, 7, 3.6, HAZE, { fore: 1.3, aft: 1.2, side: 1.2 }), dome(5, d + 16.2, 0, 1.3), block(-10, d, 0, 9, 1.8, 6, DARK), ...tubes,
      block(-20, d, 0, 8, 3.2, 8, HAZE, { side: 1 }), block(-20, d + 3.2, 0, 4, 0.5, 3.4, BLACK), ...turrets('corvette'), block(-35, d, 0, 5, 0.6, 8, DARK),
    ]),
  };
}

/** @param {number} L @param {number} r @param {number} color */
function pressureHull(L, r, color) {
  const pts = Array.from({ length: 25 }, (_, i) => { const u = i / 24; return new THREE.Vector2(u < 0.36 ? r * Math.sin((u / 0.36) * Math.PI / 2) ** 0.85 : u < 0.86 ? r : r * Math.sqrt(Math.max(0, 1 - ((u - 0.86) / 0.14) ** 2)), (u - 0.5) * L); });
  return paint(new THREE.LatheGeometry(pts, 16).rotateZ(-Math.PI / 2), color);
}
/** @param {number} x @param {number} l @param {number} span @param {number} angle @param {number} inner */
const fin = (x, l, span, angle, inner) => paint(block(x, inner, 0, l, span, 0.7, FIN, { fore: l * 0.45, side: 0.12 }).rotateX(angle), FIN);

/** @returns {Model} */
function attackSub() {
  return { sub: true, gun: null, gunAt: 0, body: mergeGeometries([
    pressureHull(112, 5.6, BLACK), block(0, 4.9, 0, 78, 0.9, 3.4, FIN, { fore: 6, aft: 10, side: 0.5 }), block(18, 5.2, 0, 14, 6.4, 2.8, FIN, { fore: 3, aft: 1.2, side: 0.5 }),
    fin(34, 4, 5.4, Math.PI / 2, 4.6), fin(34, 4, 5.4, -Math.PI / 2, 4.6), ...[0, 1, 2, 3].map((k) => fin(-46, 7, 7.4, (k * Math.PI) / 2, 1.6)), post(20, 11.4, 0, 0.3, 0.3, 3.4, DARK), post(17, 11.4, 0, 0.4, 0.4, 2.2, DARK),
    ...[-14, -4, 6].map((x) => block(x, 5.7, 0, 1.8, 0.14, 1.8, 0x7f8d95)),
  ]) };
}
/** @returns {Model} */
function dieselSub() {
  return { sub: true, gun: null, gunAt: 0, body: mergeGeometries([
    pressureHull(70, 3.9, 0x36342f), block(2, 3.3, 0, 50, 0.9, 2.8, 0x3f3c36, { fore: 4, aft: 5, side: 0.4 }), block(8, 3.6, 0, 12, 5.2, 2.2, 0x3f3c36, { fore: 1.6, aft: 1.4, side: 0.3 }),
    fin(9, 2.6, 4.4, Math.PI / 2, 1.2).translate(0, 5.8, 0), fin(9, 2.6, 4.4, -Math.PI / 2, 1.2).translate(0, 5.8, 0), ...[0, 1, 2, 3].map((k) => fin(-28, 5, 5.4, Math.PI / 4 + (k * Math.PI) / 2, 1)), post(9, 8.8, 0, 0.25, 0.25, 2.6, DARK),
  ]) };
}

/** @type {Partial<Record<UnitClass, Model>>} */
const cache = {};
const build = { destroyer, frigate, corvette, attackSub, dieselSub };
/** @param {UnitClass} cls @returns {Model} */
export const model = (cls) => (cache[cls] ??= build[cls]());

/** Outline of the hull from above, for ghosts and glyphs. @param {UnitClass} cls @returns {[number, number][]} */
export function outline(cls) {
  const s = UNITS[cls], L = s.length / 2, B = s.beam / 2;
  const half = s.sub ? [[1, 0], [0.97, 0.5], [0.88, 0.9], [0.75, 1], [-0.4, 1], [-0.8, 0.5], [-0.8, 1.7], [-0.92, 1.7], [-0.92, 0.25], [-1, 0]] : [[1, 0], [0.82, 0.38], [0.55, 0.78], [0.3, 0.97], [0.12, 1], [-0.9, 0.95], [-1, 0.86]];
  return /** @type {[number, number][]} */ ([...half.map(([x, y]) => [x * L, y * B]), ...half.slice().reverse().map(([x, y]) => [x * L, -y * B])]);
}

export const torpedoGeometry = () => mergeGeometries([paint(new THREE.CapsuleGeometry(1.1, 15, 4, 10).rotateZ(-Math.PI / 2), 0x3d4a52), paint(new THREE.SphereGeometry(1.15, 10, 6).translate(7.6, 0, 0), 0xe7ecee), fin(-7.4, 2, 2.6, 0, 0.6), fin(-7.4, 2, 2.6, Math.PI / 2, 0.6), fin(-7.4, 2, 2.6, Math.PI, 0.6), fin(-7.4, 2, 2.6, -Math.PI / 2, 0.6)]);
export const missileGeometry = () => mergeGeometries([paint(new THREE.CapsuleGeometry(0.9, 11, 3, 8).rotateZ(-Math.PI / 2), 0xf3f6f7), paint(new THREE.ConeGeometry(0.95, 3, 8).rotateZ(-Math.PI / 2).translate(7.6, 0, 0), 0x55626a), block(-0.5, -0.1, 0, 2.4, 0.25, 8, 0xc9d1d5, { fore: 1.4 }), block(-5.6, -0.1, 0, 1.8, 0.25, 5, 0xc9d1d5, { fore: 1 })]);
export const buoyGeometry = () => mergeGeometries([post(0, -2, 0, 3, 3, 3, 0xf4f7f8), post(0, 1, 0, 3.02, 2.2, 1.6, 0xf0a13c), post(0, 2.6, 0, 0.35, 0.2, 9, 0xf4f7f8)]);
