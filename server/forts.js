import { TICK } from '../shared/config.js';
import { bearing, dist, headingTo } from '../shared/math.js';
import { aimAhead } from './crew.js';
import { fireGun, fireTorpedo } from './weapons.js';
import { enemyOf } from './world.js';
/** @import { Vec2 } from '../shared/types.js' */
/** @import { Contact } from './sensors.js' */
/** @import { Unit, World } from './world.js' */

/**
 * Camps on the islands. They pick their targets themselves, for either side and by the same rules:
 * only what the side has found. Air defence works like on a ship, in `defend` in weapons.js.
 */

const BEAT = 0.5;
/** How well a contact has to be known before a fort shoots at it. Torpedoes find the last stretch on their own. */
const SURE = { shell: 240, torpedo: 450 };
/** Seconds between torpedoes, and how many may chase the same target. */
const FISH = { rest: 14, most: 2 };

/** @param {World} w */
export function stepForts(w) {
  if (Math.floor(w.time / BEAT) === Math.floor((w.time - TICK) / BEAT)) return;
  for (const f of w.units) if (f.spec.land) { if (f.spec.gun) shell(w, f); if (f.spec.tubes) launch(w, f); }
}

/** Contacts a fort can reach, closest first. @param {World} w @param {Unit} f @param {number} sure @returns {Contact[]} */
const targets = (w, f, sure) => [...w.contacts[f.side].values()].filter((c) => c.live && c.err < sure && dist(f, c) < (f.spec.reach ?? 0)).sort((a, b) => dist(f, a) - dist(f, b));

/** Guns fire over the hills, so all they need is a contact. They stay on one ship until it gets away. @param {World} w @param {Unit} f */
function shell(w, f) {
  if (f.gun) return;
  const c = targets(w, f, SURE.shell).find((o) => o.domain === 'surface'); if (!c || !fireGun(w, f, c, c.id)) return;
  w.log(enemyOf(f.side), `${c.unit.name}: under artillery fire, bearing ${String(bearing(headingTo(c.unit, f))).padStart(3, '0')}`, 'warn', c.unit);
}

/** @param {World} w @param {Unit} f */
function launch(w, f) {
  if (f.cd.attack > 0 || !f.tubes.some((t) => t >= 1)) return;
  for (const c of targets(w, f, SURE.torpedo)) {
    if (c.domain === 'land' || w.weapons.filter((o) => o.kind === 'torpedo' && o.side === f.side && o.contact === c.id).length >= FISH.most) continue;
    const aim = aimAhead(f, c), at = (/** @type {number} */ k) => ({ x: f.x + (aim.x - f.x) * k, z: f.z + (aim.z - f.z) * k });
    if (!swims(w, f, aim) || !fireTorpedo(w, f, [at(0.6), at(0.9)], 'search', 'snake', c.id)) continue;
    f.cd.attack = FISH.rest; w.log(f.side, `${f.name}: torpedo away`, 'info', c); return;
  }
}

/** Once a torpedo has left the shore there must be water all the way. @param {World} w @param {Vec2} a @param {Vec2} b */
function swims(w, a, b) {
  const n = Math.ceil(dist(a, b) / 40); let wet = false;
  for (let i = 1; i <= n; i++) {
    const deep = w.terrain.height(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n) < -12;
    if (wet && !deep) return false; wet ||= deep;
  }
  return wet;
}
