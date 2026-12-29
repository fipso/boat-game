/** @import { FortClass, Station, UnitClass, UnitSpec } from './types.js' */

/** Distances are compressed ten to one: 1 km on the display is 100 world metres. */
export const DISPLAY_SCALE = 10;
/** World metres per second for one displayed knot. Ships move about 2.4 times real speed. */
export const KNOT = 1.23;
export const TICK = 1 / 20;
export const SNAPSHOT_EVERY = 2;

export const SPEED_LEVELS = [
  { name: 'Stop', f: 0 },
  { name: 'Slow', f: 0.3 },
  { name: 'Cruise', f: 0.65 },
  { name: 'Flank', f: 1 },
];

/** Sound bends at this depth, so sonar hears poorly across it. */
export const THERMAL_LAYER = 120;
export const PERISCOPE = 15;
export const MISSILE_DEPTH = 40;
export const DEPTH_STOPS = [
  { name: 'Surface', depth: 0 },
  { name: 'Periscope', depth: PERISCOPE },
  { name: 'Above layer', depth: 90 },
  { name: 'Below layer', depth: 160 },
  { name: 'Deep', depth: 280 },
];

/** @type {import('./types.js').ShellSpec} Three coastal guns firing together. They outrange every ship's gun, but the shells are long in the air, so a ship that keeps turning is hard to hit. */
const ARTILLERY = { salvo: 3, cooldown: 7, shell: 290, spread: 260, tighten: 0.86, minSpread: 62, damage: 4 };
/** A camp on land. It fights on its own, see server/forts.js. @param {Partial<UnitSpec> & { label: string, role: string, hp: number, reach: number }} o @returns {UnitSpec} */
const camp = (o) => ({
  sub: false, land: true, length: 88, beam: 66, knots: 0, accel: 0, turnRadius: 0, noise: 0, sonar: 0, radar: 0, maxDepth: 0, tubes: 0, torpedoes: 0,
  missiles: 0, volley: 0, missileRange: 0, sams: 0, turrets: [], gun: 0, buoys: 0, crew: { attack: 0, sonar: 0, dodge: 0, follow: 0, helo: 0 }, ...o,
});

/** @type {Record<UnitClass, UnitSpec>} */
export const UNITS = {
  destroyer: {
    label: 'Destroyer', role: 'Air defence', sub: false, length: 155, beam: 20, hp: 110, knots: 31, accel: 1.5, turnRadius: 210,
    noise: 1.1, sonar: 3000, radar: 7000, maxDepth: 0, tubes: 2, torpedoes: 6, missiles: 16, volley: 4, missileRange: 9000, sams: 8, turrets: [[24, 0, 9.4], [-1, -6, 13.4], [-1, 6, 13.4], [-38.5, 0, 6.4]], gun: 2600, buoys: 4,
    crew: { attack: 1, sonar: 1, dodge: 1, follow: 1, helo: 0 },
  },
  frigate: {
    label: 'Frigate', role: 'Submarine hunter', sub: false, length: 124, beam: 16, hp: 80, knots: 29, accel: 1.7, turnRadius: 170,
    noise: 0.9, sonar: 3600, radar: 6200, maxDepth: 0, tubes: 2, torpedoes: 8, missiles: 8, volley: 2, missileRange: 8000, sams: 4, turrets: [[-9, -4.6, 13], [-9, 4.6, 13], [-21, 0, 12.4]], gun: 2300, buoys: 9,
    pad: [-46.6, 0, 6], lightTorpedoes: 6, tow: true, crew: { attack: 1, sonar: 2, dodge: 1, follow: 1, helo: 1 },
  },
  attackSub: {
    label: 'Attack submarine', role: 'Ambush', sub: true, length: 112, beam: 11, hp: 60, knots: 28, accel: 1.1, turnRadius: 150,
    noise: 0.75, sonar: 4400, radar: 0, maxDepth: 320, tubes: 4, torpedoes: 18, missiles: 4, volley: 1, missileRange: 8000, sams: 0, turrets: [], gun: 0, buoys: 0,
    crew: { attack: 2, sonar: 0, dodge: 1, follow: 1, helo: 0 },
  },
  corvette: {
    label: 'Missile corvette', role: 'Fast attack', sub: false, length: 80, beam: 12, hp: 45, knots: 36, accel: 2.4, turnRadius: 120,
    noise: 1, sonar: 1900, radar: 5600, maxDepth: 0, tubes: 0, torpedoes: 0, missiles: 8, volley: 2, missileRange: 6500, sams: 2, turrets: [[0.4, 0, 9.6], [-28, 0, 4.6]], gun: 1900, buoys: 0,
    crew: { attack: 1, sonar: 0, dodge: 1, follow: 1, helo: 0 },
  },
  dieselSub: {
    label: 'Diesel submarine', role: 'Quiet hunter', sub: true, length: 70, beam: 8, hp: 40, knots: 19, accel: 0.9, turnRadius: 110,
    noise: 0.5, sonar: 3600, radar: 0, maxDepth: 260, tubes: 4, torpedoes: 10, missiles: 0, volley: 0, missileRange: 0, sams: 0, turrets: [], gun: 0, buoys: 0,
    crew: { attack: 1, sonar: 0, dodge: 1, follow: 1, helo: 0 },
  },
  freighter: {
    label: 'Freighter', role: 'Supplies', sub: false, length: 172, beam: 26, hp: 100, knots: 20, accel: 0.6, turnRadius: 300,
    noise: 1.4, sonar: 0, radar: 0, maxDepth: 0, tubes: 0, torpedoes: 0, missiles: 0, volley: 0, missileRange: 0, sams: 0, turrets: [], gun: 0, buoys: 0,
    crew: { attack: 0, sonar: 0, dodge: 0, follow: 0, helo: 0 },
  },
  flak: camp({ label: 'Anti-air guns', role: 'Close air defence', hp: 90, radar: 4200, turrets: [[21, -17, 0.3], [21, 17, 0.3], [-13, -21, 0.3], [-13, 21, 0.3]], reach: 1000 }),
  samSite: camp({ label: 'SAM site', role: 'Area air defence', hp: 90, radar: 6200, sams: 12, reach: 3800 }),
  battery: camp({ label: 'Artillery battery', role: 'Coastal guns', hp: 120, radar: 4600, gun: 3600, shell: ARTILLERY, reach: 3600 }),
  torpedoPost: camp({ label: 'Torpedo battery', role: 'Shore torpedoes', hp: 90, sonar: 3000, tubes: 4, torpedoes: 12, reach: 3200 }),
};
/** @param {UnitClass} cls @returns {cls is FortClass} */
export const isFort = (cls) => !!UNITS[cls].land;
/** A sonar in tow makes a ship clumsy. @param {UnitSpec} s @param {{ out: number } | null | undefined} tow */
export const turnRadius = (s, tow) => s.turnRadius * (tow?.out ? TOW.turn : 1);
/** Name of a class in the middle of a sentence. @param {UnitClass} cls */
export const inText = (cls) => UNITS[cls].label.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());

export const TORPEDO = {
  speed: 74, range: 11000, turn: 0.55, seeker: 780, cone: 0.72, arm: 180, damage: 62, reload: 16,
  sleepFor: 600, wakeRange: 1500, dive: 11,
};
/** What the helicopter drops. It has a short run and a small warhead, but enters the water next to the submarine. */
export const LIGHT_TORPEDO = { ...TORPEDO, range: 3000, turn: 0.8, seeker: 620, arm: 60, damage: 36, dive: 32 };
/** A volley (`volley` in the vessel's spec) leaves `ripple` seconds apart, then the launcher needs `cooldown`. */
export const MISSILE = { speed: 300, turn: 0.9, seeker: 900, cone: 0.7, damage: 38, cooldown: 1.4, ripple: 0.15 };
export const SAM = { speed: 470, range: 3400, cooldown: 1.7, kill: 0.7 };
/** Close-in turrets. Each one fires a burst every `interval` seconds and needs `swing` seconds to turn to the next missile. */
export const TURRET = { range: 420, interval: 0.25, kill: 0.15, swing: 0.4 };
export const GUN = { cooldown: 2.1, shell: 430, spread: 130, tighten: 0.78, minSpread: 15, damage: 6 };
/** `heard` is how far off a buoy picks up a ping. */
export const BUOY = { range: 2600, sonar: 2100, heard: 4200, life: 300, flight: 260 };
/**
 * An echo has to come back, so a ping is `heard` much farther than the `range` it finds things at. `layer` is what
 * is left of both across the thermal layer. Whoever hears one is off by `far` of the distance along the bearing
 * and by `wide` of it to the side, never less than `close` metres.
 */
export const PING = { range: 3400, heard: 6800, layer: 0.55, far: 0.3, wide: 0.06, close: 60, cooldown: 14 };
/**
 * The helicopter, flying from the `pad` in a vessel's spec. It lowers a sonar on a cable to `dip` metres, under the
 * thermal layer, and pings with it. `reserve` is the fuel in seconds it wants to have left over the deck, `deck` how
 * long the crew needs to refuel and rearm it, `hull` how many turret bursts it takes and `spoof` how likely a rocket
 * is to miss. `ping` reaches less far than a ship's, but can be anywhere. It hunts within `search` metres of where
 * it was sent and leaves what is farther away to the player.
 */
export const HELO = { speed: 118, accel: 24, range: 7000, fuel: 300, reserve: 22, deck: 60, load: 2, sonar: 2400, ping: 2600, dip: 165, winch: 17, haul: 34, cruise: 46, hover: 17, hull: 4, spoof: 0.45, search: 1900 };
/** Sonar towed on a long cable behind a ship. It hears well and does so from under the layer, as long as the ship is slow and the water deep enough. `turn` widens its turns. */
export const TOW = { sonar: 5600, depth: 165, shoal: 70, out: 25, knots: 14, turn: 1.6, back: 330 };
export const DECOY = { life: 16, cooldown: 26 };
export const VISUAL_RANGE = 2200;
/** Below this uncertainty a contact is drawn as the real vessel. */
export const FIX_ERROR = 45;
/** Water a surface ship needs under it. */
export const DRAFT = 12;
/** Places in a formation, seen from the vessel in front: metres ahead and metres to its right. The first is the leader. */
export const FORMATION = [[0, 0], [-190, 230], [-190, -230]];

/**
 * What a crew station can do at each level, weakest first. A vessel starts with the levels in its
 * spec, level 0 means the station is not fitted, and a mission can hand out others (`Spawn.crew`).
 *
 * attack: `salvo` missiles per ship and `fish` torpedoes per submarine, then `rest` seconds of pause.
 * Holds missiles until the contact is known to `err`, and torpedoes for ships until they are within
 * `near`, because close shots are the ones that hit. Never touches the last `reserve` of the stock.
 * sonar: throws buoys around submarines known worse than `err`, up to `count` per contact, `rest` seconds apart.
 * Pings when a torpedo is coming, and for `ping` seconds after, because the ship is found by then anyway.
 * dodge: turns away from torpedoes closer than `range`. It cuts hits per shot from 35% to 23, 14 and 9%.
 * follow: keeps a place beside another vessel.
 * helo: flies where it is sent, then finds the submarine by itself. Drops up to `fish` torpedoes per attack once it
 * knows the place to `err`, `rest` seconds apart, and pings every `ping` seconds. With nothing in sight it tries
 * `hops` more places around the first. `cone` is how far to each side its torpedoes look. Two at once would both
 * chase the same decoys, which halved the kills, so they are never dropped as a pair.
 *
 * @satisfies {Record<Station, object[]>}
 */
export const CREW = {
  attack: [
    { err: 130, salvo: 1, fish: 1, near: 2600, rest: 30, reserve: 0.5 },
    { err: 200, salvo: 2, fish: 2, near: 2100, rest: 24, reserve: 0.35 },
    { err: 280, salvo: 3, fish: 3, near: 1600, rest: 18, reserve: 0.15 },
  ],
  sonar: [
    { err: 330, count: 1, rest: 40, ping: 0, reserve: 0.34 },
    { err: 240, count: 2, rest: 20, ping: 40, reserve: 0.2 },
    { err: 160, count: 3, rest: 8, ping: 90, reserve: 0 },
  ],
  dodge: [{ range: 1600 }, { range: 1800 }, { range: 2400 }],
  follow: [{}],
  helo: [
    { err: 120, fish: 1, rest: 26, ping: 15, hops: 3, cone: 0.72 },
    { err: 170, fish: 2, rest: 14, ping: 12, hops: 4, cone: 0.86 },
    { err: 230, fish: 2, rest: 8, ping: 9, hops: 6, cone: 1 },
  ],
};

/** @param {number} metres world metres @returns {string} distance as shown to the player */
export function km(metres) {
  const k = (metres * DISPLAY_SCALE) / 1000;
  return k < 9.95 ? k.toFixed(1) : String(Math.round(k));
}
