import { UNITS } from '../../shared/config.js';
/** @import { ShipClass } from '../../shared/types.js' */

/** The modules a vessel can have on the console, left to right. */
const ORDER = /** @type {const} */ (['torpedo', 'missile', 'stock', 'gun', 'buoy', 'guard', 'helo', 'sense']);
/** @typedef {typeof ORDER[number]} Module */

/**
 * What a vessel has on the console and the pixels each module needs. `tight` draws gun and buoys smaller, to make
 * room for a helicopter.
 * @param {ShipClass} cls @param {boolean} tight @returns {[Module, number][]}
 */
export function modules(cls, tight) {
  const s = UNITS[cls];
  /** @type {Record<Module, number>} */
  const need = {
    torpedo: s.tubes && 178, missile: s.missiles && (s.missiles > 8 ? 122 : 102), stock: s.sub ? 24 + Math.ceil(s.torpedoes / 6) * 60 : 0, gun: s.gun && (tight ? 92 : 108), buoy: s.buoys && (tight ? 76 : 98),
    guard: s.sams && (s.turrets.length > 3 ? 178 : 160), helo: s.pad ? 156 : 0, sense: s.tow ? 118 : 112,
  };
  return ORDER.filter((id) => need[id]).map((id) => [id, need[id]]);
}

/**
 * Fits the console to a fleet: as wide as its widest vessel needs, so the plate never changes size when another
 * one is picked. Every module gets one width (`slots`) and one place from the left (`at`) that all vessels share,
 * the sensors always sit at the right end, and whatever a vessel does not have leaves a gap.
 * @param {ShipClass[]} fleet
 */
export function layout(fleet) {
  const tight = fleet.some((c) => UNITS[c].pad), rows = fleet.map((c) => modules(c, tight)), slots = /** @type {Record<Module, number>} */ ({}), at = /** @type {Record<Module, number>} */ ({});
  for (const [id, w] of rows.flat()) slots[id] = Math.max(slots[id] ?? 0, w);
  // In the order they are fitted, each one starts where the widest row before it ends.
  for (const id of ORDER) for (const row of rows) { const i = row.findIndex(([m]) => m === id), last = row[i - 1]?.[0]; if (i >= 0) at[id] = Math.max(at[id] ?? 0, last ? at[last] + slots[last] : 0); }
  return { tight, slots, at, width: at.sense + slots.sense };
}
