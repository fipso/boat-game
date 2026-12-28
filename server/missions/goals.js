/** @import { Side, UnitClass } from '../../shared/types.js' */
/** @import { Goal } from './index.js' */

/** @param {Side} side @param {UnitClass[]} classes @param {string} text @returns {Goal} */
export const sink = (side, classes, text) => ({ text, check: (w) => (w.units.some((u) => u.side === side && classes.includes(u.cls)) ? 'open' : 'done') });

/** @param {Side} side @param {number} count @param {string} text @returns {Goal} */
export const keepAll = (side, count, text) => ({ text, optional: true, check: (w) => (w.of(side).length < count ? 'failed' : 'open') });
