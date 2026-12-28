import * as THREE from 'three';
import { rng } from '../../shared/math.js';

/** Lattice cells in the tile and texels across it. */
const CELLS = 64, SIZE = 512;

/**
 * Value noise and its gradient as one tiling texture with mip levels. A lookup costs one fetch
 * instead of four integer hashes, and small patterns average out by themselves when far away.
 */
function bake() {
  const r = rng(9), grid = Float32Array.from({ length: CELLS * CELLS }, r), at = (/** @type {number} */ i, /** @type {number} */ j) => grid[(j % CELLS) * CELLS + (i % CELLS)];
  let data = new Float32Array(SIZE * SIZE * 4), n = SIZE;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = ((i + 0.5) / n) * CELLS, y = ((j + 0.5) / n) * CELLS, ix = Math.floor(x), iy = Math.floor(y), f = x - ix, g = y - iy, k = (j * n + i) * 4;
    const u = f * f * f * (f * (f * 6 - 15) + 10), v = g * g * g * (g * (g * 6 - 15) + 10), du = 30 * f * f * (f * (f - 2) + 1), dv = 30 * g * g * (g * (g - 2) + 1);
    const a = at(ix, iy), b = at(ix + 1, iy) - a, c = at(ix, iy + 1) - a, d = a - at(ix + 1, iy) - at(ix, iy + 1) + at(ix + 1, iy + 1);
    data[k] = a + b * u + c * v + d * u * v; data[k + 1] = du * (b + d * v); data[k + 2] = dv * (c + d * u); data[k + 3] = 1;
  }
  const half = (/** @type {Float32Array} */ s) => { const o = new Uint16Array(s.length); for (let i = 0; i < s.length; i++) o[i] = THREE.DataUtils.toHalfFloat(s[i]); return o; };
  const mips = [{ data: half(data), width: n, height: n }];
  while (n > 1) {
    const m = n / 2, o = new Float32Array(m * m * 4);
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) for (let c = 0; c < 4; c++) o[(j * m + i) * 4 + c] = (data[(j * 2 * n + i * 2) * 4 + c] + data[(j * 2 * n + i * 2 + 1) * 4 + c] + data[((j * 2 + 1) * n + i * 2) * 4 + c] + data[((j * 2 + 1) * n + i * 2 + 1) * 4 + c]) / 4;
    data = o; n = m; mips.push({ data: half(o), width: m, height: m });
  }
  const t = new THREE.DataTexture(mips[0].data, SIZE, SIZE, THREE.RGBAFormat, THREE.HalfFloatType);
  t.mipmaps = mips; t.generateMipmaps = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true;
  return t;
}

/** Uniform every shader that includes NOISE needs, as `tNoise`. */
export const noiseMap = { value: bake() };
