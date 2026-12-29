import { UNITS } from '../../shared/config.js';
import { rng } from '../../shared/math.js';
import { AMBER, ARMS, BLACK, block, closeIn, DARK, dome, fin, FIN, GLASS, gun, HAZE, helicopter, Kit, lid, ORANGE, PALE, PLAIN, panel, post, pressureHull, sail, scanner, screw, SHINE, SOOT, tube, WHITE, wires } from './parts.js';
/** @import * as THREE from 'three' */
/** @import { ShipClass } from '../../shared/types.js' */
/** @import { P3 } from './parts.js' */

/**
 * Something on deck that turns on its own. `rest` is the heading it returns to, seen from the bow;
 * `reach` and `lift` say where the muzzle is.
 * @typedef {{ kind: 'gun' | 'turret' | 'radar' | 'helo', geo: THREE.BufferGeometry, at: P3, rest: number, reach: number, lift: number }} Mount
 *
 * `small` holds rails, people and fittings that only show from close by.
 * `from` says where each weapon leaves the vessel, `sits` how deep a surfaced submarine lies in the water.
 * @typedef {{ body: THREE.BufferGeometry, small: THREE.BufferGeometry | null, mounts: Mount[], from: { missile?: P3, sam?: P3, buoy?: P3 }, sub: boolean, sits: number }} Model
 */

const STEEL = 0x8e9ca0;

/** @param {Kit} k @param {number} x @param {number} s @returns {Mount} */
function gunAt(k, x, s) { k.ring(x, 0, 4.9 * s, 0.3); return { kind: 'gun', geo: gun(s), at: [x, k.deck(x).y - 0.1, 0], rest: 0, reach: 11.5 * s, lift: 2.6 * s }; }
/** Those at the side point outwards, those behind the bridge point aft. @param {Kit} k @param {ShipClass} cls @returns {Mount[]} */
function turrets(k, cls) {
  const geo = closeIn();
  return UNITS[cls].turrets.map(([x, z, y]) => { k.ring(x, z, 2.2, 0.22, AMBER, y); return { kind: 'turret', geo, at: [x, y, z], rest: z ? (Math.sign(z) * Math.PI) / 2 : x < -10 ? Math.PI : 0, reach: 3.7, lift: 2.1 }; });
}
/** @param {P3} at @param {number} w @returns {Mount} */
const radar = (at, w) => ({ kind: 'radar', geo: scanner(w), at, rest: 0, reach: 0, lift: 0 });
/** Low V in front of the gun that throws green water aside. @param {Kit} k @param {number} x @param {number} w */
function breakwater(k, x, w) { for (const s of [1, -1]) k.add(block(0, 0, 0, 0.25, 1.1, w, PALE).rotateY(-s * 0.42).translate(x - 0.2 * w, k.deck(x - w * 0.2).y - 0.05, s * w * 0.45)); }
/** Crane arms over a boat. @param {Kit} k @param {number} x @param {number} y @param {number} z */
function davits(k, x, y, z) { const s = Math.sign(z); for (const a of [-2.6, 2.6]) k.fit(tube([x + a, y, z - s * 1.7], [x + a, y + 3.1, z - s * 1.6], 0.2, 0.17, WHITE, 8), tube([x + a, y + 3.1, z - s * 1.7], [x + a, y + 3.4, z + s * 0.5], 0.17, 0.13, WHITE, 8), tube([x + a, y + 3.3, z + s * 0.1], [x + a, y + 1.5, z + s * 0.1], 0.04, 0.04, SOOT, 4)); }
/** Pole mast with yards. @param {Kit} k @param {number} x @param {number} y @param {number} h @param {[number, number][]} yards height and width */
function pole(k, x, y, h, yards) {
  k.add(post(x, y, 0, 0.42, 0.16, h, DARK, 8));
  for (const [a, w] of yards) { k.add(block(x, y + a, 0, 0.45, 0.32, w, DARK)); for (const s of [1, -1]) k.fit(post(x, y + a, s * w * 0.48, 0.1, 0.06, 2, SOOT, 6), post(x, y + a - 0.7, s * w * 0.3, 0.22, 0.22, 0.6, WHITE, 8), post(x, y + a + 0.3, s * w * 0.18, 0.16, 0.16, 0.5, WHITE, 8)); }
  k.fit(dome(x, y + h, 0, 0.24, 0xd64c3c));
}

/** Air defence: tall bridge with flat radar arrays, two funnels, launch cells fore and aft. @returns {Model} */
function destroyer() {
  const k = new Kit(), d = 6.4, s = UNITS.destroyer; k.hull(155, 20, { deck: d, rise: 4.2, stern: 0.84, entry: 0.55 });
  k.foredeck(66, 1).number('41', 57, 3.4, 3.4).bollards([58, 40, -44, -74]).deckRail(-44, 73).hatches([[56.5, 1.6], [41.5, 4.2], [41.5, -4.2]]); breakwater(k, 60, 4.4);
  const mounts = [gunAt(k, 49, 1.1), ...turrets(k, 'destroyer')]; k.cells(33.5, s.missiles, 4, 2);

  const step = k.house(24, d, 0, 5, 3, 9, HAZE, { fore: 1.2, side: 0.6 }); k.doors(step, 'star', [0.35]).doors(step, 'port', [0.35]);
  const base = k.house(9, d, 0, 25, 7, 18, HAZE, { fore: 3, aft: 1, side: 1.7 }); k.array(base, 'fore', 0.2, 0.62, 3.7).array(base, 'fore', 0.8, 0.62, 3.7).array(base, 'port', 0.2, 0.6, 3.5).array(base, 'star', 0.2, 0.6, 3.5);
  k.doors(base, 'star', [0.42, 0.72]).doors(base, 'port', [0.42, 0.72]).gear([[16, d, 9.25, 'fire'], [16, d, -9.25, 'fire'], [2, d, 9.2, 'locker'], [2, d, -9.2, 'locker']]);
  const bridge = k.house(11, d + 7, 0, 17, 5, 13.5, PALE, { fore: 2.6, aft: 1.4, side: 1.8 }); k.windows(bridge, 0.46, 0.8, 9, 0.5).doors(bridge, 'aft', [0.3, 0.7]);
  for (const z of [1, -1]) { k.add(block(14, d + 8.5, z * 6.7, 3.6, 0.35, 2.4, PALE), block(14, d + 7, z * 6.4, 1, 1.5, 0.6, HAZE)); k.rail([[12.3, d + 8.85, z * 6.2], [12.3, d + 8.85, z * 7.8], [15.7, d + 8.85, z * 7.8], [15.7, d + 8.85, z * 6]]); }
  const top = k.house(9, d + 12, 0, 8, 3, 7, HAZE, { fore: 1.6, aft: 1.2, side: 1.2 }); k.roofRail(top).roofRail(bridge); k.add(post(9.6, d + 15, 0, 0.9, 0.7, 0.9, HAZE), dome(9.6, d + 16.8, 0, 1.35));
  k.house(5, d + 15, 0, 4.4, 9, 4.4, HAZE, { fore: 1.6, aft: 1.4, side: 1.5 }); k.add(block(6.7, d + 18.4, 0, 5.2, 0.3, 4.2, PALE), block(5, d + 21.4, 0, 2.6, 0.25, 3, PALE)); k.rail([[5, d + 18.7, -2], [9.2, d + 18.7, -2], [9.2, d + 18.7, 2], [5, d + 18.7, 2]]); mounts.push(radar([8, d + 18.7, 0], 4.6)); pole(k, 5, d + 24, 9, [[-2.4, 12.5], [1.8, 8], [4.6, 4]]);
  for (const z of [1, -1]) k.add(post(1.4, d + 7, z * 3.9, 0.45, 0.4, 4.2, HAZE), dome(1.4, d + 12.1, z * 3.9, 1.15));

  k.house(-9, d, 0, 13, 6, 14, HAZE, { side: 1.2 }); k.funnel(-9, d + 6, 8, 5.6, 7.4, { fore: 1.6, aft: 0.6, side: 1.3 }, 2); for (const z of [1, -1]) { k.rafts(-9, d + 6, z * 4.9, 4).boat(-9, d, z * 8.5); davits(k, -9, d, z * 8.5); }
  k.add(post(-16.3, d, 0, 0.9, 0.8, 7.6, HAZE), dome(-16.3, d + 8.4, 0, 1.3));
  const aft = k.house(-26, d, 0, 18, 5.6, 16, HAZE, { aft: 0.8, side: 1.4 }); k.funnel(-21.2, d + 5.6, 7, 5, 7.2, { fore: 1.3, aft: 0.7, side: 1.3 }, 2).cells(-30.2, s.sams, 6, 1.3, d + 5.6).roofRail(aft); k.doors(aft, 'star', [0.2, 0.8]).doors(aft, 'port', [0.2, 0.8]).doors(aft, 'aft', [0.2, 0.8]).grille(aft, 'star', 0.4, 0.62, 0.3, 0.75).grille(aft, 'port', 0.4, 0.62, 0.3, 0.75);

  for (const z of [1, -1]) k.tubes(-40.8, d, z * 6.5, s.tubes).buoys(-75.2, d, z * 5, s.buoys / 2, 2);
  k.pad(-59, 27, 14.6).whips([[16, d + 12, 4], [16, d + 12, -4], [-15, d + 6, 5.2], [-15, d + 6, -5.2]], 7.5).hatches([[-75.3, 0], [-36.6, 4], [-36.6, -4]]).rail([[-77.2, d, -8.1], [-77.2, d, 8.1]]);
  k.gear([[-3.1, d + 7, 0], [-13.5, d, 9.2, 'locker'], [-19, d, 9, 'fire'], [-19, d, -9, 'fire'], [20.5, d + 0.3, 7.6], [20.5, d + 0.3, -7.6], [44, 7.4, 3.4], [44, 7.4, -3.4]]);
  k.crew([[63, k.deck(63).y, 0.8, ORANGE], [65, k.deck(65).y, -0.9, ORANGE], [41, k.deck(41).y, 1.5], [27.4, 6.8, 6.6], [14, d + 8.85, 7.2], [13.3, d + 8.85, -7], [-4, d, 9.2], [-46.8, d, 6.4, 0xe8c53a], [-47.6, d, -5.8, 0xe8c53a], [-34.5, d, 8.6, ORANGE], [-73.7, d, 2.4]]);
  return { ...k.done(), mounts, sub: false, sits: 0, from: { missile: [33.5, d + 2, 0], sam: [-30.2, d + 7, 0], buoy: [-75, d + 1, 0] } };
}

/** Submarine hunter: one smooth deckhouse, a pyramid mast, a hangar and its helicopter. @returns {Model} */
function frigate() {
  const k = new Kit(), d = 6, s = UNITS.frigate; k.hull(124, 16, { deck: d, rise: 3.2, stern: 0.88, entry: 0.52 });
  k.foredeck(53, 0.85).number('72', 45.5, 2.9, 3).bollards([47, 33, -35.6, -60.4]).deckRail(20, 58).deckRail(-36, -14).hatches([[46, 1.5], [33.4, 0], [21.6, 5.4]]); breakwater(k, 48.4, 3.4);
  const mounts = [gunAt(k, 40, 0.9), ...turrets(k, 'frigate')]; k.cells(27.4, s.missiles, 4, 2);

  const base = k.house(4, d, 0, 36, 7, 15.2, HAZE, { fore: 6, aft: 1, side: 2 });
  for (const f of /** @type {const} */ (['port', 'star'])) { const z = f === 'star' ? 1 : -1; k.doors(base, f, [0.16, 0.62, 0.78]).add(panel(base, f, 0.27, 0.52, 0.04, 0.62, DARK)); k.boat(0.4, d, z * 7.2); davits(k, 0.4, d + 0.4, z * 7.6); k.add(block(-9, d + 5.6, z * 4.9, 3.8, 1.4, 3.2, HAZE)); }
  const bridge = k.house(6, d + 7, 0, 22, 4.4, 10.6, PALE, { fore: 4, aft: 2, side: 1.7 }); k.windows(bridge, 0.42, 0.78, 8, 0.42).doors(bridge, 'star', [0.2]).doors(bridge, 'port', [0.2]).roofRail(bridge);
  const mast = k.house(4, d + 11.4, 0, 9, 11, 7.4, HAZE, { fore: 3.2, aft: 3, side: 2.7 }); for (const f of /** @type {const} */ (['fore', 'aft', 'port', 'star'])) k.array(mast, f, 0.5, 0.5, 2.7); k.add(post(4, d + 22.4, 0, 1.3, 1.1, 0.5, DARK, 18), dome(4, d + 24.2, 0, 1.75), post(4, d + 23.3, 0, 1.55, 1.7, 0.16, AMBER, 20));
  k.add(block(3.6, d + 18.2, 0, 1, 0.3, 11, DARK)); for (const z of [1, -1]) { k.add(dome(-1.7, d + 12.5, z * 2.7, 1.05), post(-1.7, d + 11.4, z * 2.7, 0.5, 0.45, 0.4, HAZE)); k.fit(post(3.6, d + 18.4, z * 5.2, 0.1, 0.06, 2.4, SOOT, 6), post(3.6, d + 18.4, z * 3.4, 0.2, 0.2, 0.7, WHITE, 8)); }
  mounts.push(radar([10.9, d + 11.4, 0], 3.6)); k.funnel(-10, d + 7, 7.4, 4.6, 5.4, { fore: 1.4, aft: 1, side: 1 }, 2);

  const hangar = k.house(-24.6, d, 0, 18.8, 6.4, 11.4, HAZE, { aft: 0.5, side: 1.1 }); k.add(panel(hangar, 'aft', 0.17, 0.83, 0.02, 0.84, 0x55626a, PLAIN, 0.06)); for (let i = 1; i < 7; i++) k.fit(panel(hangar, 'aft', 0.17, 0.83, 0.12 * i, 0.12 * i + 0.012, SOOT, PLAIN, 0.1));
  k.roofRail(hangar).cells(-29.2, s.sams, 4, 1.25, d + 6.4).buoys(-16.8, d + 6.4, 0, s.buoys, 3); for (const z of [1, -1]) { k.tubes(-25, d, z * 6.65, s.tubes, 0.06).rafts(-21, d + 6.4, z * 3.8, 2); }
  k.pad(-48, 22, 12.4); const [px, pz, py] = s.pad ?? [0, 0, 0]; mounts.push({ kind: 'helo', geo: helicopter(), at: [px, py + 0.05, pz], rest: 0, reach: 0, lift: 0 });
  // Towed sonar in its cradle at the stern, the reason this ship hears so well.
  k.add(block(-60.4, d, 0, 2.6, 0.5, 4.6, DARK), tube([-61.8, d + 1.1, 0], [-59.4, d + 1.1, 0], 0.55, 0.62, AMBER, 14), dome(-59.4, d + 1.1, 0, 0.62, AMBER), block(-61.6, d + 1, 0, 0.7, 0.9, 0.12, AMBER)); k.fit(tube([-60.6, d + 0.9, 1.7], [-60.6, d + 0.9, 2.2], 0.7, 0.7, PALE, 14), tube([-60.6, d + 0.9, -2.2], [-60.6, d + 0.9, -1.7], 0.7, 0.7, PALE, 14));
  k.whips([[-12.6, d + 7, 5], [-12.6, d + 7, -5], [14, d + 7, 5], [14, d + 7, -5]], 7).gear([[-14.6, d + 6.4, 3.2], [-14.6, d + 6.4, -3.2], [23.5, d + 0.5, 4.6, 'locker'], [23.5, d + 0.5, -4.6, 'locker'], [-34.8, d, 4.4, 'fire'], [-34.8, d, -4.4, 'fire'], [35, k.deck(35).y, 3], [35, k.deck(35).y, -3]]);
  k.crew([[52.4, k.deck(52.4).y, 0.9, ORANGE], [34.4, k.deck(34.4).y, 1.2], [23.6, 6.4, 2.6], [-36, d, 5.3, 0xe8c53a], [-38.2, d, -4.6, 0xe8c53a], [-42.4, d, 2.9, 0xe8c53a], [-58.4, d, 1.5, ORANGE], [-15, d, 7.2]]);
  return { ...k.done(), mounts, sub: false, sits: 0, from: { missile: [27.4, d + 2, 0], sam: [-29.2, d + 7.4, 0], buoy: [-16.8, d + 8, 0] } };
}

/** Fast attack: low, sharp and darker, with two racks of missile tubes across the deck. @returns {Model} */
function corvette() {
  const k = new Kit(), d = 4.6, s = UNITS.corvette; k.hull(80, 12, { deck: d, rise: 2.6, stern: 0.9, entry: 0.5, color: STEEL, floor: 0x57646b });
  k.foredeck(33, 0.62).bollards([29, -38]).deckRail(-39, 36.5).hatches([[18.6, 0], [-33.2, 3.6]]);
  const mounts = [gunAt(k, 24, 0.72), ...turrets(k, 'corvette')];
  const base = k.house(7, d, 0, 19, 5, 11, STEEL, { fore: 4, aft: 1, side: 1.8 }), bridge = k.house(8, d + 5, 0, 11, 3.4, 7, 0xa9b5b9, { fore: 2.6, aft: 1.4, side: 1.2 }); k.windows(bridge, 0.36, 0.78, 6, 0.5).doors(base, 'star', [0.25]).doors(base, 'port', [0.25]).doors(bridge, 'aft', [0.5]).roofRail(bridge);
  k.house(5, d + 8.4, 0, 4, 7, 3.6, STEEL, { fore: 1.3, aft: 1.2, side: 1.2 }); k.add(post(5, d + 15.4, 0, 0.7, 0.8, 0.4, DARK), dome(5, d + 16.7, 0, 1.15), block(5, d + 12.6, 0, 0.5, 0.3, 7, DARK)); for (const z of [1, -1]) { k.fit(post(5, d + 12.8, z * 3.3, 0.09, 0.05, 2, SOOT, 6)); k.add(post(5, d + 12.1, z * 2.2, 0.25, 0.25, 0.6, WHITE, 8)); }
  mounts.push(radar([9.3, d + 8.4, 0], 2.8)); for (const f of /** @type {const} */ (['port', 'star'])) k.array(base, f, 0.72, 0.6, 2.1);

  // Two racks of tubes, one firing over each side.
  k.add(block(-9.9, d, 0, 9.4, 0.5, 7.6, DARK)).stripe([[-14.9, -4.2], [-4.9, -4.2], [-4.9, 4.2], [-14.9, 4.2], [-14.9, -4.2]], 0.28, AMBER);
  for (const [x, z] of [[-7.6, 1], [-12.2, -1]]) for (let i = 0; i < s.missiles / 2; i++) {
    const a = x + (i % 2 ? 0.86 : -0.86), y = d + 1.5 + Math.floor(i / 2) * 1.72, p = (/** @type {number} */ q) => /** @type {P3} */ ([a, y + (q + 4) * 0.2, z * q]);
    k.add(tube(p(-4.1), p(4.1), 0.74, 0.74, ARMS, 16), tube(p(4.1), p(4.35), 0.82, 0.82, DARK, 16), tube(p(4.35), p(4.42), 0.64, 0.64, ORANGE, 16), tube(p(-4.35), p(-4.1), 0.82, 0.82, DARK, 16)); for (const q of [-2.2, 0, 2.2]) k.fit(tube(p(q - 0.12), p(q + 0.12), 0.82, 0.82, HAZE, 16));
    if (i < 2) k.add(block(a, d + 0.4, z * 2.9, 0.5, 1.9, 0.5, DARK), block(a, d + 0.4, -z * 2.9, 0.5, 0.8, 0.5, DARK));
  }
  const aft = k.house(-20, d, 0, 8, 3.2, 8, STEEL, { side: 1, aft: 0.4 }); k.cells(-17.8, s.sams, 4, 1.2, d + 3.2).funnel(-21.6, d + 3.2, 3.2, 1.5, 4, { fore: 0.4, aft: 0.3, side: 0.6 }, 1).doors(aft, 'aft', [0.25]); for (const z of [1, -1]) k.rafts(-20, d, z * 4.9, 3);
  k.boat(-35, d, 0).add(block(-39.2, d - 2.2, 2.6, 1.4, 1.5, 2, SOOT), block(-39.2, d - 2.2, -2.6, 1.4, 1.5, 2, SOOT)); k.whips([[-1, d + 5, 3], [-1, d + 5, -3]], 6).gear([[-25.3, d, 3.6], [-25.3, d, -3.6], [17.6, d + 0.4, 4, 'locker'], [17.6, d + 0.4, -4, 'fire']]);
  k.crew([[33.4, k.deck(33.4).y, 0.5, ORANGE], [-25.6, d, 1.6], [-31.4, d, -2.6, ORANGE]]);
  return { ...k.done(), mounts, sub: false, sits: 0, from: { missile: [-9.9, d + 4, 0], sam: [-17.8, d + 4, 0] } };
}

/** Torpedo doors in the bow, a pale ring around each. @param {Kit} k @param {number} x @param {number} n @param {number} y @param {number} z @param {number} r */
function bowTubes(k, x, n, y, z, r) { for (let i = 0; i < n; i++) { const a = i % 2 ? 1 : -1, b = i < 2 ? 1 : -1; k.add(tube([x - 3.4, y * b, z * a], [x, y * b, z * a * 0.94], r, r, HAZE, 16), tube([x, y * b, z * a * 0.94], [x + 0.06, y * b, z * a * 0.94], r * 0.72, r * 0.72, SOOT, 16)); } }
/** Periscope and other masts. @param {Kit} k @param {[number, number, number, number, number][]} at x, y, radius, height, colour */
function masts(k, at) { for (const [x, y, r, h, c] of at) k.add(post(x, y, 0, r, r, h, c, 10), block(x + 0.1, y + h, 0, r * 2.6, r * 2.2, r * 1.9, c), block(x + 0.1 + r * 1.3, y + h + r * 0.6, 0, 0.05, r, r * 1.1, GLASS)); }

/** @returns {Model} */
function attackSub() {
  const k = new Kit(), s = UNITS.attackSub;
  k.add(pressureHull(112, 5.6, BLACK), block(0, 4.9, 0, 78, 0.95, 3.6, FIN, { fore: 7, aft: 11, side: 0.6 }), sail(18, 5.2, 15, 6.6, 3.2, FIN, 1.6), block(19.6, 11.75, 0, 3, 0.1, 1.5, SOOT), block(24.05, 10.1, 0, 0.7, 0.6, 1.5, GLASS));
  k.add(fin(34, 4, 5.4, Math.PI / 2, 4.6), fin(34, 4, 5.4, -Math.PI / 2, 4.6), [0, 1, 2, 3].map((i) => fin(-46, 7, 7.4, (i * Math.PI) / 2, 1.6)), screw(-55.2, 1.9, 7), Array.from({ length: 16 }, (_, i) => block(0, 1.95, 0, 2.6, 0.3, 0.84, FIN).rotateX((i / 16) * Math.PI * 2).translate(-55, 0, 0)));
  // Launch tubes in the casing, one hatch per missile.
  for (let i = 0; i < s.missiles; i++) k.add(lid(4.5 - i * 4.2, 5.85, 1.1, ARMS)); k.stripe([[7, -1.5], [-10.6, -1.5]], 0.14, AMBER, 5.82).stripe([[7, 1.5], [-10.6, 1.5]], 0.14, AMBER, 5.82);
  bowTubes(k, 53.2, s.tubes, 1.5, 2.35, 0.72); masts(k, [[20.6, 11.6, 0.26, 4.2, DARK], [18.8, 11.6, 0.34, 3, DARK], [16.4, 11.6, 0.42, 2.2, FIN], [14.4, 11.4, 0.2, 5, DARK]]);
  for (const z of [1, -1]) k.add(block(-4, 1.3, z * 5.32, 38, 1.2, 0.4, FIN, { fore: 1, aft: 1 }), block(33, 2.2, z * 4.85, 9, 1.1, 0.4, FIN, { fore: 0.8, aft: 0.8 }));
  k.add(tube([-38, 4.3, 2.1], [8, 5.1, 2.1], 0.26, 0.26, FIN, 8)); k.fit(lid(-17, 5.85, 0.7, WHITE), lid(28, 5.85, 0.7, WHITE)); k.stripe([[30, 0], [26, 0]], 0.12, WHITE, 5.84).stripe([[-13, 0], [-26, 0]], 0.12, WHITE, 5.84);
  for (const x of [31, 25, -20, -26]) for (const z of [1, -1]) k.fit(block(x, 5.8, z * 0.95, 0.9, 0.3, 0.25, DARK)); for (let i = 0; i < 5; i++) for (const z of [1, -1]) k.fit(block(20.5, 6.4 + i * 0.9, z * 1.62, 0.5, 0.14, 0.06, WHITE));
  return { ...k.done(), mounts: [], sub: true, sits: 2.6, from: { missile: [-2, 6, 0] } };
}
/** @returns {Model} */
function dieselSub() {
  const k = new Kit(), s = UNITS.dieselSub, skinned = 0x3a3730, casing = 0x47433b; k.add(pressureHull(70, 3.9, skinned));
  const deck = k.house(2, 3.1, 0, 52, 1.15, 3, casing, { fore: 4, aft: 6, side: 0.4 }); k.add(sail(8, 3.8, 12.5, 5.3, 2.6, casing, 1), block(9.4, 9.05, 0, 2.6, 0.1, 1.2, SOOT), panel({ x: 13.4, y: 7.6, z: 0, l: 1, h: 0.6, w: 1.4, fore: 0.1, aft: 0, side: 0.1 }, 'fore', 0, 1, 0, 1, GLASS, SHINE));
  for (let i = 0; i < 17; i++) for (const f of /** @type {const} */ (['port', 'star'])) k.fit(panel(deck, f, 0.12 + i * 0.045, 0.14 + i * 0.045, 0.3, 0.62, SOOT)); // flood holes along the casing
  k.add(fin(9, 2.6, 4.4, Math.PI / 2, 1.2).translate(0, 5.8, 0), fin(9, 2.6, 4.4, -Math.PI / 2, 1.2).translate(0, 5.8, 0), [0, 1, 2, 3].map((i) => fin(-28, 5, 5.4, Math.PI / 4 + (i * Math.PI) / 2, 1)), screw(-34.8, 1.7, 7));
  bowTubes(k, 33.1, s.tubes, 1.1, 1.65, 0.6); masts(k, [[10.6, 9, 0.22, 3.6, DARK], [9, 9, 0.24, 2.6, DARK], [6.6, 9, 0.5, 1.9, 0x5a564c]]); k.add(block(6.6, 10.4, 0, 1.6, 0.8, 1.2, 0x5a564c, { fore: 0.3, aft: 0.3 }));
  k.fit(lid(18, 4.25, 0.62, WHITE), lid(-8, 4.25, 0.62, WHITE), lid(-15, 4.25, 0.62, WHITE)); for (const x of [23, 15, -5, -19]) for (const z of [1, -1]) k.fit(block(x, 4.25, z * 0.8, 0.8, 0.28, 0.22, DARK));
  k.stripe([[23, 0], [15.6, 0]], 0.1, WHITE, 4.24).stripe([[1, 0], [-20, 0]], 0.1, WHITE, 4.24);
  return { ...k.done(), mounts: [], sub: true, sits: 1.8, from: {} };
}

/** Merchant: high dark sides, a red deck full of containers, and everybody lives at the stern. No weapons, so nothing on it is white. @returns {Model} */
function freighter() {
  const k = new Kit(), d = 8.2, RUST = 0x8a4a3c, BUFF = 0xc9bfa6, BOXES = [0x9a4637, 0x3e6f7c, 0xb48540, 0x7d878c, 0x35506d, 0x5d7a56, 0xa8603c]; k.hull(172, 26, { deck: d, rise: 3.6, stern: 0.9, entry: 0.7, color: 0x34444e, floor: RUST });
  k.bollards([78, 62, -52, -80]).deckRail(-84, 84).stripe([[81, 0], [66, 0]], 0.3, BUFF).hatches([[70, 4], [70, -4]]); k.add(post(75, k.deck(75).y, 0, 0.5, 0.25, 11, BUFF, 10), block(75, k.deck(75).y + 7, 0, 0.5, 0.35, 5, BUFF)); breakwater(k, 65, 7);

  // Seven holds, boxes two to four high. The gaps are where the cranes stand.
  const rand = rng(12), holds = [[-37, 3], [-23.6, 4], [-10.2, 3], [10.4, 4], [23.8, 3], [44.4, 3], [57.6, 2]];
  for (const [x, high] of holds) {
    k.add(block(x, d, 0, 12.9, 1.5, 21, DARK)); const wide = x > 50 ? 6 : 8;
    for (let i = 0; i < wide; i++) { const n = Math.max(1, high - (rand() < 0.3 ? 1 : 0)); for (let j = 0; j < n; j++) { const z = (i - (wide - 1) / 2) * 2.56, y = d + 1.55 + j * 2.62, c = BOXES[Math.floor(rand() * BOXES.length)]; k.add(block(x, y, z, 12.2, 2.56, 2.44, c)); for (const s of [1, -1]) k.fit(block(x + s * 6.13, y + 0.2, z, 0.06, 2.1, 0.1, SOOT)); } }
  }
  for (const x of [0.1, 34.1]) {
    k.add(post(x, d, 0, 1.7, 1.5, 13.5, BUFF, 16), block(x, d + 13.5, 0, 4.4, 3, 3.6, BUFF, { fore: 0.8 }), block(x + 2.1, d + 14.6, 0, 0.2, 1.1, 2.6, GLASS), tube([x + 1.5, d + 14.4, 0], [x + 27, d + 17, 0], 0.75, 0.4, BUFF, 8)); k.ring(x, 0, 2.9, 0.25, AMBER, d + 0.02);
    k.fit(wires([[[x, d + 18.5, 0], [x + 26.6, d + 17.2, 0]], [[x + 26.8, d + 16.8, 0], [x + 26.8, d + 13.2, 0]]], 0.07, SOOT), post(x, d + 16.5, 0, 0.3, 0.2, 2.2, BUFF, 8), block(x + 26.8, d + 12.6, 0, 0.8, 0.8, 0.5, AMBER));
  }

  const low = k.house(-60, d, 0, 24, 3.4, 23, BUFF, { side: 0.2 }), home = k.house(-57.5, d + 3.4, 0, 15, 11.4, 21, PALE, { fore: 0.5, side: 0.3 }), bridge = k.house(-56.6, d + 14.8, 0, 11, 3.4, 21, PALE, { fore: 0.9, aft: 0.4, side: 0.2 });
  k.windows(bridge, 0.4, 0.82, 12, 0.7).roofRail(bridge).roofRail(low).doors(low, 'star', [0.2, 0.7]).doors(low, 'port', [0.2, 0.7]).doors(low, 'aft', [0.25, 0.75]); for (const z of [1, -1]) k.add(block(-54.4, d + 14.6, z * 11.6, 4, 0.4, 2.4, PALE), block(-52.5, d + 15, z * 11.6, 0.3, 1.2, 2.4, PALE));
  for (let row = 0; row < 4; row++) for (let i = 0; i < 8; i++) k.fit(panel(home, 'fore', 0.09 + i * 0.112, 0.13 + i * 0.112, 0.08 + row * 0.24, 0.17 + row * 0.24, GLASS, SHINE)); for (const f of /** @type {const} */ (['port', 'star'])) for (let row = 0; row < 4; row++) for (let i = 0; i < 5; i++) k.fit(panel(home, f, 0.12 + i * 0.17, 0.17 + i * 0.17, 0.08 + row * 0.24, 0.17 + row * 0.24, GLASS, SHINE));
  pole(k, -57, d + 18.2, 8, [[3, 7], [5.6, 4]]); k.funnel(-69.6, d + 3.4, 6.4, 12.5, 6.4, { fore: 0.8, aft: 0.3, side: 0.5 }, 1).add(block(-69.8, d + 11, 0, 6.3, 2.2, 6.2, RUST));
  for (const z of [1, -1]) { k.boat(-66, d + 3.4, z * 9.4); davits(k, -66, d + 3.4, z * 9.6); k.rafts(-49.6, d, z * 11, 2); }
  k.whips([[-60, d + 18.2, 6], [-60, d + 18.2, -6]], 6).gear([[-77, d, 6], [-77, d, -6], [63, k.deck(63).y, 5, 'locker'], [-45, d, 11.4, 'fire'], [-45, d, -11.4, 'fire']]).crew([[72, k.deck(72).y, 1.6, ORANGE], [-46.5, d, 8.5, ORANGE], [-79, d, 2], [-54.4, d + 15, 11.8]]);
  return { ...k.done(), mounts: [radar([-55, d + 18.2, 0], 4)], sub: false, sits: 0, from: {} };
}

/** @type {Partial<Record<ShipClass, Model>>} */
const cache = {};
const build = { destroyer, frigate, corvette, attackSub, dieselSub, freighter };
/** @param {ShipClass} cls @returns {Model} */
export const model = (cls) => (cache[cls] ??= build[cls]());
