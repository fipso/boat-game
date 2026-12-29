import { extra, intercept, keepAll, sink } from './goals.js';
/** @import { Mission, Spawn } from './index.js' */
/** @import { Vec2, Zone } from '../../shared/types.js' */

/** @type {Vec2[]} */
const LANE = [{ x: -5200, z: -4300 }, { x: -2300, z: -1500 }, { x: 600, z: -300 }, { x: 3300, z: 2300 }, { x: 6300, z: 4300 }];
/** @type {Zone} */
const PORT = { ...LANE[LANE.length - 1], r: 900, name: 'Port Varga', foe: true, lane: LANE };
/** Two columns, two deep. @param {string} name @param {number} back @param {number} side @returns {Spawn} */
const freighter = (name, back, side) => {
  const h = Math.atan2(LANE[1].z - LANE[0].z, LANE[1].x - LANE[0].x), at = (/** @type {Vec2} */ p, back = 0) => ({ x: p.x - Math.cos(h) * back - Math.sin(h) * side, z: p.z - Math.sin(h) * back + Math.cos(h) * side });
  return { cls: 'freighter', name, ...at(LANE[0], back), h, route: LANE.slice(1).map((p) => at(p)) };
};

/** Two submarines against a convoy. @type {Mission} */
export const shortSupply = {
  id: 'short-supply',
  title: 'Short Supply',
  brief: 'Four freighters are running supplies into Port Varga, with a frigate and a corvette ahead of them. Halibut and Grayling are waiting on their route. The escorts will run down the track of the first torpedo they hear, and the frigate has a helicopter to search there. Make sure the track does not lead to the boat that still has to shoot.',
  ends: {
    win: { title: 'The convoy is broken', text: 'Port Varga will run dry within a week.' },
    lose: { title: 'The supplies got through', text: 'Two torpedoes sink a freighter. Lie ahead of the convoy, let it come to you and fire from the side.' },
  },
  map: {
    seed: 1203, size: 18000, groups: 0, clear: [],
    islands: [
      { x: -3500, z: -300, r: 460 }, { x: -2700, z: 500, r: 330 }, { x: -700, z: -2700, r: 560 }, { x: 300, z: -2200, r: 380 }, { x: 600, z: 2200, r: 520 }, { x: 1300, z: 2900, r: 360 }, { x: 3600, z: -100, r: 480 },
      { x: 7300, z: 3300, r: 700 }, { x: 7600, z: 4700, r: 620 }, { x: 6500, z: 5600, r: 420 }, { x: -6700, z: 2700, r: 640 }, { x: -5600, z: 3500, r: 420 }, { x: 5600, z: -5200, r: 760 }, { x: -1900, z: 6300, r: 640 }, { x: -7300, z: -6700, r: 520 }, { x: 1200, z: -6700, r: 480 },
    ],
  },
  units: {
    blue: [
      { cls: 'attackSub', name: 'Halibut', x: -800, z: 1300, h: -1.6, depth: 90 },
      { cls: 'dieselSub', name: 'Grayling', x: 2700, z: 900, h: -2.2, depth: 90 },
    ],
    red: [
      freighter('Contact C', 0, -210), freighter('Contact D', 0, 210), freighter('Contact E', 520, -210), freighter('Contact F', 520, 210),
      // With a full load of torpedoes the frigate and its helicopter sink both submarines nearly every time.
      { cls: 'frigate', name: 'Contact A', x: -4300, z: -3900, h: 0.77, stock: { torpedoes: 3, lightTorpedoes: 1 }, escort: { ahead: 1300, side: 700 } },
      { cls: 'corvette', name: 'Contact B', x: -4900, z: -3300, h: 0.77, escort: { ahead: 700, side: -1100 } },
    ],
  },
  goals: {
    blue: [intercept('red', 1, 'Let no more than one freighter reach port', PORT), extra(intercept('red', 0, 'Let none of them through')), keepAll('blue', 2, 'Bring both submarines home')],
    red: [sink('blue', ['attackSub', 'dieselSub'], 'Sink the submarines')],
  },
};
