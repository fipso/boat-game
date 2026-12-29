import { keepAll, sink } from './goals.js';
/** @import { Mission } from './index.js' */

/** Three fast ships against camps on land. @type {Mission} */
export const stoneTeeth = {
  id: 'stone-teeth',
  title: 'Stone Teeth',
  brief: 'The narrows to the east are guarded from the islands. There are two artillery batteries, a torpedo battery on the northern shore, and a SAM site with anti-air guns beside it. Your corvettes are fast, but torpedoes will find them close in. Every camp has a blind side, so go from island to island and pick your fights.',
  ends: {
    win: { title: 'The narrows are open', text: 'The camps are burning and the guns are silent.' },
    lose: { title: 'The raid has failed', text: 'The SAM site has twelve rockets. Fire all three ships at once and from close behind an island, and it cannot stop them all.' },
  },
  map: {
    seed: 77, size: 17000, groups: 0, clear: [],
    islands: [
      { x: -5200, z: -900, r: 420 }, { x: -4300, z: 1500, r: 330 }, { x: -2700, z: -300, r: 360 }, { x: -1500, z: 2100, r: 300 }, { x: -900, z: -2300, r: 420 },
      { x: 700, z: -2900, r: 520 }, { x: 1500, z: 300, r: 480 }, { x: 2100, z: 700, r: 330 }, { x: 900, z: 3300, r: 560 }, { x: 1900, z: 3700, r: 420 }, { x: 3900, z: -1500, r: 380 }, { x: 4600, z: 2100, r: 420 },
      { x: -5600, z: 5200, r: 620 }, { x: -2300, z: -6000, r: 680 }, { x: 5600, z: -5300, r: 720 }, { x: 5200, z: 6100, r: 560 }, { x: -6900, z: -4700, r: 480 },
    ],
  },
  units: {
    blue: [
      { cls: 'corvette', name: 'Petrel', x: -7300, z: 200, h: 0 },
      { cls: 'corvette', name: 'Swift', x: -7450, z: -150, h: 0 },
      { cls: 'corvette', name: 'Tern', x: -7450, z: 550, h: 0 },
    ],
    red: [{ cls: 'corvette', name: 'Contact A', x: 3300, z: -300, h: 3, patrol: [{ x: 3000, z: 2300 }, { x: 3100, z: -2600 }] }],
  },
  forts: {
    red: [
      { cls: 'samSite', name: 'Contact B', x: 1820, z: 540, h: 3 }, { cls: 'flak', name: 'Contact C', x: 1540, z: 20, h: 3 },
      { cls: 'torpedoPost', name: 'Contact D', x: 720, z: -2660, h: 2.6 }, { cls: 'battery', name: 'Contact E', x: 900, z: 3460, h: -2.6 }, { cls: 'battery', name: 'Contact F', x: 3840, z: -1600, h: 3 },
    ],
  },
  goals: {
    blue: [sink('red', ['samSite'], 'Destroy the SAM site'), sink('red', ['battery'], 'Silence both artillery batteries'), keepAll('blue', 3, 'Bring all three corvettes home')],
    red: [sink('blue', ['corvette'], 'Sink the raiders')],
  },
};
