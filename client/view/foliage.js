import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, rng, smoothstep, TAU } from '../../shared/math.js';

/**
 * Shapes that grow and lie on the islands. Each one holds three levels of detail in a single
 * index buffer; drawing picks a range, so changing level costs nothing.
 *
 * @typedef {object} Shape
 * @property {THREE.BufferGeometry} geometry  position, normal and `aInfo` (light that reaches this spot; 0 leaf, 1 wood, 2 spray of leaves; uv of the spray)
 * @property {[start: number, count: number][]} ranges  Finest first.
 */

/** @param {{ p: number[], n: number[], a: number[], index: number[] }[]} levels @returns {Shape} */
function pack(levels) {
  const p = [], n = [], a = [], index = [], /** @type {[number, number][]} */ ranges = [];
  for (const l of levels) { const base = p.length / 3; ranges.push([index.length, l.index.length]); for (const v of l.p) p.push(v); for (const v of l.n) n.push(v); for (const v of l.a) a.push(v); for (const i of l.index) index.push(i + base); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('aInfo', new THREE.Float32BufferAttribute(a, 4)); g.setIndex(index);
  return { geometry: g, ranges };
}

/**
 * Pushes a sphere into shape and drops what the camera above can never see.
 * @param {number} detail @param {(d: THREE.Vector3) => [radius: number, light: number]} form @param {number} squash @param {number} cut
 */
function ball(detail, form, squash, cut) {
  const src = new THREE.IcosahedronGeometry(1, detail); src.deleteAttribute('uv'); src.deleteAttribute('normal');
  const g = mergeVertices(src, 1e-4), pos = g.attributes.position, d = new THREE.Vector3(), a = [], idx = /** @type {THREE.BufferAttribute} */ (g.index), index = [];
  for (let i = 0; i < pos.count; i++) { d.fromBufferAttribute(pos, i).normalize(); const [r, light] = form(d); pos.setXYZ(i, d.x * r, d.y * r * squash, d.z * r); a.push(light, 0, 0, 0); }
  for (let i = 0; i < idx.count; i += 3) { const t = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)]; if (t.some((k) => pos.getY(k) > cut)) index.push(...t); }
  g.computeVertexNormals();
  return { p: [...pos.array], n: [...g.attributes.normal.array], a, index };
}

/**
 * Broadleaf tree. The crown is a handful of boughs, each a dark core wrapped in sprays of leaves,
 * so it has the uneven outline and shaded gaps of a real one. Sprays are flat cards cut out by
 * `leafMap`: a leafy edge for two triangles each.
 * @param {number} seed @param {number} lift  Height of the crown's middle. Zero makes a bush without a trunk.
 */
export function tree(seed, lift) {
  const r0 = rng(seed), ring = lift ? 6 : 3, turn = r0() * TAU;
  const boughs = Array.from({ length: ring + 1 }, (_, i) => {
    const t = turn + ((i + (r0() - 0.5) * 0.5) / ring) * TAU, far = i < ring ? 0.50 + r0() * 0.14 : 0.08;
    return { x: Math.cos(t) * far, y: i < ring ? (r0() - 0.5) * 0.24 : 0.22 + r0() * 0.1, z: Math.sin(t) * far, R: i < ring ? 0.38 + r0() * 0.12 : 0.48 };
  });
  /** @param {number} detail of the cores @param {number} core size @param {number} dark light on the cores @param {number} count sprays per bough @param {number} size @param {boolean} trunk */
  const level = (detail, core, dark, count, size, trunk) => {
    const r = rng(seed + 1), o = { p: /** @type {number[]} */ ([]), n: /** @type {number[]} */ ([]), a: /** @type {number[]} */ ([]), index: /** @type {number[]} */ ([]) }, n = new THREE.Vector3(), d = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3();
    for (const b of boughs) {
      const c = ball(detail, (q) => [core * b.R, smoothstep(-0.8, 0.8, q.y + b.y) * dark], 0.85, -0.12), base0 = o.p.length / 3;
      for (let i = 0; i < c.p.length; i += 3) o.p.push(c.p[i] + b.x, c.p[i + 1] + b.y + lift, c.p[i + 2] + b.z); for (const k of c.n) o.n.push(k); for (const k of c.a) o.a.push(k); for (const k of c.index) o.index.push(k + base0);
      for (let i = 0; i < count; i++) {
        const y = 1 - ((i + 0.5) / count) * 1.05, k = Math.sqrt(Math.max(0, 1 - y * y)), t = i * 2.39996 + b.x * 9 + r() * 0.7; d.set(Math.cos(t) * k, y, Math.sin(t) * k);
        // Sprays lean outward but always turn enough toward the sky to be seen from above.
        n.set(d.x + (r() - 0.5) * 0.8, d.y * 0.7 + 0.7, d.z + (r() - 0.5) * 0.8).normalize(); u.set(r() - 0.5, 0, r() - 0.5).cross(n).normalize(); v.crossVectors(n, u);
        const m = size * b.R * (0.85 + r() * 0.35), glow = (0.45 + 0.55 * smoothstep(-0.25, 0.9, y + b.y * 0.8)) * (0.78 + r() * 0.36), base = o.p.length / 3;
        for (const [e, g] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const x = d.x * b.R * 0.8 + (u.x * e + v.x * g) * m, h = d.y * b.R * 0.72 + (u.y * e + v.y * g) * m, z = d.z * b.R * 0.8 + (u.z * e + v.z * g) * m, l = Math.hypot(x, h + 0.12, z);
          o.p.push(x + b.x, h + b.y + lift, z + b.z); o.n.push(x / l * 0.65 + n.x * 0.35 + b.x * 0.3, (h + 0.12) / l * 0.65 + n.y * 0.35, z / l * 0.65 + n.z * 0.35 + b.z * 0.3); o.a.push(glow, 2, e * 0.5 + 0.5, g * 0.5 + 0.5);
        }
        o.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
    if (trunk) for (let i = 0, base = o.p.length / 3; i <= 4; i++) {
      const t = (i / 4) * TAU, c = Math.cos(t), q = Math.sin(t); o.p.push(c * 0.09, 0, q * 0.09, c * 0.06, lift, q * 0.06); o.n.push(c, 0.2, q, c, 0.2, q); o.a.push(0.6, 1, 0, 0, 0.5, 1, 0, 0);
      if (i < 4) { const j = base + i * 2; o.index.push(j, j + 1, j + 2, j + 2, j + 1, j + 3); }
    }
    return o;
  };
  const far = ball(0, (d) => [0.98, smoothstep(-0.7, 0.9, d.y) * 0.85], 0.6, -0.2); for (let i = 1; i < far.p.length; i += 3) far.p[i] += lift;
  return pack([level(0, 0.84, 0.62, 8, 0.64, lift > 0), level(0, 0.98, 0.85, 2, 0.95, false), far]);
}

/** One spray of leaves: shade in red, tilt of each leaf in green and blue, outline in alpha. */
function drawLeaves() {
  const N = 256, r = rng(12), px = new Float32Array(N * N * 4).fill(0.5); for (let i = 3; i < px.length; i += 4) px[i] = 0;
  const count = 44;
  for (let i = 0; i < count; i++) {
    // Outer leaves first, so the ones nearer the middle lie on top.
    const from = 0.52 * (1 - i / count) ** 0.6, t = i * 2.39996, turn = t + (r() - 0.5) * 1.3, L = 0.38 + r() * 0.10, w = L * 0.21, x0 = Math.cos(t) * from, y0 = Math.sin(t) * from, c = Math.cos(turn), q = Math.sin(turn), shade = 0.58 + r() * 0.4, nx = r(), ny = r();
    const box = (/** @type {number} */ v) => clamp(Math.round((v * 0.5 + 0.5) * N), 0, N - 1);
    for (let j = box(y0 - L); j <= box(y0 + L); j++) for (let k = box(x0 - L); k <= box(x0 + L); k++) {
      const x = ((k + 0.5) / N) * 2 - 1 - x0, y = ((j + 0.5) / N) * 2 - 1 - y0, along = (x * c + y * q) / L, side = Math.abs(y * c - x * q); if (along < 0 || along > 1) continue;
      const a = clamp((w * Math.sin(Math.PI * along ** 0.75) - side) * N * 0.4 + 0.5, 0, 1); if (!a) continue;
      const o = (j * N + k) * 4, rib = side < w * 0.12 ? 0.10 : 0; px[o] += (shade * (0.72 + 0.35 * along) + rib - px[o]) * a; px[o + 1] += (nx - px[o + 1]) * a; px[o + 2] += (ny - px[o + 2]) * a; px[o + 3] = Math.max(px[o + 3], a);
    }
  }
  // Averaging would thin the leaves out at a distance, so every smaller copy is scaled to keep the same cover.
  let data = px, n = N, cover = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 0.5) cover += 1 / (N * N);
  const bytes = (/** @type {Float32Array} */ d) => { const all = d.filter((_, i) => i % 4 === 3).sort(), at = all[Math.min(all.length - 1, Math.floor(all.length * (1 - cover)))], k = 0.5 / Math.max(at, 0.05); return Uint8Array.from(d, (v, i) => clamp(Math.round(v * (i % 4 === 3 ? k : 1) * 255), 0, 255)); };
  const mips = [{ data: Uint8Array.from(px, (v) => clamp(Math.round(v * 255), 0, 255)), width: N, height: N }];
  while (n > 1) {
    const m = n / 2, o = new Float32Array(m * m * 4);
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) for (let c = 0; c < 4; c++) o[(j * m + i) * 4 + c] = (data[(j * 2 * n + i * 2) * 4 + c] + data[(j * 2 * n + i * 2 + 1) * 4 + c] + data[((j * 2 + 1) * n + i * 2) * 4 + c] + data[((j * 2 + 1) * n + i * 2 + 1) * 4 + c]) / 4;
    data = o; n = m; mips.push({ data: bytes(o), width: m, height: m });
  }
  const t = new THREE.DataTexture(mips[0].data, N, N); t.mipmaps = mips; t.generateMipmaps = false; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
/** Uniform `tLeaf` for everything that draws trees. */
export const leafMap = { value: drawLeaves() };

/** Boulder: a ball planed off by random cuts, so it has flat faces and hard edges. @param {number} seed */
export function boulder(seed) {
  const r = rng(seed), cuts = Array.from({ length: 11 }, () => ({ n: new THREE.Vector3(r() * 2 - 1, r() * 1.6 - 0.5, r() * 2 - 1).normalize(), h: 0.62 + r() * 0.3 }));
  /** @param {THREE.Vector3} d @returns {[number, number]} */
  const form = (d) => { let m = 1.05; for (const c of cuts) { const k = d.dot(c.n); if (k > 0.05) m = Math.min(m, c.h / k); } return [m, smoothstep(-0.5, 0.35, d.y)]; };
  return pack([ball(4, form, 0.78, -0.1), ball(2, form, 0.78, -0.1), ball(0, form, 0.78, 0)]);
}

/** Coconut palm: a leaning trunk and a star of drooping, feathered fronds. @param {number} seed */
export function palm(seed) {
  const r = rng(seed), top = 1.55, lean = 0.3, N = 11;
  const blades = Array.from({ length: N }, (_, i) => ({ a: (i / N) * TAU + (r() - 0.5) * 0.35, L: 0.84 + r() * 0.26, lift: 0.16 + r() * 0.34, bend: (r() - 0.5) * 0.5 }));
  /** @param {number} count @param {number} segments @param {boolean} feather */
  const level = (count, segments, feather) => {
    /** @type {{ p: number[], n: number[], a: number[], index: number[] }} */
    const o = { p: [], n: [], a: [], index: [] };
    const push = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, /** @type {number[]} */ n, /** @type {number} */ light, /** @type {number} */ wood) => { o.p.push(x, y, z); o.n.push(...n); o.a.push(light, wood, 0, 0); return o.p.length / 3 - 1; };
    for (let b = 0; b < count; b++) {
      const f = blades[Math.floor((b * N) / count)]; let last = [0, 0, 0];
      for (let s = 0; s <= segments; s++) {
        const t = s / segments, ang = f.a + f.bend * t * t, c = Math.cos(ang), q = Math.sin(ang), R = 0.05 + f.L * t, y = top + f.lift * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.75) - 0.52 * t ** 2.4;
        // Every other step is narrow, which reads as leaflets from above.
        const w = 0.19 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.9)) ** 0.7 * (feather && s % 2 ? 0.42 : 1) + 0.008, x = c * R + lean, z = q * R;
        const l = push(x - q * w, y - w * 0.55, z + c * w, [-q * 0.6 + c * 0.2, 0.8, c * 0.6 + q * 0.2], 0.62 + 0.3 * t, 0), m = push(x, y, z, [c * 0.25, 0.97, q * 0.25], 0.8 + 0.2 * t, 0), h = push(x + q * w, y - w * 0.55, z - c * w, [q * 0.6 + c * 0.2, 0.8, -c * 0.6 + q * 0.2], 0.62 + 0.3 * t, 0);
        if (s) o.index.push(last[0], l, last[1], last[1], l, m, last[1], m, last[2], last[2], m, h);
        last = [l, m, h];
      }
    }
    if (feather) { // trunk
      const ring = (/** @type {number} */ t) => [0, 1, 2, 3].map((i) => { const a = (i / 4) * TAU, w = 0.055 * (1.5 - t * 0.6); return push(lean * t * t + Math.cos(a) * w, top * t, Math.sin(a) * w, [Math.cos(a), 0.2, Math.sin(a)], 0.7, 1); });
      let a = ring(0); for (const t of [0.5, 1]) { const b = ring(t); for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; o.index.push(a[i], b[i], a[j], a[j], b[i], b[j]); } a = b; }
    }
    return o;
  };
  return pack([level(N, 10, true), level(9, 3, false), level(6, 1, false)]);
}
