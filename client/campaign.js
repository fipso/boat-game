import { campaign } from '../server/missions/index.js';

/**
 * Which mission is on, which ones are won, and going from one to the next. Every mission starts
 * with a fresh page, because sea, islands, sound and simulation are all built for one map.
 */

const WON = 'boat-game.won', SAIL = 'boat-game.sail';

/** Minutes the best win took, by mission. @returns {Record<string, number>} */
export function victories() { try { return JSON.parse(localStorage.getItem(WON) ?? '{}') ?? {}; } catch { return {}; } }
/** @param {string} id @param {number} seconds */
export function win(id, seconds) {
  const all = victories(), min = Math.max(1, Math.round(seconds / 60)); all[id] = Math.min(all[id] ?? min, min);
  try { localStorage.setItem(WON, JSON.stringify(all)); } catch { /* still works for this visit */ }
}

/** The mission in the address, or else the first one that is not won yet. @returns {string} */
export function chosen() {
  const id = new URLSearchParams(location.search).get('mission'), won = victories();
  return (campaign.find((m) => m.id === id) ?? campaign.find((m) => !won[m.id]) ?? campaign[0]).id;
}
/** @param {string} id */
export const after = (id) => campaign[campaign.findIndex((m) => m.id === id) + 1];

/** Opens a mission, on its title screen or right away at sea. @param {string} id @param {boolean} sail */
export function open(id, sail) {
  const q = new URLSearchParams(location.search); q.set('mission', id);
  try { if (sail) sessionStorage.setItem(SAIL, id); } catch { /* it stops at the title screen then */ }
  location.assign(`?${q}`);
}
/** Whether the page was opened to go straight to sea. True once. @param {string} id */
export function setSail(id) { try { const go = sessionStorage.getItem(SAIL) === id; sessionStorage.removeItem(SAIL); return go; } catch { return false; } }

export { campaign };
