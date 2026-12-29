import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FIX_ERROR, isFort, UNITS } from '../../shared/config.js';
import { angleDiff, clamp, rng, TAU } from '../../shared/math.js';
import { FIRE, SMOKE } from './fx.js';
import { block, dome, GRIT, mesh, paint, post } from './parts.js';
/** @import { ContactView, FortClass, FortView, GameEvent } from '../../shared/types.js' */
/** @import { Terrain } from '../../shared/terrain.js' */
/** @import { Fx } from './fx.js' */

/**
 * Camps on the islands. +x is the front, y = 0 the levelled ground of the camp, one unit is one metre.
 * Launchers and guns are separate meshes, so they can turn; the rest of a camp is one mesh.
 *
 * @typedef {object} Camp
 * @property {THREE.BufferGeometry} body
 * @property {THREE.BufferGeometry} head       One launcher or gun.
 * @property {[number, number, number][]} heads  Where they stand: x, height, z.
 * @property {[number, number]} muzzle         Metres ahead of a head and above the ground where shots leave.
 * @property {THREE.BufferGeometry} radar
 * @property {[number, number, number]} radarAt
 *
 * @typedef {object} Fort
 * @property {FortClass} cls
 * @property {number} x
 * @property {number} z
 * @property {number} h
 * @property {number} y          Height of the levelled ground.
 * @property {number} hp
 * @property {THREE.Group} root
 * @property {THREE.Mesh[]} heads
 * @property {THREE.Mesh} radar
 * @property {number[]} aim      Where each weapon points, relative to the camp.
 * @property {number[]} aimTo
 * @property {number} next       The head that fires next.
 * @property {boolean} ruin
 * @property {number} smoke
 * @property {boolean} used
 */

const GRASS = 0x5a9336, TURF = 0xa3a868, GRAVEL = 0xbfb18c, TRACK = 0xa89a74, CONCRETE = 0xc2beb1, SHADE = 0x8f8c82, OLIVE = 0x6b7a4b, MOSS = 0x55633d, CANVAS = 0x9a9a6c, STEEL = 0x4a545a, SOOT = 0x2b3230, SAND = 0xd6c79d, WHITE = 0xeef1ec, RUST = 0xc4683c;
/** Footprint of a camp, front to back and side to side, half of each. */
const RX = 47, RZ = 38;

// ---------------------------------------------------------------- parts

/** Turns parts about the vertical axis and puts them in place. @param {THREE.BufferGeometry[]} parts @param {number} x @param {number} z @param {number} [a] @param {number} [y] */
const put = (parts, x, z, a = 0, y = 0) => parts.map((g) => g.rotateY(-a).translate(x, y, z));
/** Patches where wheels and boots wore the grass away. @param {number} [rx] @param {number} [rz] */
function worn(rx = RX, rz = RZ) {
  const rand = rng(rx * 7);
  return Array.from({ length: 11 }, (_, i) => {
    const a = rand() * TAU, d = 0.3 + rand() * 0.52, r = 2.5 + rand() * 4, turn = rand() * 6, n = 18, rim = Array.from({ length: n }, (_, k) => { const t = (k / n) * TAU, q = r * (0.78 + rand() * 0.3); return [Math.cos(t) * q * 1.6, Math.sin(t) * q]; });
    const pos = rim.flatMap(([x, z], k) => { const [u, w] = rim[(k + 1) % n]; return [0, 0, 0, u, 0, w, x, 0, z]; });
    return mesh(pos, i % 2 ? TURF : TRACK, GRIT).rotateY(turn).translate(Math.cos(a) * rx * d, 0.1 + i * 0.006, Math.sin(a) * rz * d);
  });
}
/** Earth wall around a weapon, open at the back. @param {number} r @param {number} h @param {number} color @param {number} [gap] radians left open */
const berm = (r, h, color, gap = 0.9) => paint(new THREE.LatheGeometry([[r + h * 1.5, 0], [r + h * 0.55, h], [r, h], [r - h * 0.35, 0]].map(([a, b]) => new THREE.Vector2(a, b)), 20, -Math.PI / 2 + gap / 2, TAU - gap), color);
/** Cylinder between two points, with flat sides. @param {number[]} a @param {number[]} b @param {number} r0 @param {number} r1 @param {number} color @param {number} [n] */
function rod(a, b, r0, r1, color, n = 8) {
  const p = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(p), L = d.length();
  return paint(new THREE.CylinderGeometry(r1, r0, L, n).translate(0, L / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(p.x, p.y, p.z), color);
}
/** @param {number} x0 @param {number} z0 @param {number} x1 @param {number} z1 @param {number} [w] */
const track = (x0, z0, x1, z1, w = 3.4) => put([block(0, 0, 0, Math.hypot(x1 - x0, z1 - z0) + w, 0.16, w, TRACK)], (x0 + x1) / 2, (z0 + z1) / 2, Math.atan2(z1 - z0, x1 - x0));
/** Ridge tent. @param {number} x @param {number} z @param {number} a @param {number} [l] */
const tent = (x, z, a, l = 8) => put([block(0, 0, 0, l, 0.9, 5.4, CANVAS), block(0, 0.9, 0, l, 2.6, 5.8, CANVAS, { side: 2.8 }), block(l / 2 + 0.03, 0, 0, 0.1, 2.3, 1.5, MOSS, { side: 0.5 })], x, z, a);
/** Truck with a shelter on the back. @param {number} x @param {number} z @param {number} a */
const truck = (x, z, a) => put([
  block(0, 0.9, 0, 9.4, 0.5, 2.7, STEEL), block(3.4, 1.4, 0, 2.6, 2, 2.7, OLIVE, { fore: 0.8, side: 0.15 }), block(4.25, 2.35, 0, 0.7, 0.8, 2.4, SOOT, { fore: 0.35 }), block(-1.3, 1.4, 0, 6.2, 2.9, 2.8, MOSS, { side: 0.12 }), block(-1.3, 4.3, 0, 3, 0.4, 1.6, OLIVE),
  ...[-3.4, -1.9, 3.3].flatMap((k) => [-1.25, 1.25].map((s) => paint(new THREE.CylinderGeometry(0.72, 0.72, 0.5, 10).rotateX(Math.PI / 2).translate(k, 0.72, s), SOOT))),
], x, z, a);
/** @param {number} x @param {number} z @param {number} a @param {number} [n] */
const crates = (x, z, a, n = 3) => put(Array.from({ length: n }, (_, i) => block((i % 3) * 2.3, i > 2 ? 1.3 : 0, (i % 2) * 0.4, 2, 1.3, 1.5, i % 2 ? OLIVE : CANVAS)), x, z, a);
/** Radio mast with stays. @param {number} x @param {number} z @param {number} h */
const mast = (x, z, h) => [post(x, 0, z, 0.32, 0.12, h, STEEL), ...[0, 1, 2].map((i) => rod([x, h * 0.72, z], [x + Math.cos(i * 2.1) * 4.5, 0, z + Math.sin(i * 2.1) * 4.5], 0.07, 0.07, STEEL, 4)), block(x, h * 0.86, z, 0.25, 0.25, 3.4, STEEL)];
/** Store dug into the ground, grass on the roof and a door in front. @param {number} x @param {number} z @param {number} a */
const cellar = (x, z, a) => put([block(-0.6, 0, 0, 13, 4.2, 12, GRASS, { aft: 4, side: 3.4 }), block(5.6, 0, 0, 1.4, 4.5, 8.4, CONCRETE, { side: 0.9 }), block(6.35, 0, 0, 0.2, 2.9, 3.6, STEEL)], x, z, a);
/** Search radar: a curved panel on a turning foot. @param {number} w @param {number} color */
const scanner = (w, color) => mergeGeometries([
  post(0, 0, 0, 0.6, 0.45, 1.6, STEEL), ...[-1, 0, 1].map((k) => block(0, 0, 0, 0.35, w * 0.46, w * 0.35, color).rotateZ(0.22).rotateY(-k * 0.3).translate(0.9 - Math.abs(k) * 0.32, 1.3, k * w * 0.33)),
  rod([0, 1.5, 0], [2.6, 1.9, 0], 0.13, 0.1, STEEL, 5), block(2.6, 1.6, 0, 0.7, 0.7, 1.3, SOOT), rod([-0.4, 2.4, -w * 0.34], [-0.4, 2.4, w * 0.34], 0.14, 0.14, STEEL, 5),
]);

// ---------------------------------------------------------------- camps

/** @type {Record<FortClass, () => Camp>} */
const build = {
  samSite() {
    /** @type {[number, number, number][]} */
    const heads = [[21, 0.4, -21], [32, 0.4, 0], [21, 0.4, 21]];
    // Four canisters, tipped up.
    const pack = [-0.95, 0.95].flatMap((z) => [0, 1.85].flatMap((y) => [block(0, y, z, 10.4, 1.6, 1.6, OLIVE), block(5.3, y + 0.1, z, 0.3, 1.4, 1.4, WHITE), ...[-3.4, 0, 3.4].map((x) => block(x, y - 0.06, z, 0.35, 1.74, 1.74, MOSS))]));
    return {
      heads, muzzle: [4, 9], radar: scanner(9.5, WHITE), radarAt: [-7, 7.6, 0],
      head: mergeGeometries([post(0, 0, 0, 2.2, 2, 0.8, STEEL), block(-0.6, 0.8, 0, 7.6, 0.8, 3.2, MOSS, { fore: 0.5 }), rod([-2.6, 1.4, 1.1], [1, 5, 1.1], 0.24, 0.24, STEEL), rod([-2.6, 1.4, -1.1], [1, 5, -1.1], 0.24, 0.24, STEEL), ...pack.map((g) => g.rotateZ(0.92).translate(0.9, 3.9, 0))]),
      body: mergeGeometries([
        ...worn(), ...track(-20, 0, 32, 0), ...track(-7, 0, 21, -21), ...track(-7, 0, 21, 21), ...track(-20, -14, -20, 14), ...heads.flatMap(([x, , z]) => [...put([berm(7.4, 2.3, GRASS)], x, z, Math.atan2(z, x + 7)), post(x, 0, z, 6, 6, 0.4, CONCRETE)]),
        block(-7, 0, 0, 10, 3, 10, CONCRETE, { fore: 1.6, aft: 1.6, side: 1.6 }), post(-7, 3, 0, 2.2, 1.5, 4.6, OLIVE), ...truck(-22, -9, 1.4), ...truck(-22, 7, 1.75), ...truck(3, -27, 0.5),
        ...tent(-36, -12, 0.15), ...tent(-37, 0, 0), ...tent(-36, 12, -0.15), block(-10, 0, 21, 6, 2.4, 3, STEEL), post(-12, 2.4, 21, 0.3, 0.3, 1.8, SOOT), ...mast(-28, 22, 16), ...crates(8, 28, 0.4, 5), ...crates(-14, -25, 1.1, 4),
        ...[0, 1, 2].map((i) => block(-1, i * 1.5, 25 + i * 0.1, 9, 1.4, 1.6, i % 2 ? MOSS : OLIVE)),
      ]),
    };
  },
  battery() {
    /** @type {[number, number, number][]} */
    const heads = [[22, 1.2, -23], [33, 1.2, 0], [22, 1.2, 23]];
    const wall = (/** @type {number} */ r) => paint(new THREE.LatheGeometry([[r + 2.4, 0], [r + 1.5, 2.7], [r + 0.2, 2.7], [r, 0]].map(([a, b]) => new THREE.Vector2(a, b)), 14, Math.PI / 2 - 1.5, 3), CONCRETE);
    return {
      heads, muzzle: [19, 7], radar: scanner(5, WHITE), radarAt: [-1, 9.2, 0],
      head: mergeGeometries([
        post(0, 0, 0, 5.2, 5, 0.7, STEEL), block(-0.6, 0.7, 0, 11, 4.6, 8.4, OLIVE, { fore: 3.6, aft: 1.2, side: 1.7 }), block(-2.2, 5.3, 1.6, 1.8, 0.7, 1.8, MOSS), block(-1.2, 5.3, -1.7, 1.4, 0.9, 1.2, STEEL), block(3.2, 1.9, 0, 2.4, 2.4, 2.8, MOSS, { fore: 0.8, side: 0.4 }),
        rod([3, 3.2, 0], [9.5, 4.4, 0], 0.85, 0.62, STEEL, 10), rod([9.5, 4.4, 0], [18.4, 6, 0], 0.5, 0.4, STEEL, 10), rod([17.6, 5.86, 0], [19, 6.12, 0], 0.66, 0.66, SOOT, 10),
      ]),
      body: mergeGeometries([
        ...worn(), ...track(-24, 0, 24, 0), ...track(-14, 0, 14, -23), ...track(-14, 0, 14, 23), ...heads.flatMap(([x, , z]) => [post(x, 0, z, 9.6, 9.2, 1.2, CONCRETE), ...put([wall(9)], x, z, Math.atan2(z, x + 14)), ...crates(x - 11, z * 0.86 + 5, 0.3, 4)]),
        block(1, 0, 0, 15, 4.4, 15, CONCRETE, { fore: 4.4, aft: 2.6, side: 3 }), block(5.3, 2.2, 0, 2.2, 0.9, 11, SOOT, { fore: 1.2, side: 0.6 }), block(-0.5, 4.4, 0, 6.4, 2.8, 7, CONCRETE, { fore: 1.4, side: 1 }), block(1.9, 5.6, 0, 1.2, 0.7, 5.4, SOOT, { fore: 0.6 }), post(-1, 7.2, 0, 0.9, 0.7, 2, STEEL),
        rod([2.2, 7.9, -5], [2.2, 7.9, 5], 0.45, 0.45, OLIVE, 10), ...[-5, 5].map((z) => block(2.5, 7.35, z, 1.4, 1.1, 0.9, SOOT)), post(2.2, 7, 0, 0.7, 0.6, 0.9, STEEL),
        ...cellar(-19, -20, 0.35), ...cellar(-19, 20, -0.35), ...tent(-37, -7, 0.1), ...tent(-37, 6, -0.1), ...truck(-27, 2, 1.5), ...mast(-9, 13, 15), block(-10, 0, -12, 5, 2.2, 3, STEEL), post(-11.5, 2.2, -12, 0.28, 0.28, 1.6, SOOT),
      ]),
    };
  },
  flak() {
    /** @type {[number, number, number][]} */
    const heads = UNITS.flak.turrets.map(([ahead, right, y]) => [ahead, y, right]);
    return {
      heads, muzzle: [6, 6], radar: scanner(5.4, WHITE), radarAt: [3, 5.8, 0],
      head: mergeGeometries([
        post(0, 0, 0, 1.9, 1.6, 1.2, STEEL), block(-0.4, 1.2, 0, 3.4, 1.5, 3.4, OLIVE, { fore: 0.6, aft: 0.4, side: 0.3 }), ...[-1.5, 1.5].map((z) => block(0.5, 1.4, z, 2.6, 2.4, 0.9, MOSS, { fore: 0.7, aft: 0.4 })), dome(-0.9, 3.4, 0, 0.8),
        ...[-0.75, 0.75].flatMap((z) => [rod([0.6, 2.4, z], [5.6, 6.2, z], 0.24, 0.17, STEEL, 7), rod([5.2, 5.9, z], [5.9, 6.43, z], 0.3, 0.3, SOOT, 7)]),
      ]),
      body: mergeGeometries([
        ...worn(40, 35), ...track(-26, 0, 6, 0), ...track(3, 0, 21, -17), ...track(3, 0, 21, 17), ...track(-13, -21, -13, 21), ...heads.flatMap(([x, , z]) => [...put([berm(5, 1.8, SAND, 1.1)], x, z, Math.atan2(z, x)), post(x, 0, z, 4.2, 4.2, 0.3, CONCRETE), ...crates(x - 9, z * 0.8, 0.7, 3)]),
        block(3, 0, 0, 8, 3.4, 8, CONCRETE, { fore: 1.4, aft: 1.4, side: 1.4 }), post(3, 3.4, 0, 1.5, 1.1, 2.4, OLIVE), ...truck(-11, -3, 0.1), ...tent(-27, -9, 0.2), ...tent(-28, 2, 0), ...tent(-26, 13, -0.25), ...mast(-3, 13, 13), block(-4, 0, -13, 5, 2.2, 3, STEEL),
      ]),
    };
  },
  torpedoPost() {
    /** @type {[number, number, number][]} */
    const heads = [[25, 0.8, -15], [25, 0.8, 15]];
    const fish = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) => [paint(new THREE.CapsuleGeometry(0.62, 9, 3, 9).rotateZ(-Math.PI / 2).translate(x, y, z), STEEL), dome(x + 4.6, y, z, 0.66, RUST)];
    return {
      heads, muzzle: [8, 3], radar: mergeGeometries([post(0, 0, 0, 0.3, 0.3, 1, STEEL), block(0, 1, 0, 0.7, 0.7, 4.4, WHITE, { side: 0.2 })]), radarAt: [-15, 11.4, 0],
      head: mergeGeometries([
        post(0, 0, 0, 3, 2.8, 1, STEEL), block(-0.6, 1, 0, 7.4, 0.7, 5.6, MOSS), ...[-1.9, 0, 1.9].flatMap((z) => [rod([-6, 2.6, z], [7, 2.6, z], 0.92, 0.92, OLIVE, 12), rod([6.6, 2.6, z], [7.3, 2.6, z], 1.04, 1.04, SOOT, 12), ...[-4, 0, 3.6].map((x) => rod([x, 2.6, z], [x + 0.5, 2.6, z], 1.02, 1.02, MOSS, 12))]), block(-1.4, 3.4, 0, 2.6, 1.5, 2.4, OLIVE, { fore: 0.8, side: 0.3 }),
      ]),
      body: mergeGeometries([
        ...worn(43, 33), ...heads.map(([x, , z]) => block(x, 0, z, 17, 0.8, 13, CONCRETE, { fore: 0.6, aft: 0.6, side: 0.6 })), ...[-15, 15].flatMap((z) => [-1.1, 1.1].map((k) => block(5, 0.1, z + k, 26, 0.22, 0.3, STEEL))), block(5, 0, 0, 25, 0.14, 36, SHADE),
        block(-15, 0, 0, 15, 6.4, 34, CONCRETE, { fore: 1.4, aft: 2.6, side: 1.8 }), block(-15.4, 6.4, 0, 9, 0.7, 28, GRASS, { side: 1 }), ...[-11, 0, 11].map((z) => block(-7.9, 0, z, 0.5, 4.2, 6.4, STEEL, { fore: 0.3 })), block(-15, 7.1, 0, 5, 3.4, 6, CONCRETE, { fore: 1, side: 0.8 }), block(-12.8, 8.4, 0, 0.8, 0.9, 4.4, SOOT, { fore: 0.4 }), post(-15, 10.4, 0, 0.6, 0.5, 1, STEEL),
        ...[0, 1, 2, 3].flatMap((i) => fish(6, 1.3, -4.5 + i * 2)), ...[2.5, 9.5].map((x) => block(x, 0.14, -1.5, 0.6, 0.7, 9, MOSS)),
        post(7, 0, 9, 0.7, 0.5, 9, RUST), rod([7, 8.6, 9], [7, 8.6, -3], 0.35, 0.25, RUST), rod([7, 8.6, -2.4], [7, 4.6, -2.4], 0.07, 0.07, STEEL, 4), rod([7, 11, 9], [7, 8.7, 0], 0.08, 0.08, STEEL, 4), post(7, 9, 9, 0.4, 0.3, 2, RUST),
        ...tent(-33, -9, 0.15), ...tent(-34, 3, 0), ...truck(-26, 17, 0.5), ...mast(-6, 23, 14), ...crates(-3, -22, 0.3, 5),
      ]),
    };
  },
};
/** @type {Partial<Record<FortClass, Camp>>} */
const cache = {};
/** @param {FortClass} cls */
const camp = (cls) => (cache[cls] ??= build[cls]());

// ---------------------------------------------------------------- in the world

/** Draws every camp the player owns or has found, and what is left of the ones that were destroyed. */
export class Forts {
  /** @param {THREE.Material} material @param {Terrain} terrain @param {Fx} fx @param {(x: number, z: number, r: number, y: number) => void} flatten Levels the ground where a camp stands. */
  constructor(material, terrain, fx, flatten) {
    this.group = new THREE.Group(); this.material = material; this.terrain = terrain; this.fx = fx; this.flatten = flatten;
    this.burnt = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, color: 0x57514a });
    /** @type {Map<string, Fort>} */
    this.all = new Map();
  }

  /** @param {FortClass} cls @param {number} x @param {number} z @param {number} h @returns {Fort} */
  raise(cls, x, z, h) {
    const c = camp(cls), root = new THREE.Group(), solid = (/** @type {THREE.BufferGeometry} */ g) => { const m = new THREE.Mesh(g, this.material); m.castShadow = m.receiveShadow = true; root.add(m); return m; };
    solid(c.body); const heads = c.heads.map(([a, y, b]) => { const m = solid(c.head); m.position.set(a, y, b); return m; }), radar = solid(c.radar); radar.position.set(...c.radarAt);
    const y = this.terrain.height(x, z); this.flatten(x, z, RX * 1.05, y - 0.05);
    root.position.set(x, y, z); root.rotation.y = -h; this.group.add(root);
    return { cls, x, z, h, y, hp: 1, root, heads, radar, aim: heads.map(() => 0), aimTo: heads.map(() => 0), next: 0, ruin: false, smoke: 0, used: true };
  }

  /** @param {FortView[]} own @param {ContactView[]} contacts @param {number} dt game seconds */
  sync(own, contacts, dt) {
    for (const f of this.all.values()) f.used = f.ruin;
    const show = (/** @type {string} */ key, /** @type {FortClass} */ cls, /** @type {{ x: number, z: number, h: number, hp: number | null }} */ v) => {
      let f = this.all.get(key); if (f && Math.hypot(f.x - v.x, f.z - v.z) > 1) { f.root.removeFromParent(); f = undefined; }
      if (!f) this.all.set(key, (f = this.raise(cls, v.x, v.z, v.h))); f.used = true; if (v.hp !== null) f.hp = v.hp;
    };
    for (const f of own) show(`u${f.id}`, f.cls, f);
    for (const c of contacts) if (c.cls && isFort(c.cls) && c.err <= FIX_ERROR) show(c.id, c.cls, c);
    for (const [key, f] of this.all) {
      if (!f.used) { f.root.removeFromParent(); this.all.delete(key); continue; }
      if (!f.ruin) { f.radar.rotation.y -= dt * 1.1; f.heads.forEach((m, i) => { const top = (f.cls === 'flak' ? 6 : 1.1) * dt; f.aim[i] += clamp(angleDiff(f.aim[i], f.aimTo[i]), -top, top); m.rotation.y = -f.aim[i]; }); }
      if (f.hp < 0.62) this.burn(f, dt);
    }
  }

  /** @param {Fort} f @param {number} dt */
  burn(f, dt) {
    f.smoke += dt * (f.ruin ? 5 : f.hp < 0.35 ? 9 : 5);
    while (f.smoke > 1) {
      f.smoke--; const [a, , b] = camp(f.cls).heads[Math.floor(Math.random() * f.heads.length)], k = Math.random() * 0.9, p = this.at(f, a * k, b * k), g = 0.16 + Math.random() * 0.14;
      this.fx.puff(SMOKE, p.x, f.y + 5, p.z, [4, 13, 2], 6 + Math.random() * 4, 4, 20, [g, g, g, 0.55]); if (Math.random() < 0.4) this.fx.puff(FIRE, p.x, f.y + 3, p.z, [0, 8, 0], 0.8, 3, 6);
    }
  }

  /** A point of the camp on the map. @param {Fort} f @param {number} a ahead @param {number} b to the right */
  at(f, a, b) { const c = Math.cos(f.h), s = Math.sin(f.h); return { x: f.x + a * c - b * s, z: f.z + a * s + b * c }; }

  /** Shots of a fort leave from one of its launchers or guns. Everything else passes through. @param {GameEvent} e @returns {GameEvent} */
  handle(e) {
    if (e.type === 'sunk') { if (isFort(e.cls)) this.wreck(e); return e; }
    if (e.type !== 'turret' && !(e.type === 'shell' && e.kind === 'shell') && !(e.type === 'launch' && e.kind === 'sam')) return e;
    let f = null; for (const o of this.all.values()) if (!o.ruin && Math.hypot(o.x - e.x, o.z - e.z) < (e.type === 'turret' ? 40 : 5)) f = o; if (!f) return e;
    // Launchers and guns turn together and fire in turn. Anti-air guns each follow their own missile.
    const c = camp(f.cls), one = e.type === 'turret', near = c.heads.map(([a, , b]) => { const p = this.at(f, a, b); return Math.hypot(p.x - e.x, p.z - e.z); }), k = one ? near.indexOf(Math.min(...near)) : f.next++ % c.heads.length;
    const [a, y, b] = c.heads[k], from = this.at(f, a, b), to = e.type === 'launch' ? e.h : Math.atan2(e.tz - from.z, e.tx - from.x); f.aimTo = f.aimTo.map((t, i) => (one && i !== k ? t : to - f.h));
    const [out, up] = c.muzzle, x = from.x + Math.cos(to) * out, z = from.z + Math.sin(to) * out, h = f.y + y + up;
    if (e.type === 'shell') {
      this.fx.puff(FIRE, x, h, z, [Math.cos(to) * 24, 4, Math.sin(to) * 24], 0.22, 6, 13);
      for (let i = 0; i < 8; i++) this.fx.puff(SMOKE, x, h, z, [Math.cos(to) * 46 + (Math.random() - 0.5) * 26, 5 + Math.random() * 6, Math.sin(to) * 46 + (Math.random() - 0.5) * 26], 2.4 + Math.random(), 4, 13, [0.88, 0.87, 0.84, 0.65]);
    }
    return { ...e, x, z, y: h };
  }

  /** @param {GameEvent} e */
  wreck(e) {
    for (let i = 0; i < 5; i++) setTimeout(() => this.fx.blast(e.x + (Math.random() - 0.5) * 60, (e.y ?? 0) + 6, e.z + (Math.random() - 0.5) * 50, 1.2 + Math.random()), i * 420);
    for (const f of this.all.values()) if (!f.ruin && Math.hypot(f.x - e.x, f.z - e.z) < 5) {
      f.ruin = true; f.hp = 0; f.radar.rotation.set(0.5, 1, 1.2); f.radar.position.y -= 1.5;
      f.heads.forEach((m, i) => { m.rotation.set(0.12 * (i - 1), -f.aim[i] + (i - 1) * 0.7, -0.2 - 0.08 * i); m.position.y -= 0.7; });
      f.root.traverse((o) => { if (o instanceof THREE.Mesh) o.material = this.burnt; });
    }
  }
}
