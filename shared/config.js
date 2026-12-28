/** @import { UnitClass, UnitSpec } from './types.js' */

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

/** @type {Record<UnitClass, UnitSpec>} */
export const UNITS = {
  destroyer: {
    label: 'Destroyer', role: 'Air defence', sub: false, length: 155, beam: 20, hp: 110, knots: 31, accel: 1.5, turnRadius: 210,
    noise: 1.1, sonar: 3000, radar: 7000, maxDepth: 0, tubes: 2, torpedoes: 6, missiles: 16, missileRange: 9000, sams: 24, ciws: 420, gun: 2600, buoys: 4,
  },
  frigate: {
    label: 'Frigate', role: 'Submarine hunter', sub: false, length: 124, beam: 16, hp: 80, knots: 29, accel: 1.7, turnRadius: 170,
    noise: 0.9, sonar: 3600, radar: 6200, maxDepth: 0, tubes: 2, torpedoes: 8, missiles: 8, missileRange: 8000, sams: 16, ciws: 420, gun: 2300, buoys: 9,
  },
  attackSub: {
    label: 'Attack submarine', role: 'Ambush', sub: true, length: 112, beam: 11, hp: 60, knots: 28, accel: 1.1, turnRadius: 150,
    noise: 0.75, sonar: 4400, radar: 0, maxDepth: 320, tubes: 4, torpedoes: 18, missiles: 4, missileRange: 8000, sams: 0, ciws: 0, gun: 0, buoys: 0,
  },
  corvette: {
    label: 'Missile corvette', role: 'Fast attack', sub: false, length: 80, beam: 12, hp: 45, knots: 36, accel: 2.4, turnRadius: 120,
    noise: 1, sonar: 1900, radar: 5600, maxDepth: 0, tubes: 0, torpedoes: 0, missiles: 8, missileRange: 6500, sams: 4, ciws: 380, gun: 1900, buoys: 0,
  },
  dieselSub: {
    label: 'Diesel submarine', role: 'Quiet hunter', sub: true, length: 70, beam: 8, hp: 40, knots: 19, accel: 0.9, turnRadius: 110,
    noise: 0.5, sonar: 3600, radar: 0, maxDepth: 260, tubes: 4, torpedoes: 10, missiles: 0, missileRange: 0, sams: 0, ciws: 0, gun: 0, buoys: 0,
  },
};

export const TORPEDO = {
  speed: 74, range: 11000, turn: 0.55, seeker: 780, cone: 0.72, arm: 180, damage: 62, reload: 16,
  sleepFor: 600, wakeRange: 1500, dive: 11,
};
export const MISSILE = { speed: 300, turn: 0.9, seeker: 900, cone: 0.7, damage: 38, cooldown: 1.4 };
export const SAM = { speed: 470, range: 3400, cooldown: 1.7, kill: 0.7 };
export const CIWS = { interval: 0.25, kill: 0.15 };
export const GUN = { cooldown: 2.1, shell: 430, spread: 130, tighten: 0.78, minSpread: 15, damage: 6 };
export const BUOY = { range: 2600, sonar: 2100, life: 300, flight: 260 };
export const PING = { range: 3400, cooldown: 14 };
export const DECOY = { life: 16, cooldown: 26 };
export const VISUAL_RANGE = 2200;
/** Below this uncertainty a contact is drawn as the real vessel. */
export const FIX_ERROR = 45;
/** Water a surface ship needs under it. */
export const DRAFT = 12;

/** @param {number} metres world metres @returns {string} distance as shown to the player */
export function km(metres) {
  const k = (metres * DISPLAY_SCALE) / 1000;
  return k < 9.95 ? k.toFixed(1) : String(Math.round(k));
}
