import { DRAFT } from './config.js';
import { angleDiff, clamp, dist, headingTo, mod2pi } from './math.js';
/** @import { Pose, Vec2 } from './types.js' */
/** @import { Terrain } from './terrain.js' */

/**
 * Course planning. The client calls the same code to draw the preview that the server
 * calls to steer, so the dashed line is the line the ship will actually sail.
 */

const CELL = 110;

/**
 * @typedef {object} Nav
 * @property {(from: Vec2, to: Vec2) => Vec2[]} route
 * @property {(path: Vec2[]) => boolean} floats  True when the whole path has water under it.
 */

/** Island avoidance on a coarse grid. @param {Terrain} terrain @returns {Nav} */
export function createNav(terrain) {
  const n = Math.ceil(terrain.size / CELL), half = terrain.size / 2;
  const open = new Uint8Array(n * n);
  const wet = new Uint8Array(n * n);
  const at = (/** @type {number} */ i) => ({ x: ((i % n) + 0.5) * CELL - half, z: (Math.floor(i / n) + 0.5) * CELL - half });
  for (let i = 0; i < n * n; i++) { const p = at(i); wet[i] = terrain.height(p.x, p.z) < -DRAFT - 6 ? 1 : 0; }
  for (let i = 0; i < n * n; i++) {
    const x = i % n, z = Math.floor(i / n);
    let ok = 1;
    for (let a = -1; a <= 1 && ok; a++) for (let b = -1; b <= 1; b++) {
      const u = x + a, v = z + b;
      if (u < 0 || v < 0 || u >= n || v >= n || !wet[v * n + u]) { ok = 0; break; }
    }
    open[i] = ok;
  }
  // Cells with sea room all around. Routes prefer these and only hug the coast near either end.
  const roomy = new Uint8Array(n * n);
  for (let z = 2; z < n - 2; z++) for (let x = 2; x < n - 2; x++) {
    let ok = 1; for (let a = -2; a <= 2 && ok; a++) for (let b = -2; b <= 2; b++) if (!open[(z + b) * n + x + a]) { ok = 0; break; }
    roomy[z * n + x] = ok;
  }
  const cell = (/** @type {Vec2} */ p) => clamp(Math.floor((p.z + half) / CELL), 0, n - 1) * n + clamp(Math.floor((p.x + half) / CELL), 0, n - 1);

  /** @param {Vec2} a @param {Vec2} b */
  function clear(a, b) {
    const steps = Math.ceil(dist(a, b) / (CELL * 0.5));
    for (let i = 1; i < steps; i++) {
      const p = { x: a.x + ((b.x - a.x) * i) / steps, z: a.z + ((b.z - a.z) * i) / steps }, c = cell(p);
      if (!open[c] || (!roomy[c] && dist(p, a) > 420 && dist(p, b) > 420)) return false;
    }
    return true;
  }
  /** Closest sailable cell. @param {number} start */
  function nearestOpen(start) {
    if (open[start]) return start;
    const sx = start % n, sz = Math.floor(start / n);
    for (let r = 1; r < 40; r++) {
      let best = -1, bd = Infinity;
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
        if (Math.max(Math.abs(a), Math.abs(b)) !== r) continue;
        const u = sx + a, v = sz + b;
        if (u < 0 || v < 0 || u >= n || v >= n || !open[v * n + u]) continue;
        const d = a * a + b * b; if (d < bd) { bd = d; best = v * n + u; }
      }
      if (best >= 0) return best;
    }
    return start;
  }

  const g = new Float32Array(n * n), from = new Int32Array(n * n);
  /** @param {Vec2} a @param {Vec2} b @returns {Vec2[]} waypoints after a, ending at or near b */
  function route(a, b) {
    const goal = nearestOpen(cell(b)), end = goal === cell(b) ? b : at(goal);
    if (clear(a, end)) return [end];
    const start = nearestOpen(cell(a));
    g.fill(Infinity); g[start] = 0; from[start] = -1;
    const gx = goal % n, gz = Math.floor(goal / n);
    const est = (/** @type {number} */ i) => Math.hypot((i % n) - gx, Math.floor(i / n) - gz);
    /** @type {[number, number][]} binary heap of [cost, cell] */
    const heap = [[est(start), start]];
    const push = (/** @type {[number, number]} */ e) => {
      let i = heap.push(e) - 1;
      while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
    };
    const pop = () => {
      const top = heap[0], last = /** @type {[number, number]} */ (heap.pop());
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ;) {
          const l = 2 * i + 1, r = l + 1; let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m;
        }
      }
      return top;
    };
    while (heap.length) {
      const [f, i] = pop();
      if (i === goal) break;
      if (f > g[i] + est(i) + 1e-3) continue;
      const x = i % n, z = Math.floor(i / n);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        const u = x + dx, v = z + dz, j = v * n + u;
        if ((!dx && !dz) || u < 0 || v < 0 || u >= n || v >= n || !open[j]) continue;
        const c = g[i] + Math.hypot(dx, dz) * (roomy[j] ? 1 : 3);
        if (c < g[j] - 1e-4) { g[j] = c; from[j] = i; push([c + est(j), j]); }
      }
    }
    if (g[goal] === Infinity) return [end];
    /** @type {Vec2[]} */
    const cells = []; for (let i = goal; i !== -1; i = from[i]) cells.push(at(i));
    cells.reverse(); cells[cells.length - 1] = end;
    // Pull the string tight.
    /** @type {Vec2[]} */
    const out = []; let cur = a;
    for (let i = 0; i < cells.length;) {
      let j = cells.length - 1; while (j > i && !clear(cur, cells[j])) j--;
      cur = cells[j]; out.push(cur); i = j + 1;
    }
    return out;
  }
  const floats = (/** @type {Vec2[]} */ path) => path.every((p) => terrain.height(p.x, p.z) < -DRAFT - 2);
  return { route, floats };
}

/**
 * Shortest turn, straight, turn path between two poses (Dubins).
 * @param {Pose} a @param {Pose} b @param {number} R
 */
function dubins(a, b, R) {
  const dx = b.x - a.x, dz = b.z - a.z, D = Math.hypot(dx, dz) / R, th = Math.atan2(dz, dx);
  const p0 = mod2pi(a.h - th), p1 = mod2pi(b.h - th);
  const sa = Math.sin(p0), sb = Math.sin(p1), ca = Math.cos(p0), cb = Math.cos(p1), cab = Math.cos(p0 - p1);
  /** @type {{ len: number, seg: number[], dir: number[] } | null} */
  let best = null;
  const take = (/** @type {number} */ t, /** @type {number} */ p, /** @type {number} */ q, /** @type {number[]} */ dir) => {
    if (!best || t + p + q < best.len) best = { len: t + p + q, seg: [t, p, q], dir };
  };
  let s = 2 + D * D - 2 * cab + 2 * D * (sa - sb);
  if (s >= 0) { const k = Math.atan2(cb - ca, D + sa - sb); take(mod2pi(k - p0), Math.sqrt(s), mod2pi(p1 - k), [1, 0, 1]); }
  s = 2 + D * D - 2 * cab + 2 * D * (sb - sa);
  if (s >= 0) { const k = Math.atan2(ca - cb, D - sa + sb); take(mod2pi(p0 - k), Math.sqrt(s), mod2pi(k - p1), [-1, 0, -1]); }
  s = -2 + D * D + 2 * cab + 2 * D * (sa + sb);
  if (s >= 0) { const p = Math.sqrt(s), k = Math.atan2(-ca - cb, D + sa + sb) - Math.atan2(-2, p); take(mod2pi(k - p0), p, mod2pi(k - p1), [1, 0, -1]); }
  s = -2 + D * D + 2 * cab - 2 * D * (sa + sb);
  if (s >= 0) { const p = Math.sqrt(s), k = Math.atan2(ca + cb, D - sa - sb) - Math.atan2(2, p); take(mod2pi(p0 - k), p, mod2pi(p1 - k), [-1, 0, 1]); }
  return /** @type {{ len: number, seg: number[], dir: number[] }} */ (/** @type {unknown} */ (best));
}

/** @param {Pose} a @param {{ seg: number[], dir: number[] }} d @param {number} R @param {Vec2[]} out @returns {Pose} */
function sample(a, d, R, out) {
  let { x, z, h } = a;
  for (let k = 0; k < 3; k++) {
    const L = d.seg[k] * R, n = Math.max(1, Math.ceil(L / 24)), ds = L / n;
    if (L < 0.01) continue;
    for (let i = 0; i < n; i++) {
      const dh = (d.dir[k] * ds) / R;
      x += Math.cos(h + dh / 2) * ds; z += Math.sin(h + dh / 2) * ds; h += dh;
      out.push({ x, z });
    }
  }
  return { x, z, h };
}

/**
 * Sailable course through waypoints. Without a final heading the ship keeps whatever is shortest.
 * @param {Nav} nav @param {Pose} from @param {Vec2} to @param {number} R @param {number | null} [heading]
 * @returns {{ path: Vec2[], end: Pose }}
 */
export function planCourse(nav, from, to, R, heading = null) {
  const pts = nav.route(from, to);
  let first = null;
  // Comfortable turns first. If one would clip a shoal, cut corners earlier or later, then use full rudder.
  for (const r of [R, R * 0.8]) for (const cut of pts.length > 1 ? [0.5, 0.15, 0.85] : [0.5]) {
    const c = lay(nav, pts, from, r, heading, cut);
    if (nav.floats(c.path)) return c;
    first ??= c;
  }
  return heading === null ? /** @type {{ path: Vec2[], end: Pose }} */ (first) : planCourse(nav, from, to, R, null);
}

/**
 * @param {Nav} nav @param {Vec2[]} pts @param {Pose} from @param {number} R @param {number | null} heading
 * @param {number} cut  How far a corner heading leans toward the next leg, 0..1.
 * @returns {{ path: Vec2[], end: Pose }}
 */
function lay(nav, pts, from, R, heading, cut) {
  /** @type {Vec2[]} */
  const path = [];
  let pose = from;
  pts.forEach((p, i) => {
    const last = i === pts.length - 1;
    /** @type {number | null} */
    let h = last ? heading : null;
    if (!last) {
      const inn = headingTo(pose, p), out = headingTo(p, pts[i + 1]);
      h = inn + angleDiff(inn, out) * cut;
    }
    // With a free final heading, take the shortest approach that stays afloat.
    const options = h !== null ? [dubins(pose, { ...p, h }, R)]
      : Array.from({ length: 32 }, (_, k) => dubins(pose, { ...p, h: (k / 32) * Math.PI * 2 }, R)).sort((a, b) => a.len - b.len);
    /** @type {Vec2[]} */
    let leg = [], end = pose;
    for (const [k, o] of options.entries()) {
      /** @type {Vec2[]} */
      const tryLeg = [], tryEnd = sample(pose, o, R, tryLeg), ok = options.length === 1 || nav.floats(tryLeg);
      if (ok || k === 0) { leg = tryLeg; end = tryEnd; }
      if (ok) break;
    }
    pose = end; for (const q of leg) path.push(q);
  });
  return { path, end: pose };
}

/**
 * Route a torpedo swims while searching, starting at p and heading h.
 * @param {Vec2} p @param {number} h @param {import('./types.js').SearchPattern} pattern @returns {Vec2[]}
 */
export function searchPattern(p, h, pattern) {
  /** @type {Vec2[]} */
  const out = [];
  const put = (/** @type {number} */ f, /** @type {number} */ s) => out.push({ x: p.x + Math.cos(h) * f - Math.sin(h) * s, z: p.z + Math.sin(h) * f + Math.cos(h) * s });
  if (pattern === 'snake') for (let i = 1; i <= 110; i++) put(i * 34, Math.sin(i * 0.19) * 420 * Math.min(1, i / 9));
  else if (pattern === 'circle') for (let i = 1; i <= 170; i++) { const a = i * 0.11; put(Math.sin(a) * 420, (1 - Math.cos(a)) * 420); }
  else for (let i = 1; i <= 230; i++) { const a = i * 0.13, r = 170 + i * 5; put(Math.sin(a) * r, (1 - Math.cos(a)) * r - (r - 170)); }
  return out;
}

/**
 * Curve from a to b, pulled sideways by the handle c.
 * @param {Vec2} a @param {Vec2} b @param {Vec2} c @returns {Vec2[]}
 */
export function bend(a, b, c) {
  const n = clamp(Math.ceil(dist(a, b) / 90), 6, 60);
  return Array.from({ length: n }, (_, i) => {
    const t = (i + 1) / n, u = 1 - t;
    return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, z: u * u * a.z + 2 * u * t * c.z + t * t * b.z };
  });
}
