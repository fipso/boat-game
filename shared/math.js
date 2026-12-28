/** @import { Vec2 } from './types.js' */

export const TAU = Math.PI * 2;
/** @param {number} x @param {number} a @param {number} b */
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
/** @param {number} a @param {number} b @param {number} t */
export const lerp = (a, b, t) => a + (b - a) * t;
/** @param {number} a @param {number} b @param {number} x */
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** @param {number} a wraps to 0..2pi */
export const mod2pi = (a) => a - TAU * Math.floor(a / TAU);
/** Shortest signed turn from a to b. @param {number} a @param {number} b */
export const angleDiff = (a, b) => { const d = mod2pi(b - a); return d > Math.PI ? d - TAU : d; };
/** @param {Vec2} a @param {Vec2} b */
export const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
/** Heading from a to b. @param {Vec2} a @param {Vec2} b */
export const headingTo = (a, b) => Math.atan2(b.z - a.z, b.x - a.x);
/** Moves x toward target by at most step. @param {number} x @param {number} target @param {number} step */
export const approach = (x, target, step) => (x < target ? Math.min(x + step, target) : Math.max(x - step, target));
/** Compass bearing in whole degrees, north is up (-z). @param {number} h */
export const bearing = (h) => (Math.round((h * 180) / Math.PI + 90) % 360 + 360) % 360;

/** Small seeded generator (mulberry32). @param {number} seed @returns {() => number} */
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** @param {number} ix @param {number} iz */
function hash(ix, iz) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Value noise, 0..1. @param {number} x @param {number} z */
export function noise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
