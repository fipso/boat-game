import { World } from '../server/world.js';
import { createTerrain } from '../shared/terrain.js';
/** @import { Vec2 } from '../shared/types.js' */
/** @import { Mission, Spawn } from '../server/missions/index.js' */

const SEA = { seed: 5, size: 14000, groups: 0, clear: [] };
/** Highest point of an island in the arena. @param {{ x: number, z: number, r: number }} i @returns {Vec2} */
export function summit(i) {
  const t = createTerrain({ ...SEA, islands: [i] }); let best = { x: i.x, z: i.z };
  for (let x = i.x - i.r; x < i.x + i.r; x += 20) for (let z = i.z - i.r; z < i.z + i.r; z += 20) if (t.height(x, z) > t.height(best.x, best.z)) best = { x, z };
  return best;
}
/** Where its eastern slope comes down to the water. @param {{ x: number, z: number, r: number }} i @returns {Vec2} */
export function shore(i) { const t = createTerrain({ ...SEA, islands: [i] }), p = summit(i); while (t.height(p.x, p.z) > 14) p.x += 10; return p; }
/** Open sea, with islands and forts only where asked for. @param {Spawn[]} blue @param {Spawn[]} red @param {number} [seed] @param {{ islands?: { x: number, z: number, r: number }[], forts?: Mission['forts'] }} [land] @returns {World} */
export function arena(blue, red, seed = 3, { islands, forts } = {}) {
  /** @type {Mission} */
  const m = { id: 't', title: 't', brief: '', ends: { win: { title: '', text: '' }, lose: { title: '', text: '' } }, map: { ...SEA, islands }, units: { blue, red }, forts, goals: { blue: [], red: [] } };
  const w = new World(m, seed); w.auto.red = false;
  return w;
}
/** @param {World} w @param {number} seconds @param {() => boolean} [until] */
export function run(w, seconds, until) { for (let i = 0; i < seconds * 20; i++) { w.step(); if (until?.()) return true; } return false; }
