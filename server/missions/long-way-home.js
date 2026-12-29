import { bring, keepAll, sink } from './goals.js';
/** @import { Mission } from './index.js' */

/** A crippled ship has to slip through a search. @type {Mission} */
export const longWayHome = {
  id: 'long-way-home',
  title: 'Long Way Home',
  brief: 'Kestrel took a missile and is burning. She has a third of her hull and little more than half her speed, and she will flood within 30 minutes. Three corvettes are searching between you and Halcyon Harbour, and one more hit sinks her. Hide her behind the islands while Halibut clears the way, then run for it. Her radar would find the hunters, but it also tells them where she is.',
  ends: {
    win: { title: 'Kestrel is home', text: 'The yard has a dock ready for her.' },
    lose: { title: 'Kestrel is lost', text: 'Keep her radar off and land between her and the hunters. Halibut can sink them or lead them away.' },
  },
  map: {
    seed: 58, size: 19000, groups: 0, clear: [],
    islands: [
      { x: 6100, z: -2900, r: 520 }, { x: 5300, z: -4700, r: 460 }, { x: 5700, z: -3900, r: 300 }, { x: 7100, z: -1500, r: 420 }, { x: 4300, z: -900, r: 460 }, { x: 3300, z: -3100, r: 420 }, { x: 2300, z: 900, r: 520 }, { x: 1300, z: -4900, r: 520 }, { x: 900, z: -1900, r: 480 },
      { x: 300, z: 1500, r: 360 }, { x: -900, z: -300, r: 460 }, { x: -1500, z: -3300, r: 520 }, { x: -1900, z: 2100, r: 480 }, { x: -3300, z: 500, r: 400 }, { x: -4100, z: -1700, r: 520 }, { x: -4300, z: 2900, r: 400 }, { x: 500, z: 4100, r: 560 }, { x: 3900, z: 3300, r: 460 },
      { x: -8100, z: 3100, r: 700 }, { x: -8300, z: 4500, r: 560 }, { x: -6900, z: 5500, r: 480 }, { x: 6500, z: 5300, r: 640 }, { x: -5600, z: -6300, r: 620 }, { x: -2300, z: 6500, r: 600 },
    ],
  },
  units: {
    blue: [
      { cls: 'frigate', name: 'Kestrel', x: 7500, z: -4100, h: 2.2, hull: 0.33, radar: false, stock: { missiles: 4, sams: 4, torpedoes: 4, buoys: 3 } },
      { cls: 'attackSub', name: 'Halibut', x: 7300, z: -4600, h: 2.2, depth: 40 },
    ],
    red: [
      { cls: 'corvette', name: 'Contact A', x: 1900, z: -900, h: 0, patrol: [{ x: 3500, z: -4500 }, { x: -200, z: -4300 }, { x: 2300, z: -1100 }] },
      { cls: 'corvette', name: 'Contact B', x: -2700, z: 1300, h: 0, patrol: [{ x: -900, z: 3500 }, { x: 2100, z: 2600 }, { x: -2300, z: -1300 }] },
      { cls: 'corvette', name: 'Contact C', x: -5300, z: -900, h: 1.6, patrol: [{ x: -5600, z: 900 }, { x: -3000, z: 4300 }, { x: -5700, z: -3300 }] },
    ],
  },
  forts: { blue: [{ cls: 'samSite', name: 'Halcyon Point', x: -7660, z: 3020, h: 0 }] },
  goals: {
    blue: [bring('blue', 'Kestrel', { x: -6900, z: 3900, r: 600, name: 'Halcyon Harbour' }, 'Bring Kestrel into Halcyon Harbour before she floods', 30 * 60), keepAll('blue', 2, 'Bring Halibut home too')],
    red: [sink('blue', ['frigate'], 'Sink the damaged frigate')],
  },
};
