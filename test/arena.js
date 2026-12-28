import { World } from '../server/world.js';
/** @import { Mission, Spawn } from '../server/missions/index.js' */

/** Open sea with nothing in it. @param {Spawn[]} blue @param {Spawn[]} red @param {number} [seed] @returns {World} */
export function arena(blue, red, seed = 3) {
  /** @type {Mission} */
  const m = { id: 't', title: 't', brief: '', map: { seed: 5, size: 14000, groups: 0, clear: [] }, units: { blue, red }, goals: { blue: [], red: [] } };
  const w = new World(m, seed); w.auto.red = false;
  return w;
}
/** @param {World} w @param {number} seconds @param {() => boolean} [until] */
export function run(w, seconds, until) { for (let i = 0; i < seconds * 20; i++) { w.step(); if (until?.()) return true; } return false; }
