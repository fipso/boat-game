import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { UNITS } from '../../shared/config.js';
import { AMBER, block, DARK, fin, paint, PLAIN, post, SOOT, tube, WHITE } from './parts.js';
/** @import { UnitClass } from '../../shared/types.js' */

/** Outline of the hull from above, for ghosts and glyphs. @param {UnitClass} cls @returns {[number, number][]} */
export function outline(cls) {
  const s = UNITS[cls], L = s.length / 2, B = s.beam / 2;
  const half = s.sub ? [[1, 0], [0.97, 0.5], [0.88, 0.9], [0.75, 1], [-0.4, 1], [-0.8, 0.5], [-0.8, 1.7], [-0.92, 1.7], [-0.92, 0.25], [-1, 0]] : [[1, 0], [0.82, 0.38], [0.55, 0.78], [0.3, 0.97], [0.12, 1], [-0.9, 0.95], [-1, 0.86]];
  return /** @type {[number, number][]} */ ([...half.map(([x, y]) => [x * L, y * B]), ...half.slice().reverse().map(([x, y]) => [x * L, -y * B])]);
}

/** @param {number} r @param {number} l @param {number} color */
const rod = (r, l, color) => paint(new THREE.CapsuleGeometry(r, l, 6, 18).rotateZ(-Math.PI / 2), color, PLAIN, true);
export const torpedoGeometry = () => mergeGeometries([rod(1.1, 15, 0x3d4a52), paint(new THREE.SphereGeometry(1.15, 18, 12).translate(7.6, 0, 0), 0xe7ecee, PLAIN, true), tube([4.6, 0, 0], [5.1, 0, 0], 1.13, 1.13, AMBER, 18), ...[0, 1, 2, 3].map((i) => fin(-7.4, 2, 2.6, (i * Math.PI) / 2, 0.6)), tube([-8.6, 0, 0], [-9.2, 0, 0], 0.9, 0.7, SOOT, 14)]);
export const missileGeometry = () => mergeGeometries([rod(0.9, 11, 0xf3f6f7), paint(new THREE.ConeGeometry(0.95, 3, 18).rotateZ(-Math.PI / 2).translate(7.6, 0, 0), 0x55626a, PLAIN, true), tube([4.2, 0, 0], [4.6, 0, 0], 0.93, 0.93, AMBER, 18), block(-0.5, -0.1, 0, 2.4, 0.25, 8, 0xc9d1d5, { fore: 1.4 }), block(-5.6, -0.1, 0, 1.8, 0.25, 5, 0xc9d1d5, { fore: 1 }), block(-5.6, 0.5, 0, 1.8, 1.9, 0.2, 0xc9d1d5, { fore: 1 }), block(-1, -1.5, 0, 3, 0.8, 0.8, DARK, { fore: 0.4 }), tube([-6.3, 0, 0], [-6.9, 0, 0], 0.7, 0.6, SOOT, 14)]);
export const buoyGeometry = () => mergeGeometries([post(0, -2, 0, 3, 3, 3, 0xf4f7f8, 24), post(0, 1, 0, 3.02, 2.2, 1.6, 0xf0a13c, 24), post(0, 0.55, 0, 3.05, 3.05, 0.2, DARK, 24), post(0, 2.6, 0, 0.35, 0.2, 9, 0xf4f7f8), ...[0, 1, 2].map((i) => tube([Math.cos(i * 2.09) * 2, 2.5, Math.sin(i * 2.09) * 2], [0, 5.2, 0], 0.12, 0.12, WHITE, 6))]);
