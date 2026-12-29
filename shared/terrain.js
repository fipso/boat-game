import { clamp, noise, rng, smoothstep, TAU } from './math.js';
/** @import { MapSpec, Vec2 } from './types.js' */

/**
 * Seabed and islands. Generated from the map seed on both ends, so the server can
 * run ships aground on exactly the coast the client draws and no map is transferred.
 *
 * @typedef {object} Island
 * @property {number} x
 * @property {number} z
 * @property {number} r
 * @property {number} amp
 *
 * @typedef {object} Terrain
 * @property {number} size
 * @property {Island[]} islands
 * @property {(x: number, z: number) => number} height  Metres above sea level, negative is water.
 * @property {(a: Vec2, b: Vec2, top?: number, eye?: number) => boolean} blocked  Land hides b from a. `eye` is how high a looks out from and `top` how high b reaches, both a ship's masts unless given.
 * @property {(a: Vec2, b: Vec2) => boolean} muffled    Land keeps the sound of b from a.
 */

const CELL = 800;
/** Height of a ship's masts. Lower land hides nothing. */
export const MAST = 14;
/** Metres between the points checked along a line of sight. */
export const SIGHT_STEP = 90;

/** @param {MapSpec} map @returns {Terrain} */
export function createTerrain(map) {
  const rand = rng(map.seed), half = map.size / 2;
  /** @type {Island[]} */
  const islands = (map.islands ?? []).map((i) => ({ ...i, amp: 0.27 }));
  /** @param {number} x @param {number} z @param {number} r */
  const free = (x, z, r) => map.clear.every((c) => Math.hypot(c.x - x, c.z - z) > c.r + r * 1.6);

  for (let g = 0; g < map.groups; g++) {
    let gx = 0, gz = 0;
    for (let tries = 0; tries < 40; tries++) {
      gx = (rand() - 0.5) * map.size * 0.86; gz = (rand() - 0.5) * map.size * 0.86;
      if (free(gx, gz, 900)) break;
    }
    const n = 2 + Math.floor(rand() * 5), axis = rand() * TAU, spread = 700 + rand() * 900;
    for (let i = 0; i < n; i++) {
      const along = (i - (n - 1) / 2) * spread * (0.7 + rand() * 0.5), off = (rand() - 0.5) * spread;
      const x = gx + Math.cos(axis) * along - Math.sin(axis) * off, z = gz + Math.sin(axis) * along + Math.cos(axis) * off;
      const r = i === 0 ? 480 + rand() * 420 : 170 + rand() * 380;
      if (free(x, z, r)) islands.push({ x, z, r, amp: rand() < 0.2 ? 0.1 : 0.2 + rand() * 0.1 });
    }
  }

  // Bucket islands so open sea costs almost nothing.
  /** @type {Map<number, Island[]>} */
  const buckets = new Map();
  const key = (/** @type {number} */ cx, /** @type {number} */ cz) => cx * 4096 + cz;
  for (const s of islands) {
    const reach = s.r * 2.6;
    for (let cx = Math.floor((s.x - reach) / CELL); cx <= Math.floor((s.x + reach) / CELL); cx++)
      for (let cz = Math.floor((s.z - reach) / CELL); cz <= Math.floor((s.z + reach) / CELL); cz++) {
        const k = key(cx, cz), list = buckets.get(k);
        if (list) list.push(s); else buckets.set(k, [s]);
      }
  }

  /** @param {number} x @param {number} z */
  function height(x, z) {
    let d = -(0.075 + 0.075 * noise(x / 5200 + 9, z / 5200 + 4) + 0.03 * noise(x / 1500, z / 1500));
    const near = buckets.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (near) {
      const wx = x + (noise(x / 380 + 3, z / 380) - 0.5) * 330 + (noise(x / 120, z / 120 + 7) - 0.5) * 80;
      const wz = z + (noise(x / 380 + 40, z / 380 + 9) - 0.5) * 330 + (noise(x / 120 + 70, z / 120) - 0.5) * 80;
      let b = 0;
      for (const s of near) {
        const q = ((wx - s.x) ** 2 + (wz - s.z) ** 2) / (s.r * s.r);
        // Reaches zero exactly at the bucket edge, so there is no seam.
        if (q < 4.6) b += (s.amp * Math.exp(-q) + 0.045 * Math.exp(-q * 0.4)) * clamp((4.6 - q) / 1.6, 0, 1);
      }
      d += Math.min(b, 0.34) + ((noise(x / 170, z / 170) - 0.5) * 0.03 + (noise(x / 55, z / 55) - 0.5) * 0.012) * Math.min(1, b * 12);
    }
    const edge = Math.max(Math.abs(x), Math.abs(z)) / half;
    if (edge > 1) d -= (edge - 1) * 0.4;
    return d > 0 ? 95 * (1 - Math.exp(-d * 6.5)) : -Math.min((-d) ** 1.9 * 48000 * smoothstep(0, 0.09, -d) ** 0.6, 1800);
  }

  /** Whether land reaches above the straight line between two points. @param {Vec2} a @param {number} ya @param {Vec2} b @param {number} yb */
  function crosses(a, ya, b, yb) {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / SIGHT_STEP);
    for (let i = 1; i < n; i++) { const k = i / n; if (height(a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k) > ya + (yb - ya) * k) return true; }
    return false;
  }

  return { size: map.size, islands, height, blocked: (a, b, top = MAST, eye = MAST) => crosses(a, Math.max(MAST, eye), b, Math.max(MAST, top)), muffled: (a, b) => crosses(a, 0, b, 0) };
}
