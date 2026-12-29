import { sink, unhurt } from './goals.js';
/** @import { Mission } from './index.js' */

/** A duel in a maze of small islands. Whoever sees first shoots first. @type {Mission} */
export const looseLines = {
  id: 'loose-lines',
  title: 'Loose Lines',
  brief: 'A hostile missile corvette is hiding among the Splinters, and you have one just like it. Land blocks radar, so use the islands for cover. Whoever finds the other first gets to shoot first.',
  ends: {
    win: { title: 'The Splinters are clear', text: 'You found them first.' },
    lose: { title: 'Petrel is lost', text: 'Send several missiles at once, because a corvette can stop one or two. Your own radar also tells them where you are.' },
  },
  map: {
    seed: 311, size: 13000, groups: 0, clear: [],
    islands: [
      { x: -3900, z: 300, r: 290 }, { x: -3300, z: -1900, r: 250 }, { x: -2900, z: 2300, r: 340 }, { x: -2100, z: 500, r: 230 }, { x: -1500, z: -1300, r: 330 }, { x: -900, z: 1900, r: 240 },
      { x: -100, z: 300, r: 380 }, { x: 200, z: -2500, r: 280 }, { x: 900, z: 2900, r: 330 }, { x: 1300, z: -900, r: 240 }, { x: 1900, z: 1200, r: 300 }, { x: 2700, z: -2200, r: 350 },
      { x: 3300, z: 2500, r: 260 }, { x: 3500, z: -100, r: 310 }, { x: -600, z: -4300, r: 420 }, { x: 4900, z: 1500, r: 280 }, { x: -4800, z: 4200, r: 460 }, { x: 4700, z: -4300, r: 480 }, { x: 1600, z: 5000, r: 420 },
    ],
  },
  units: {
    blue: [{ cls: 'corvette', name: 'Petrel', x: -5300, z: 900, h: 0 }],
    red: [{ cls: 'corvette', name: 'Contact A', x: 4500, z: -1400, h: 3, patrol: [{ x: 2700, z: -900 }, { x: 4300, z: -2900 }, { x: 4500, z: 600 }, { x: 2600, z: 2100 }, { x: 700, z: 1500 }, { x: 2600, z: 300 }] }],
  },
  goals: {
    blue: [sink('red', ['corvette'], 'Sink the missile corvette'), unhurt('blue', 0.5, 'Keep more than half of your hull')],
    red: [sink('blue', ['corvette'], 'Sink the hostile corvette')],
  },
};
