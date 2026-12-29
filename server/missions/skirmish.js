import { keepAll, sink } from './goals.js';
/** @import { Goal, Mission, Spawn } from './index.js' */
/** @import { Side } from '../../shared/types.js' */

/** @param {number} s mirror sign @param {string[]} names @returns {Spawn[]} */
const group = (s, names) => [
  { cls: 'destroyer', name: names[0], x: -5600 * s, z: 300 * s, h: s > 0 ? 0 : Math.PI, patrol: [{ x: 1000 * s, z: -1800 }, { x: 1000 * s, z: 1800 }] },
  { cls: 'frigate', name: names[1], x: -5850 * s, z: -250 * s, h: s > 0 ? 0 : Math.PI, patrol: [{ x: 400 * s, z: 2200 }, { x: 1400 * s, z: -900 }] },
  { cls: 'attackSub', name: names[2], x: -5200 * s, z: 0, h: s > 0 ? 0 : Math.PI, depth: 90, patrol: [{ x: 0, z: 900 }, { x: -800 * s, z: -900 }] },
];
/** @param {Side} own @param {Side} foe @returns {Goal[]} */
const duel = (own, foe) => [sink(foe, ['destroyer', 'frigate', 'attackSub'], 'Sink the hostile group'), keepAll(own, 3, 'Lose no vessel')];

/** Even match for two players. @type {Mission} */
export const skirmish = {
  id: 'skirmish',
  title: 'Skirmish',
  brief: 'Two equal groups, one island chain between them.',
  ends: { win: { title: 'The sea is yours', text: 'Every hostile vessel is down.' }, lose: { title: 'Your group is lost', text: 'The hostile group holds the islands.' } },
  map: { seed: 91, size: 16000, groups: 7, clear: [{ x: -5600, z: 0, r: 900 }, { x: 5600, z: 0, r: 900 }] },
  units: { blue: group(1, ['Meridian', 'Kestrel', 'Halibut']), red: group(-1, ['Solstice', 'Osprey', 'Marlin']) },
  goals: { blue: duel('blue', 'red'), red: duel('red', 'blue') },
};
