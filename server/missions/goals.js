/** @import { Side, UnitClass, Zone } from '../../shared/types.js' */
/** @import { Goal } from './index.js' */

/** @param {Side} side @param {UnitClass[]} classes @param {string} text @returns {Goal} */
export const sink = (side, classes, text) => ({ text, check: (w) => (w.units.some((u) => u.side === side && classes.includes(u.cls)) ? 'open' : 'done') });

/** Vessels only; forts and merchants in port don't count. @param {Side} side @param {number} count @param {string} text @returns {Goal} */
export const keepAll = (side, count, text) => ({ text, optional: true, keep: true, check: (w) => (w.of(side).length < count ? 'failed' : 'open') });

/** Every vessel of a side keeps at least this share of its hull. @param {Side} side @param {number} share @param {string} text @returns {Goal} */
export const unhurt = (side, share, text) => ({ text, optional: true, keep: true, check: (w) => (w.sunk.some((u) => u.side === side && !u.spec.land) || w.of(side).some((u) => u.hp < u.spec.hp * share) ? 'failed' : 'open') });

/** One vessel has to get somewhere, before `limit` seconds are over if there is a limit. @param {Side} side @param {string} name @param {Zone} zone @param {string} text @param {number} [limit] @returns {Goal} */
export const bring = (side, name, zone, text, limit) => ({
  text, zone, limit,
  check: (w) => { const u = w.of(side).find((o) => o.name === name); return !u || (limit && w.time > limit) ? 'failed' : Math.hypot(u.x - zone.x, u.z - zone.z) < zone.r ? 'done' : 'open'; },
});

/** Merchants must not get through, except for `allow` of them. Settled once none is at sea any more. @param {Side} side @param {number} allow @param {string} text @param {Zone} [zone] @returns {Goal} */
export const intercept = (side, allow, text, zone) => ({
  text, zone,
  check: (w) => (w.arrived.filter((u) => u.side === side).length > allow ? 'failed' : w.of(side).some((u) => u.ai?.route) ? 'open' : 'done'),
});

/** A goal the mission can be won without. @param {Goal} g @returns {Goal} */
export const extra = (g) => ({ ...g, optional: true });
