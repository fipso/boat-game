import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { lerp } from '../../shared/math.js';

/**
 * Building blocks for vessels. Ships are built in code: +x is the bow, +z starboard, y = 0 the
 * waterline, one unit is one metre.
 *
 * Paint follows one rule: decks are dark, deckhouses grey, and weapons nearly white with amber
 * safety lines around them. That keeps the armament the first thing you see at any zoom.
 */
export const DECK = 0x5f6d76, HAZE = 0xa3afb6, PALE = 0xbcc6cb, DARK = 0x3d4950, SOOT = 0x252e34, GLASS = 0x1d2a33, WHITE = 0xf2f5f6, ARMS = 0xe9eef0, AMBER = 0xe8a93a, LINE = 0xd3dade, ORANGE = 0xdc6b43, BLACK = 0x2a343a, FIN = 0x333f47;

/** What a surface is made of. The hull material draws seams, grit or tiles on it, see plating.js. */
export const PLAIN = 0, PLATE = 1, GRIT = 2, TILE = 3, SHINE = 4;

/** @typedef {[number, number, number]} P3 */
/** @typedef {{ fore?: number, aft?: number, side?: number }} Slope  How far each top edge leans in. */
/** @typedef {{ x: number, y: number, z: number, l: number, h: number, w: number, fore: number, aft: number, side: number }} Box */
/** @typedef {'port' | 'star' | 'fore' | 'aft' | 'top'} Face */

/** @param {THREE.BufferGeometry} g @param {number} color @param {number} [surface] @param {boolean} [round] Keep the smooth normals the shape came with. */
export function paint(g, color, surface = PLAIN, round = false) {
  const n = g.index ? g.toNonIndexed() : g, c = new THREE.Color(color), count = n.attributes.position.count, a = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) c.toArray(a, i * 3);
  n.setAttribute('color', new THREE.BufferAttribute(a, 3)); n.setAttribute('aSurf', new THREE.BufferAttribute(new Float32Array(count).fill(surface), 1));
  n.deleteAttribute('uv'); if (!round) n.computeVertexNormals();
  return n;
}
/** @param {number[]} pos flat triangle list @param {number} color @param {number} [surface] */
export function mesh(pos, color, surface) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); return paint(g, color, surface); }
/** @param {P3} a @param {P3} b @param {P3} c @param {P3} d */
const quad = (a, b, c, d) => [...a, ...b, ...c, ...a, ...c, ...d];

/** Smooth skin through a grid of points. @param {P3[][]} rows @param {number} color @param {number} [surface] @param {boolean} [flip] */
export function skin(rows, color, surface, flip = false) {
  const w = rows[0].length, g = new THREE.BufferGeometry(), index = [];
  g.setAttribute('position', new THREE.Float32BufferAttribute(rows.flat(2), 3));
  for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < w - 1; i++) { const a = j * w + i, b = a + 1, c = a + w, d = c + 1; index.push(...(flip ? [a, c, b, b, c, d] : [a, b, c, b, d, c])); }
  g.setIndex(index); g.computeVertexNormals();
  return paint(g, color, surface, true);
}

/**
 * Block with sloped sides, the basic shape of every modern superstructure. Its foot is darker, as if in its own shade.
 * @param {number} x @param {number} y @param {number} z @param {number} l @param {number} h @param {number} w @param {number} color @param {Slope} [slope] @param {number} [surface]
 */
export function block(x, y, z, l, h, w, color, { fore = 0, aft = 0, side = 0 } = {}, surface = PLAIN) {
  /** @type {P3[]} */
  const [a, b, c, d] = [[x + l / 2, y, z + w / 2], [x + l / 2, y, z - w / 2], [x - l / 2, y, z - w / 2], [x - l / 2, y, z + w / 2]];
  /** @type {P3[]} */
  const [A, B, C, D] = [[x + l / 2 - fore, y + h, z + w / 2 - side], [x + l / 2 - fore, y + h, z - w / 2 + side], [x - l / 2 + aft, y + h, z - w / 2 + side], [x - l / 2 + aft, y + h, z + w / 2 - side]];
  const g = mesh([...quad(a, b, B, A), ...quad(b, c, C, B), ...quad(c, d, D, C), ...quad(d, a, A, D), ...quad(A, B, C, D)], color, surface);
  if (h > 0.9) { const p = g.attributes.position, k = g.attributes.color; for (let i = 0; i < p.count; i++) if (p.getY(i) < y + 1e-3) k.setXYZ(i, k.getX(i) * 0.7, k.getY(i) * 0.72, k.getZ(i) * 0.76); }
  return g;
}
/** @param {number} x @param {number} y @param {number} z @param {number} r @param {number} [color] */
export const dome = (x, y, z, r, color = WHITE) => paint(new THREE.SphereGeometry(r, 18, 12).translate(x, y, z), color, PLAIN, true);
/** Upright cylinder. @param {number} x @param {number} y @param {number} z @param {number} r0 foot @param {number} r1 head @param {number} h @param {number} color @param {number} [n] */
export const post = (x, y, z, r0, r1, h, color, n = 14) => paint(new THREE.CylinderGeometry(r1, r0, h, n).translate(x, y + h / 2, z), color, PLAIN, true);
/** Cylinder between two points. @param {P3} a @param {P3} b @param {number} r0 @param {number} r1 @param {number} color @param {number} [n] */
export function tube(a, b, r0, r1, color, n = 10) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), dir = B.clone().sub(A), len = dir.length();
  return paint(new THREE.CylinderGeometry(r1, r0, len, n).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize())).translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2), color, PLAIN, true);
}
/** Thin square bars, many in one go: rails, aerials, ladders. @param {[P3, P3][]} pairs @param {number} r @param {number} color */
export function wires(pairs, r, color) {
  /** @type {number[]} */
  const out = [], d = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3();
  for (const [a, b] of pairs) {
    d.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(); u.set(0, 1, 0); if (Math.abs(d.y) > 0.9) u.set(1, 0, 0); v.crossVectors(d, u).normalize().multiplyScalar(r); u.crossVectors(v, d).normalize().multiplyScalar(r);
    const at = (/** @type {P3} */ p, /** @type {number} */ i) => /** @type {P3} */ ([p[0] + (i < 2 ? u.x : -u.x) + (i % 3 ? v.x : -v.x), p[1] + (i < 2 ? u.y : -u.y) + (i % 3 ? v.y : -v.y), p[2] + (i < 2 ? u.z : -u.z) + (i % 3 ? v.z : -v.z)]);
    for (let i = 0; i < 4; i++) out.push(...quad(at(a, i), at(a, (i + 1) % 4), at(b, (i + 1) % 4), at(b, i)));
  }
  return mesh(out, color);
}

/** Point on a face of a block, u along it and v up it. Along the sides things stand upright unless they `lean` with the front. @param {Box} b @param {Face} face @param {number} u @param {number} v @param {number} lift @param {boolean} lean @returns {P3} */
function onFace(b, face, u, v, lift, lean) {
  const k = face === 'top' ? 1 : v, x0 = b.x - b.l / 2 + b.aft * k, x1 = b.x + b.l / 2 - b.fore * k, half = b.w / 2 - b.side * k, y = b.y + b.h * k;
  if (face === 'top') return [x0 + (x1 - x0) * u, y + lift, b.z - half + 2 * half * v];
  if (face === 'port' || face === 'star') { const s = face === 'star' ? 1 : -1; return [lean ? x0 + (x1 - x0) * u : b.x + b.l * (u - 0.5), y, b.z + s * (half + lift)]; }
  return [face === 'fore' ? x1 + lift : x0 - lift, y, b.z - half + 2 * half * u];
}
/** Flat piece lying on a face of a block: windows, doors, radar arrays. @param {Box} b @param {Face} face @param {number} u0 @param {number} u1 @param {number} v0 @param {number} v1 @param {number} color @param {number} [surface] @param {number} [lift] @param {boolean} [lean] */
export function panel(b, face, u0, u1, v0, v1, color, surface = PLAIN, lift = 0.05, lean = false) {
  const p = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => onFace(b, face, u, v, lift, lean));
  return mesh(face === 'star' || face === 'aft' ? quad(p[0], p[1], p[2], p[3]) : quad(p[1], p[0], p[3], p[2]), color, surface);
}

/** Seven segment digits for pennant numbers, as strokes on a 2 by 4 grid. @type {Record<string, [number, number, number, number][]>} */
const GLYPHS = (() => {
  /** @type {[number, number, number, number][]} */
  const s = [[0, 4, 2, 4], [2, 4, 2, 2], [2, 2, 2, 0], [0, 0, 2, 0], [0, 2, 0, 0], [0, 4, 0, 2], [0, 2, 2, 2]], pick = (/** @type {string} */ k) => [...k].map((c) => s['abcdefg'.indexOf(c)]);
  return { 0: pick('abcdef'), 1: pick('bc'), 2: pick('abged'), 3: pick('abgcd'), 4: pick('fgbc'), 5: pick('afgcd'), 6: pick('afgedc'), 7: pick('abc'), 8: pick('abcdefg'), 9: pick('abfgcd') };
})();

/** Collects the pieces of one vessel. `body` is always drawn, `small` only close up. */
export class Kit {
  constructor() {
    /** @type {THREE.BufferGeometry[]} */
    this.body = [];
    /** @type {THREE.BufferGeometry[]} */
    this.small = [];
    /** Deck height and half width along the hull. */
    this.deck = (/** @type {number} */ _x) => ({ y: 0, z: 0 });
    /** Point on the side of the hull. @type {(x: number, y: number) => P3} */
    this.side = (x, y) => [x, y, 0];
  }
  /** @param {...(THREE.BufferGeometry | THREE.BufferGeometry[])} g */
  add(...g) { this.body.push(...g.flat()); return this; }
  /** @param {...(THREE.BufferGeometry | THREE.BufferGeometry[])} g */
  fit(...g) { this.small.push(...g.flat()); return this; }

  /** A plated deckhouse that panels can be put on. @param {number} x @param {number} y @param {number} z @param {number} l @param {number} h @param {number} w @param {number} color @param {Slope} [slope] @returns {Box} */
  house(x, y, z, l, h, w, color, slope = {}) { this.add(block(x, y, z, l, h, w, color, slope, PLATE)); return { x, y, z, l, h, w, fore: 0, aft: 0, side: 0, ...slope }; }

  /**
   * Hull lofted from deck and waterline outlines, with boot topping, a knuckle and a painted deck edge.
   * @param {number} L @param {number} B @param {{ deck: number, rise: number, stern: number, entry: number, color?: number, floor?: number }} o
   */
  hull(L, B, o) {
    const N = 56, half = B / 2, color = o.color ?? HAZE;
    /** @param {number} u @param {number} from @param {number} pow */
    const plan = (u, from, pow) => u < 0.3 ? o.stern + (1 - o.stern) * Math.sin((u / 0.3) * Math.PI / 2) : u < from ? 1 : Math.max(0, 1 - ((u - from) / (1 - from)) ** pow);
    const top = (/** @type {number} */ u) => o.deck + o.rise * Math.max(0, (u - 0.55) / 0.45) ** 2;
    /** Point at a share t of the height, 0 deep under water and 1 at the deck. @param {number} u @param {number} t @param {number} s @returns {P3} */
    const at = (u, t, s) => {
      const x = (u - 0.5) * L, d = half * plan(u, o.entry, 2.1), w = half * 0.88 * plan(u, o.entry - 0.13, 1.75), flare = t ** (1 + 1.3 * Math.max(0, u - 0.5) * 2);
      return [x - Math.max(0, u - 0.6) * L * 0.075 * (1 - t), -4 + (top(u) + 4) * t, (w + (d - w) * flare) * s];
    };
    const share = (/** @type {number} */ u, /** @type {number} */ y) => (y + 4) / (top(u) + 4), us = Array.from({ length: N + 1 }, (_, i) => i / N);
    // Red below the waterline, a black band along it, then the plated side up to the deck.
    const wet = (/** @type {number} */ y) => (/** @type {number} */ u) => share(u, y), dry = (/** @type {number} */ k) => (/** @type {number} */ u) => lerp(share(u, 1.15), 1, k);
    for (const s of [1, -1]) for (const [rows, c, surface] of /** @type {const} */ ([[[-4, -1, 0.35].map(wet), 0x7c3a35, PLAIN], [[0.35, 1.15].map(wet), SOOT, PLAIN], [[0, 0.3, 0.6, 0.85, 1].map(dry), color, PLATE]])) this.add(skin(rows.map((t) => us.map((u) => at(u, t(u), s))), c, surface, s < 0));
    /** @type {number[]} */
    const floor = [], rim = [], trim = Math.min(0.45, B * 0.03);
    for (let i = 0; i < N; i++) {
      const a = at(us[i], 1, 1), b = at(us[i + 1], 1, 1), ai = Math.max(0, a[2] - trim), bi = Math.max(0, b[2] - trim);
      floor.push(...quad([a[0], a[1], ai], [b[0], b[1], bi], [b[0], b[1], -bi], [a[0], a[1], -ai]));
      rim.push(...quad(a, b, [b[0], b[1], bi], [a[0], a[1], ai]), ...quad([a[0], a[1], -ai], [b[0], b[1], -bi], [b[0], b[1], -b[2]], [a[0], a[1], -a[2]]));
    }
    const t = [at(0, 0, -1), at(0, 0, 1), at(0, 1, 1), at(0, 1, -1)];
    this.add(mesh(floor, o.floor ?? DECK, GRIT), mesh(rim, PALE), mesh(quad(t[0], t[1], t[2], t[3]), color, PLATE));
    this.deck = (/** @type {number} */ x) => { const p = at(Math.min(1, Math.max(0, x / L + 0.5)), 1, 1); return { y: p[1], z: p[2] }; };
    this.side = (x, y) => { let u = x / L + 0.5; for (let i = 0; i < 3; i++) u += (x - at(u, share(u, y), 1)[0]) / L; return at(u, share(u, y), 1); };
    return this;
  }

  /** Painted line. Without a height it follows the deck. @param {[number, number][]} pts x and z @param {number} width @param {number} [color] @param {number} [y] */
  stripe(pts, width, color = LINE, y) {
    /** @type {number[]} */
    const out = [], h = (/** @type {number} */ x) => (y ?? this.deck(x).y) + 0.07;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], len = Math.hypot(bx - ax, bz - az), n = y === undefined ? Math.ceil(len / 3) : 1, nx = (-(bz - az) / len) * width / 2, nz = ((bx - ax) / len) * width / 2;
      for (let k = 0; k < n; k++) { const x0 = ax + ((bx - ax) * k) / n, z0 = az + ((bz - az) * k) / n, x1 = ax + ((bx - ax) * (k + 1)) / n, z1 = az + ((bz - az) * (k + 1)) / n; out.push(...quad([x0 + nx, h(x0), z0 + nz], [x1 + nx, h(x1), z1 + nz], [x1 - nx, h(x1), z1 - nz], [x0 - nx, h(x0), z0 - nz])); }
    }
    return this.add(mesh(out, color));
  }
  /** Painted ring, the keep-out line around anything that swings. @param {number} x @param {number} z @param {number} r @param {number} width @param {number} [color] @param {number} [y] */
  ring(x, z, r, width, color = AMBER, y) { return this.stripe(Array.from({ length: 41 }, (_, i) => /** @type {[number, number]} */ ([x + Math.cos((i / 40) * Math.PI * 2) * r, z + Math.sin((i / 40) * Math.PI * 2) * r])), width, color, y); }
  /** Pennant number on both sides of the hull. @param {string} text @param {number} x middle @param {number} y foot @param {number} size height */
  number(text, x, y, size) {
    /** @type {number[]} */
    const out = [], k = size / 4, w = k * 0.62, wide = (text.length * 3 - 1) * k;
    for (const s of [1, -1]) [...text].forEach((c, i) => {
      for (const [x0, y0, x1, y1] of GLYPHS[c] ?? []) {
        const ox = x + s * (i * 3 * k - wide / 2), a = [Math.min(x0, x1) * k - w / 2, Math.max(x0, x1) * k + w / 2], b = [Math.min(y0, y1) * k - w / 2, Math.max(y0, y1) * k + w / 2];
        const p = [[a[0], b[0]], [a[1], b[0]], [a[1], b[1]], [a[0], b[1]]].map(([u, v]) => { const q = this.side(ox + s * u, y + v); return /** @type {P3} */ ([q[0], q[1], (q[2] + 0.07) * s]); });
        out.push(...quad(p[0], p[1], p[2], p[3]));
      }
    });
    return this.add(mesh(out, WHITE));
  }

  /** Guard rail through a list of points. @param {P3[]} pts @param {number} [tall] */
  rail(pts, tall = 1.15) {
    /** @type {[P3, P3][]} */
    const out = [], up = (/** @type {P3} */ p, /** @type {number} */ h) => /** @type {P3} */ ([p[0], p[1] + h, p[2]]);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / 2.2));
      for (let k = 0; k < n; k++) { const at = (/** @type {number} */ q) => /** @type {P3} */ ([a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q, a[2] + (b[2] - a[2]) * q]), p = at(k / n), r = at((k + 1) / n); out.push([p, up(p, tall)], [up(p, tall), up(r, tall)], [up(p, tall * 0.55), up(r, tall * 0.55)]); if (k === n - 1 && i === pts.length - 2) out.push([r, up(r, tall)]); }
    }
    return this.fit(wires(out, 0.045, WHITE));
  }
  /** Rails along both deck edges. @param {number} from @param {number} to */
  deckRail(from, to) { const n = Math.ceil((to - from) / 4); for (const s of [1, -1]) this.rail(Array.from({ length: n + 1 }, (_, i) => { const x = lerp(from, to, i / n), e = this.deck(x); return /** @type {P3} */ ([x, e.y, Math.max(0.1, e.z - 0.25) * s]); })); return this; }
  /** Rail around the roof of a block. @param {Box} b @param {number} [inset] */
  roofRail(b, inset = 0.2) { const y = b.y + b.h, x0 = b.x - b.l / 2 + b.aft + inset, x1 = b.x + b.l / 2 - b.fore - inset, z = b.w / 2 - b.side - inset; return this.rail([[x0, y, b.z - z], [x1, y, b.z - z], [x1, y, b.z + z], [x0, y, b.z + z], [x0, y, b.z - z]]); }

  /** Dark band of bridge windows around the front of a block, split by thin posts. @param {Box} b @param {number} v0 @param {number} v1 @param {number} panes @param {number} back how far it runs along the sides, 0..1 */
  windows(b, v0, v1, panes, back) {
    this.add(panel(b, 'fore', 0.02, 0.98, v0, v1, GLASS, SHINE, 0.08)); for (const f of /** @type {Face[]} */ (['port', 'star'])) this.add(panel(b, f, 1 - back, 0.99, v0, v1, GLASS, SHINE, 0.08, true));
    for (let i = 1; i < panes; i++) this.fit(panel(b, 'fore', i / panes - 0.007, i / panes + 0.007, v0, v1, PALE, PLAIN, 0.13));
    const n = Math.max(2, Math.round((back * b.l) / 1.7)); for (const f of /** @type {Face[]} */ (['port', 'star'])) for (let i = 1; i < n; i++) { const u = 1 - back + (back * i) / n; this.fit(panel(b, f, u - 0.08 / b.l, u + 0.08 / b.l, v0, v1, PALE, PLAIN, 0.13, true)); }
    return this;
  }
  /** Doors with a lamp above, on one face. @param {Box} b @param {Face} face @param {number[]} at */
  doors(b, face, at) {
    const wide = face === 'port' || face === 'star' ? b.l : b.w;
    for (const u of at) { const h = 2.05 / b.h, foot = 0.25 / b.h, q = 0.5 / wide; this.fit(panel(b, face, u - q * 1.25, u + q * 1.25, foot * 0.5, foot + h + 0.12 / b.h, PALE, PLAIN, 0.05), panel(b, face, u - q, u + q, foot, foot + h, 0x74838b, PLAIN, 0.1), panel(b, face, u - q * 0.35, u + q * 0.35, foot + h * 1.12, foot + h * 1.2, AMBER, PLAIN, 0.12)); }
    return this;
  }
  /** Louvred intake. @param {Box} b @param {Face} face @param {number} u0 @param {number} u1 @param {number} v0 @param {number} v1 */
  grille(b, face, u0, u1, v0, v1) { this.add(panel(b, face, u0, u1, v0, v1, DARK, PLAIN, 0.05)); for (let i = 1; i < 6; i++) { const v = v0 + ((v1 - v0) * i) / 6; this.fit(panel(b, face, u0, u1, v - 0.07 / b.h, v + 0.07 / b.h, HAZE, PLAIN, 0.12)); } return this; }
  /** Flat phased array radar. @param {Box} b @param {Face} face @param {number} u @param {number} v @param {number} size metres */
  array(b, face, u, v, size) {
    const wide = face === 'port' || face === 'star' ? b.l : b.w, a = size / 2 / wide, h = size / 2 / b.h;
    return this.add(panel(b, face, u - a * 1.12, u + a * 1.12, v - h * 1.12, v + h * 1.12, WHITE, PLAIN, 0.06), panel(b, face, u - a, u + a, v - h, v + h, 0x6d7c86, PLAIN, 0.1));
  }

  /** Funnel: a sloped casing with a black cap and pipes. @param {number} x @param {number} y @param {number} l @param {number} h @param {number} w @param {Slope} slope @param {number} pipes */
  funnel(x, y, l, h, w, slope, pipes) {
    const b = this.house(x, y, 0, l, h, w, PALE, slope), tl = l - (slope.fore ?? 0) - (slope.aft ?? 0), tw = w - 2 * (slope.side ?? 0), tx = x + ((slope.aft ?? 0) - (slope.fore ?? 0)) / 2;
    this.add(block(tx, y + h, 0, tl * 0.92, 0.55, tw * 0.9, SOOT)); this.grille(b, 'port', 0.2, 0.8, 0.12, 0.42); this.grille(b, 'star', 0.2, 0.8, 0.12, 0.42);
    for (let i = 0; i < pipes; i++) for (const s of [1, -1]) this.add(post(tx + (i - (pipes - 1) / 2) * (tl / pipes) * 0.86, y + h + 0.3, s * tw * 0.21, tw * 0.16, tw * 0.16, 1.1, DARK, 12), post(tx + (i - (pipes - 1) / 2) * (tl / pipes) * 0.86, y + h + 1.36, s * tw * 0.21, tw * 0.12, tw * 0.12, 0.06, 0x0c1114, 12));
    return this;
  }

  /** Vertical launch cells, one lid per round on board. They stand on the deck unless a roof height is given. @param {number} x @param {number} count @param {number} across @param {number} pitch @param {number} [roof] */
  cells(x, count, across, pitch, roof) {
    const rows = Math.ceil(count / across), l = rows * pitch + 1.3, w = Math.min(count, across) * pitch + 1.3, y = roof ?? this.deck(x).y + 0.15;
    this.add(block(x, y, 0, l, 0.6, w, ARMS)); this.stripe([[x - l / 2 - 0.5, -w / 2 - 0.5], [x + l / 2 + 0.5, -w / 2 - 0.5], [x + l / 2 + 0.5, w / 2 + 0.5], [x - l / 2 - 0.5, w / 2 + 0.5], [x - l / 2 - 0.5, -w / 2 - 0.5]], 0.28, AMBER, roof);
    for (let n = 0; n < count; n++) {
      const cx = x + (Math.floor(n / across) - (rows - 1) / 2) * pitch, cz = ((n % across) - (Math.min(count, across) - 1) / 2) * pitch, s = pitch * 0.8;
      this.add(block(cx, y + 0.6, cz, s, 0.2, s, DARK, { fore: 0.08, aft: 0.08, side: 0.08 })); this.fit(block(cx, y + 0.8, cz, s * 0.62, 0.07, s * 0.62, 0x5b6a73), block(cx - s * 0.46, y + 0.6, cz, 0.16, 0.34, s * 0.6, PALE), block(cx + s * 0.3, y + 0.86, cz, 0.12, 0.03, s * 0.4, AMBER));
    }
    return this;
  }
  /** Torpedo tubes on deck, swung outwards. @param {number} x @param {number} y @param {number} z @param {number} n @param {number} [out] angle */
  tubes(x, y, z, n, out = 0.42) {
    const s = Math.sign(z), parts = [block(0, 0, 0, 2.6, 0.5, n * 0.95, DARK), post(0, 0, 0, 1.2, 1, 0.9, HAZE)], far = [];
    for (let i = 0; i < n; i++) { const q = (i - (n - 1) / 2) * 1.25; parts.push(tube([-3, 1.4, q], [2.9, 1.4, q], 0.56, 0.56, ARMS, 14), tube([2.9, 1.4, q], [3.35, 1.4, q], 0.62, 0.62, DARK, 14), tube([3.35, 1.4, q], [3.42, 1.4, q], 0.45, 0.45, ORANGE, 14), tube([-3.3, 1.4, q], [-3, 1.4, q], 0.4, 0.6, DARK, 14)); for (const a of [-1.8, 0, 1.6]) far.push(tube([a, 1.4, q], [a + 0.22, 1.4, q], 0.62, 0.62, HAZE, 14)); }
    const put = (/** @type {THREE.BufferGeometry} */ g) => g.rotateY(-s * out).translate(x, y, z);
    this.add(parts.map(put)).fit(far.map(put)); return this;
  }
  /** Sonar buoys standing ready, orange tops up. @param {number} x @param {number} y @param {number} z @param {number} count @param {number} across */
  buoys(x, y, z, count, across) {
    const rows = Math.ceil(count / across); this.add(block(x, y, z, rows * 1.15 + 0.3, 0.7, across * 1.15 + 0.3, DARK));
    for (let n = 0; n < count; n++) { const bx = x + (Math.floor(n / across) - (rows - 1) / 2) * 1.15, bz = z + ((n % across) - (across - 1) / 2) * 1.15; this.add(post(bx, y + 0.3, bz, 0.45, 0.45, 1.1, WHITE, 12), post(bx, y + 1.4, bz, 0.46, 0.3, 0.32, 0xf0913c, 12)); }
    return this;
  }

  /** Helicopter deck. @param {number} x @param {number} l @param {number} w */
  pad(x, l, w) {
    const r = w * 0.31, box = /** @type {[number, number][]} */ ([[x - l / 2, -w / 2], [x + l / 2, -w / 2], [x + l / 2, w / 2], [x - l / 2, w / 2], [x - l / 2, -w / 2]]);
    this.stripe(box, 0.42).ring(x, 0, r, 0.55, LINE).stripe([[x - l / 2, 0], [x - r, 0]], 0.3).stripe([[x + r, 0], [x + l / 2, 0]], 0.3).stripe([[x - 1.9, -1.7], [x + 1.9, -1.7]], 0.62).stripe([[x - 1.9, 1.7], [x + 1.9, 1.7]], 0.62).stripe([[x, -1.5], [x, 1.5]], 0.62);
    // Safety nets fold out over the side.
    /** @type {[P3, P3][]} */
    const net = [];
    for (const s of [1, -1]) for (let a = x - l / 2; a < x + l / 2 - 0.1; a += l / 14) { const p = this.deck(a), q = this.deck(a + l / 14), o = 1.3; net.push([[a, p.y - 0.1, p.z * s], [a, p.y + 0.12, (p.z + o) * s]], [[a, p.y + 0.12, (p.z + o) * s], [a + l / 14, q.y + 0.12, (q.z + o) * s]], [[a, p.y, (p.z + o / 2) * s], [a + l / 14, q.y, (q.z + o / 2) * s]], [[a, p.y - 0.1, p.z * s], [a + l / 14, q.y + 0.12, (q.z + o) * s]]); }
    this.fit(wires(net, 0.045, 0x9aa6ac));
    for (let i = 0; i < 6; i++) for (const s of [1, -1]) this.fit(post(x - l / 2 + (l * (i + 0.5)) / 6, this.deck(x).y, s * (w / 2 + 0.5), 0.16, 0.12, 0.14, AMBER, 8));
    return this;
  }

  /** Rigid boat with an outboard, resting in its cradle. @param {number} x @param {number} y @param {number} z */
  boat(x, y, z) {
    const half = [[-3.3, 0.9], [-1, 1.05], [1.4, 0.95], [2.8, 0.5], [3.6, 0]];
    for (const s of [1, -1]) for (let i = 0; i < half.length - 1; i++) this.add(tube([x + half[i][0], y + 1, z + half[i][1] * s], [x + half[i + 1][0], y + 1 + (i > 1 ? 0.12 * (i - 1) : 0), z + half[i + 1][1] * s], 0.36, i > 2 ? 0.26 : 0.36, ORANGE, 8));
    this.add(block(x - 0.2, y + 0.5, z, 6, 0.45, 1.7, 0x46535b, { fore: 1.4 })); this.fit(block(x - 0.6, y + 0.95, z, 0.9, 0.8, 0.9, PALE, { fore: 0.3 }), block(x - 2, y + 0.95, z, 0.7, 0.45, 1, DARK), block(x - 3.6, y + 0.7, z, 0.6, 1, 0.55, SOOT, { aft: 0.15 }));
    for (const a of [-1.8, 1.6]) this.fit(block(x + a, y, z, 0.3, 0.75, 1.9, HAZE)); return this;
  }
  /** Row of life raft drums. @param {number} x @param {number} y @param {number} z @param {number} n */
  rafts(x, y, z, n) { for (let i = 0; i < n; i++) { const a = x + (i - (n - 1) / 2) * 2; this.add(tube([a - 0.75, y + 0.75, z], [a + 0.75, y + 0.75, z], 0.5, 0.5, WHITE, 12)); this.fit(tube([a - 0.12, y + 0.75, z], [a + 0.12, y + 0.75, z], 0.53, 0.53, 0x8f9ba1, 12), block(a, y, z, 1.3, 0.4, 0.8, DARK)); } return this; }
  /** Anchors, chains, capstans and bollards on the forecastle. @param {number} x where the chains go down @param {number} s size */
  foredeck(x, s) {
    const at = this.deck(x), y = (/** @type {number} */ a) => this.deck(a).y;
    for (const k of [1, -1]) {
      this.add(post(x - 4 * s, y(x - 4 * s), k * at.z * 0.42, 0.7 * s, 0.55 * s, 0.9 * s, PALE), post(x - 4 * s, y(x - 4 * s) + 0.9 * s, k * at.z * 0.42, 0.75 * s, 0.75 * s, 0.2 * s, DARK));
      /** @type {[P3, P3][]} */
      const chain = []; for (let i = 0; i < 9; i++) chain.push([[x - 3.4 * s + i * 0.62 * s, y(x - 3.4 * s + i * 0.62 * s) + 0.12, k * at.z * (0.42 + i * 0.01)], [x - 3.4 * s + (i + 0.7) * 0.62 * s, y(x - 3.4 * s + i * 0.62 * s) + 0.16, k * at.z * (0.42 + i * 0.01)]]);
      this.fit(wires(chain, 0.13 * s, SOOT)); const p = this.side(x + 1.5 * s, at.y - 1.7 * s); this.add(block(p[0], p[1] - 0.8 * s, k * (p[2] + 0.1), 1.5 * s, 1.5 * s, 0.4, DARK, { fore: 0.4, aft: 0.4 }));
    }
    this.fit(block(x - 6.6 * s, y(x - 6.6 * s), 0, 1.4 * s, 0.5, 1.4 * s, PALE), post(x + 7.5 * s, y(x + 7.5 * s), 0, 0.07, 0.05, 3.4, WHITE, 6)); return this;
  }
  /** Pairs of mooring bollards along the deck edge. @param {number[]} xs */
  bollards(xs) { for (const x of xs) for (const s of [1, -1]) { const e = this.deck(x), z = s * (e.z - 0.95); this.fit(block(x, e.y, z, 1.9, 0.14, 0.7, DARK), post(x - 0.55, e.y, z, 0.24, 0.27, 0.75, PALE, 10), post(x + 0.55, e.y, z, 0.24, 0.27, 0.75, PALE, 10)); } return this; }
  /** Deck hatches with a coaming. @param {[number, number, number?][]} at x, z and height */
  hatches(at) { for (const [x, z, h] of at) { const y = h ?? this.deck(x).y; this.fit(block(x, y, z, 1.7, 0.28, 1.4, PALE), block(x, y + 0.28, z, 1.4, 0.1, 1.1, 0x74838b), block(x - 0.5, y + 0.38, z, 0.2, 0.1, 0.7, DARK)); } return this; }
  /** Vents, lockers and fire boxes, the clutter of a working deck. @param {[number, number, number, ('vent' | 'locker' | 'fire')?][]} at x, y, z and kind */
  gear(at) { for (const [x, y, z, kind] of at) { if (kind === 'fire') this.fit(block(x, y, z, 0.7, 1, 0.45, 0xb8433a)); else if (kind === 'locker') this.fit(block(x, y, z, 1.8, 0.85, 0.8, PALE, { side: 0.06 })); else this.fit(post(x, y, z, 0.3, 0.3, 0.8, HAZE, 10), dome(x, y + 0.8, z, 0.46, PALE)); } return this; }
  /** Whip aerials. @param {P3[]} at @param {number} tall */
  whips(at, tall) { this.fit(wires(at.map(([x, y, z]) => [[x, y, z], [x - tall * 0.06, y + tall, z + Math.sign(z) * tall * 0.05]]), 0.05, SOOT)); for (const [x, y, z] of at) this.fit(post(x, y, z, 0.2, 0.12, 0.7, WHITE, 8)); return this; }
  /** People at work, the surest way to tell how big a ship is. @param {[number, number, number, number?][]} at x, y, z and vest colour */
  crew(at) {
    for (const [x, y, z, vest = 0x2f5d8c] of at) this.fit(block(x, y, z, 0.3, 0.85, 0.42, 0x26333f), block(x, y + 0.85, z, 0.34, 0.68, 0.56, vest, { side: 0.05 }), paint(new THREE.SphereGeometry(0.17, 8, 6).translate(x, y + 1.7, z), 0xd9a983, PLAIN, true), post(x, y + 1.74, z, 0.19, 0.12, 0.15, vest === ORANGE ? WHITE : 0x26333f, 8));
    return this;
  }

  done() { return { body: mergeGeometries(this.body), small: this.small.length ? mergeGeometries(this.small) : null }; }
}

// ---- weapons and sensors that turn. They stand on the origin and point along +x.

/** Deck gun in a faceted shield. @param {number} s */
export function gun(s) {
  const b = { x: -0.2, y: 0.55, z: 0, l: 7, h: 3.1, w: 5.2, fore: 2.7, aft: 0.9, side: 1.05 };
  return mergeGeometries([
    post(0, 0, 0, 3.1, 3, 0.6, HAZE, 28), block(b.x, b.y, 0, b.l, b.h, b.w, ARMS, b), panel(b, 'fore', 0.36, 0.64, 0.1, 0.92, DARK), panel(b, 'aft', 0.3, 0.7, 0.15, 0.8, HAZE), panel(b, 'port', 0.3, 0.52, 0.2, 0.75, PALE), panel(b, 'star', 0.3, 0.52, 0.2, 0.75, PALE),
    block(-1.4, 3.65, 0.9, 1.3, 0.16, 1, HAZE), block(0.3, 3.65, -0.7, 0.9, 0.6, 0.7, DARK, { fore: 0.2 }), tube([1.6, 2.1, 0], [4.7, 2.25, 0], 0.62, 0.5, HAZE, 14), tube([4.5, 2.24, 0], [10.6, 2.54, 0], 0.32, 0.25, DARK, 12), tube([10.5, 2.53, 0], [11.5, 2.58, 0], 0.4, 0.4, SOOT, 12), tube([6.6, 2.34, 0], [7.2, 2.37, 0], 0.4, 0.4, HAZE, 12),
  ]).scale(s, s, s);
}
/** Close-in turret: white radar drum over a cluster of barrels. */
export function closeIn() {
  const barrels = [0, 1, 2, 3, 4, 5].map((i) => { const a = (i / 6) * Math.PI * 2, y = 2.1 + Math.sin(a) * 0.17, z = Math.cos(a) * 0.17; return tube([0.8, y, z], [3.7, y, z], 0.075, 0.075, SOOT, 6); });
  return mergeGeometries([
    post(0, 0, 0, 1.55, 1.45, 0.5, HAZE, 24), post(0, 0.5, 0, 1.1, 1, 0.5, DARK, 20), ...[1, -1].map((s) => block(-0.1, 0.9, s * 1.02, 1.5, 2.1, 0.34, ARMS, { fore: 0.3, aft: 0.3 })), block(-0.2, 1.4, 0, 2, 1.3, 1.6, HAZE, { fore: 0.3 }), tube([-0.5, 1.45, 0], [0.9, 1.45, 0], 0.55, 0.55, DARK, 14),
    ...barrels, tube([1.9, 2.1, 0], [2.05, 2.1, 0], 0.27, 0.27, HAZE, 12), tube([3.4, 2.1, 0], [3.55, 2.1, 0], 0.27, 0.27, HAZE, 12), post(-0.1, 2.7, 0, 1.02, 1.02, 1.5, WHITE, 20), post(-0.1, 2.95, 0, 1.05, 1.05, 0.16, AMBER, 20), paint(new THREE.SphereGeometry(1.02, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(-0.1, 4.2, 0), WHITE, PLAIN, true),
  ]);
}
/** Turning search radar. @param {number} w */
export const scanner = (w) => mergeGeometries([post(0, 0, 0, 0.35, 0.28, 0.7, DARK), block(0.1, 0.7, 0, 0.5, w * 0.16, w, WHITE, { side: w * 0.04 }), block(-0.35, 0.8, 0, 0.5, w * 0.1, w * 0.3, DARK), ...[-0.3, 0, 0.3].map((k) => block(0.37, 0.75, k * w, 0.06, w * 0.13, w * 0.02, DARK))]);

/** The four main blades, turning around the origin. */
export const rotor = () => mergeGeometries([0, 1, 2, 3].flatMap((i) => [block(3.7, 0, 0, 6.8, 0.09, 0.5, 0x20292f).rotateY(0.45 + (i * Math.PI) / 2), block(6.7, 0.01, 0, 0.7, 0.1, 0.52, AMBER).rotateY(0.45 + (i * Math.PI) / 2)]));
/** Where the main rotor sits on the helicopter. @type {P3} */
export const HUB = [-0.3, 3.62, 0];
/** Light torpedo under one side of the helicopter. @param {number} s 1 is starboard */
export const slung = (s) => mergeGeometries([paint(new THREE.CapsuleGeometry(0.2, 2.5, 4, 12).rotateZ(-Math.PI / 2).translate(-0.7, 0.98, s * 1.5), ARMS, PLAIN, true), tube([0.1, 0.98, s * 1.5], [0.28, 0.98, s * 1.5], 0.215, 0.215, AMBER, 12), tube([-2.1, 0.98, s * 1.5], [-2.4, 0.98, s * 1.5], 0.2, 0.12, SOOT, 10), block(-0.7, 1.12, s * 1.38, 0.9, 0.3, 0.12, DARK)]);
/** Helicopter without its main blades, wheels on y = 0. */
export function airframe() {
  const body = 0x4f6170, pts = [[0, -4.6], [0.5, -4.5], [0.95, -4], [1.25, -2.8], [1.3, -0.5], [1.2, 1.4], [0.7, 2.8], [0.34, 4]].map(([r, a]) => new THREE.Vector2(r, a)), dark = 0x20292f;
  const paddle = (/** @type {number} */ a) => block(0, 0, 0, 0.24, 1.3, 0.06, dark).rotateZ(a).translate(-8.6, 3.3, 0.36);
  return mergeGeometries([
    paint(new THREE.LatheGeometry(pts, 16).rotateZ(Math.PI / 2).scale(1, 1.06, 1).translate(0, 1.95, 0), body, PLAIN, true), tube([-3.4, 2.1, 0], [-8.4, 2.8, 0], 0.5, 0.2, body, 10), block(-8.5, 2.7, 0, 1.3, 2, 0.2, body, { fore: 0.7 }), block(-7.6, 2.75, 0, 0.8, 0.1, 2.8, body), block(-0.4, 2.9, 0, 3.4, 0.7, 1.3, 0x3f4e5b, { fore: 0.8, aft: 0.6, side: 0.2 }),
    paint(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.5, 0.95, 1.05).rotateZ(-0.5).translate(3, 1.98, 0), GLASS, SHINE, true), block(0.6, 1.5, 1.24, 1.8, 1.2, 0.08, GLASS), block(0.6, 1.5, -1.32, 1.8, 1.2, 0.08, GLASS), block(-4.6, 2.05, 0, 0.8, 0.5, 1.05, WHITE), post(-0.3, 3.4, 0, 0.3, 0.22, 0.42, SOOT, 10),
    paddle(0.3), paddle(0.3 + Math.PI / 2), paddle(0.3 + Math.PI), paddle(0.3 + 1.5 * Math.PI),
    ...[1, -1].flatMap((s) => [tube([0.4, 1, s * 0.9], [0.4, 0.4, s * 1.35], 0.1, 0.1, DARK, 6), tube([0.4, 0.38, s * 1.2], [0.4, 0.38, s * 1.5], 0.38, 0.38, SOOT, 12)]), tube([2.9, 0.3, -0.12], [2.9, 0.3, 0.12], 0.3, 0.3, SOOT, 10), tube([2.9, 1.1, 0], [2.9, 0.3, 0], 0.09, 0.09, DARK, 6),
  ]);
}
/** As it stands on deck, blades out and armed. */
export const helicopter = () => mergeGeometries([airframe(), rotor().translate(...HUB), slung(1), slung(-1)]);
/** The sonar on its cable: a white cylinder with an amber band. It hangs from the origin. */
export const sonde = () => mergeGeometries([post(0, -2.6, 0, 0.62, 0.62, 2.2, ARMS, 16), post(0, -1.7, 0, 0.65, 0.65, 0.3, AMBER, 16), post(0, -0.4, 0, 0.6, 0.12, 0.5, DARK, 16), post(0, -3, 0, 0.4, 0.62, 0.4, SOOT, 16)]);
/** Parachute of a falling torpedo, which hangs at the origin and points along +x. */
export const chute = () => mergeGeometries([paint(new THREE.SphereGeometry(2.6, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2.4).scale(1, 0.8, 1).rotateZ(Math.PI / 2).translate(-13.6, 0, 0), WHITE, PLAIN, true), wires([0, 1, 2, 3, 4, 5].map((i) => { const a = (i / 6) * Math.PI * 2; return /** @type {[P3, P3]} */ ([[-9, 0, 0], [-14.3, Math.cos(a) * 2.4, Math.sin(a) * 2.4]]); }), 0.04, PALE)]);

// ---- submarines

/** @param {number} L @param {number} r @param {number} color */
export function pressureHull(L, r, color) {
  const pts = Array.from({ length: 41 }, (_, i) => { const u = i / 40; return new THREE.Vector2(u < 0.36 ? r * Math.sin((u / 0.36) * Math.PI / 2) ** 0.85 : u < 0.86 ? r : r * Math.sqrt(Math.max(0, 1 - ((u - 0.86) / 0.14) ** 2)), (u - 0.5) * L); });
  return paint(new THREE.LatheGeometry(pts, 32).rotateZ(-Math.PI / 2), color, TILE, true);
}
/** @param {number} x @param {number} l @param {number} span @param {number} angle @param {number} inner */
export const fin = (x, l, span, angle, inner) => block(x, inner, 0, l, span, 0.7, FIN, { fore: l * 0.45, side: 0.12 }).rotateX(angle);
/** Sail with a rounded front and a thin trailing edge. @param {number} x @param {number} y @param {number} l @param {number} h @param {number} w @param {number} color @param {number} lean how far the front leans back */
export function sail(x, y, l, h, w, color, lean) {
  const half = (/** @type {number} */ s) => s < 0.2 ? Math.sqrt((s / 0.2) * (2 - s / 0.2)) : s < 0.5 ? 1 : Math.max(0, 1 - ((s - 0.5) / 0.5) ** 1.7), n = 20;
  const loop = (/** @type {number} */ v, /** @type {number} */ k) => Array.from({ length: n * 2 + 1 }, (_, i) => { const s = i <= n ? (i / n) ** 1.6 : ((2 * n - i) / n) ** 1.6; return /** @type {P3} */ ([x + l / 2 - lean * v - s * (l - lean * v) * k - (1 - k) * l * 0.4, y + h * v, half(s) * (w / 2) * k * (i <= n ? 1 : -1)]); });
  const rim = loop(1, 0.96), cap = Array.from({ length: n }, (_, i) => quad(rim[i], rim[2 * n - i], rim[2 * n - i - 1], rim[i + 1])).flat();
  return [skin([loop(0, 1), loop(0.5, 1), loop(0.94, 1), rim], color, TILE, true), mesh(cap, color)];
}
/** Screw. @param {number} x @param {number} r @param {number} blades */
export const screw = (x, r, blades) => [tube([x + 0.8, 0, 0], [x - 1.1, 0, 0], r * 0.22, r * 0.08, 0x8d7446), ...Array.from({ length: blades }, (_, i) => block(0, r * 0.15, 0, 0.16, r * 0.85, r * 0.42, 0xa88a52, { side: r * 0.1 }).rotateY(0.6).rotateX((i / blades) * Math.PI * 2).translate(x, 0, 0))];
/** Round hatch with a painted rim. @param {number} x @param {number} y @param {number} r @param {number} rim */
export const lid = (x, y, r, rim) => [post(x, y, 0, r * 1.22, r * 1.22, 0.06, rim, 24), post(x, y, 0, r, r * 0.92, 0.16, 0x55636b, 24)];
