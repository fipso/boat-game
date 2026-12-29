import { keepAll, sink } from './goals.js';
/** @import { Mission } from './index.js' */

/** @type {Mission} */
export const clearWater = {
  id: 'clear-water',
  title: 'Clear Water',
  brief: 'Two missile corvettes and a diesel submarine have closed the strait east of the Halcyon Islands. Find them and sink them. Your SAM site at Halcyon Point covers you on the way out. A shore battery south of the strait covers them.',
  ends: {
    win: { title: 'The strait is open', text: 'Every hostile vessel is down.' },
    lose: { title: 'Your group is lost', text: 'The strait stays closed. Slower speeds are quieter, and buoys find submarines before they find you.' },
  },
  map: {
    seed: 4107, size: 24000, groups: 11,
    clear: [{ x: -7400, z: 3600, r: 700 }, { x: 4600, z: -2600, r: 900 }, { x: -1200, z: 900, r: 1100 }],
    islands: [{ x: -6650, z: 2950, r: 400 }, { x: -7350, z: 2560, r: 210 }, { x: -6050, z: 3650, r: 240 }, { x: -8500, z: 3300, r: 330 }, { x: -5300, z: 2500, r: 300 }],
  },
  units: {
    blue: [
      { cls: 'destroyer', name: 'Meridian', x: -7480, z: 3560, h: 0.1 },
      { cls: 'frigate', name: 'Kestrel', x: -7700, z: 3820, h: 0.1 },
      { cls: 'attackSub', name: 'Halibut', x: -7180, z: 3830, h: 0.1, depth: 40 },
    ],
    red: [
      { cls: 'corvette', name: 'Contact A', x: 4400, z: -2400, h: 3, patrol: [{ x: 1200, z: -3400 }, { x: 5200, z: 400 }, { x: 6400, z: -3600 }] },
      { cls: 'corvette', name: 'Contact B', x: 5000, z: -2700, h: 3, patrol: [{ x: 5600, z: 1200 }, { x: 600, z: -2600 }, { x: 6200, z: -4200 }] },
      { cls: 'dieselSub', name: 'Contact C', x: -1200, z: 1000, h: 3, depth: 165, patrol: [{ x: -2700, z: 1900 }, { x: -600, z: 200 }, { x: -1900, z: -800 }] },
    ],
  },
  forts: {
    blue: [{ cls: 'samSite', name: 'Halcyon Point', x: -3600, z: 2444, h: -0.5 }],
    red: [{ cls: 'battery', name: 'Contact D', x: 3709, z: 629, h: -2.6 }],
  },
  goals: {
    blue: [
      sink('red', ['corvette'], 'Sink both missile corvettes'),
      sink('red', ['dieselSub'], 'Sink the diesel submarine'),
      keepAll('blue', 3, 'Bring all three vessels home'),
    ],
    red: [sink('blue', ['destroyer', 'frigate', 'attackSub'], 'Sink the entire hostile group')],
  },
};
