import { dist, headingTo } from '../shared/math.js';
import { aimAhead, incoming } from './crew.js';
import { covered, orderHelo } from './helo.js';
import { sensePing } from './sensors.js';
import { dropBuoy, fireGun, fireMissile, fireTorpedo } from './weapons.js';
import { HELO, PING, THERMAL_LAYER } from '../shared/config.js';
/** @import { Side, Vec2 } from '../shared/types.js' */
/** @import { Unit, World } from './world.js' */

/**
 * The computer opponent plays by the player's rules: it only uses its own side's contacts.
 *
 * @typedef {object} Brain
 * @property {Vec2[]} patrol
 * @property {number} leg
 * @property {number} next     Time of the next decision.
 * @property {number} evade    Running from a torpedo until this time.
 * @property {number} strike   Earliest time for the next attack.
 * @property {number} hide     Slipping away from a helicopter until this time.
 */

/** @param {World} w @param {Side} side */
export function stepAi(w, side) {
  for (const u of w.units) if (u.side === side && u.ai && w.time >= u.ai.next) { u.ai.next = w.time + 1 + w.rand() * 0.4; think(w, u, u.ai); }
}

/** @param {World} w @param {Unit} u @param {Brain} b */
function think(w, u, b) {
  const fish = incoming(w, u, 1500);
  if (fish) {
    if (w.time > b.evade) {
      const away = headingTo(fish, u) + (w.rand() < 0.5 ? 0.6 : -0.6);
      w.sailTo(u, w.inside({ x: u.x + Math.cos(away) * 1700, z: u.z + Math.sin(away) * 1700 }));
      if (u.spec.sub) u.depthOrder = u.depth > 120 ? 70 : 190;
      b.evade = w.time + 14;
      // Whoever fired is somewhere behind the torpedo.
      const from = w.inside({ x: fish.x - Math.cos(fish.h) * 1400, z: fish.z - Math.sin(fish.h) * 1400 }); if (idle(u) && !covered(w, u.side, from)) orderHelo(w, u, from);
    }
    if (u.tow) u.tow.on = false;
    u.level = 3; return;
  }
  if (w.time < b.evade) return;
  if (u.spec.sub && slipAway(w, u, b)) return;
  if (u.helo || u.tow) searchDeep(w, u);

  if (!u.spec.sub && u.torpedoes > 0 && huntSub(w, u, b)) return;

  let foe = null, score = Infinity;
  for (const c of w.contacts[u.side].values()) {
    if (u.spec.sub ? c.err > 700 : c.domain === 'sub' || c.err > 1500) continue;
    // Forts can wait: they are only worth a missile on the way past, with no ship in sight.
    if (c.domain === 'land' && (u.spec.sub || dist(u, c) > u.spec.missileRange * 0.6)) continue;
    const s = dist(u, c) + c.err * 2 + (c.domain === 'land' ? 1e5 : 0); if (s < score) { score = s; foe = c; }
  }

  if (!foe) {
    u.radar = u.spec.radar > 0 && Math.floor(w.time / 25) % 3 !== 0;
    u.level = u.spec.sub ? 1 : 2;
    if (u.spec.sub) u.depthOrder = 165;
    if (u.path.length < 3 && b.patrol.length) { b.leg = (b.leg + 1) % b.patrol.length; w.sailTo(u, b.patrol[b.leg]); }
    return;
  }

  const d = dist(u, foe);
  if (u.spec.sub) {
    u.level = d < 2600 ? 1 : 2; u.depthOrder = d < 2600 ? 100 : 165;
    if (w.time > b.strike && d < 3600 && foe.err < 450) {
      const aim = aimAhead(u, foe);
      if (fireTorpedo(w, u, [{ x: (u.x + aim.x) / 2, z: (u.z + aim.z) / 2 }, { x: u.x + (aim.x - u.x) * 0.85, z: u.z + (aim.z - u.z) * 0.85 }], 'search', 'snake')) {
        b.strike = w.time + 48 + w.rand() * 20;
        const off = headingTo(foe, u) + (w.rand() - 0.5) * 2; w.sailTo(u, w.inside({ x: u.x + Math.cos(off) * 1500, z: u.z + Math.sin(off) * 1500 }));
        return;
      }
    }
    if (u.path.length < 3) { const a = headingTo(foe, u) + 0.5; w.sailTo(u, w.inside({ x: foe.x + Math.cos(a) * 1900, z: foe.z + Math.sin(a) * 1900 })); }
    return;
  }

  u.radar = true; u.level = 3;
  if (w.time > b.strike && d < u.spec.missileRange && foe.err < 500 && u.missiles > 0) {
    if (fireMissile(w, u, foe, foe.id)) b.strike = w.time + (u.missiles % 2 ? 3 : 34 + w.rand() * 14);
  }
  if (!u.gun && d < u.spec.gun && foe.err < 200) fireGun(w, u, foe, foe.id);
  if (u.path.length < 6) {
    const hurt = u.hp < u.spec.hp * 0.4, keep = hurt || u.missiles > 0 ? 4200 : 1500, a = headingTo(foe, u) + (w.rand() < 0.5 ? 0.5 : -0.5);
    w.sailTo(u, w.inside({ x: foe.x + Math.cos(a) * keep, z: foe.z + Math.sin(a) * keep }));
  }
}

/** Helicopter on deck, fuelled and armed. @param {Unit} u */
const idle = (u) => !!u.helo && !u.helo.out && !u.helo.lost && u.helo.wait <= 0 && u.helo.stock > 0;

/** A helicopter that pings close by has found the submarine or soon will. Where the water is deep enough its sonar hangs under the thermal layer, so the submarine crosses that and leaves. @param {World} w @param {Unit} u @param {Brain} b */
function slipAway(w, u, b) {
  if (w.time < b.hide) return true;
  const o = w.weapons.find((k) => k.kind === 'helo' && k.side !== u.side && k.flight?.heard && dist(k.flight.heard, u) < HELO.ping * 1.2)?.flight?.heard; if (!o) return false;
  const h = headingTo(o, u) + (w.rand() - 0.5) * 1.2;
  u.depthOrder = -w.terrain.height(o.x, o.z) - 12 > THERMAL_LAYER ? 90 : 190; u.level = dist(o, u) < 900 ? 3 : 2; b.hide = w.time + 22;
  w.sailTo(u, w.inside({ x: u.x + Math.cos(h) * 1800, z: u.z + Math.sin(h) * 1800 })); return true;
}

/** Sends the helicopter after a submarine and tows the sonar while no ship is near that it would have to run from. @param {World} w @param {Unit} u */
function searchDeep(w, u) {
  const near = [...w.contacts[u.side].values()];
  if (u.tow) u.tow.on = w.towDepth(u) > 160 && !near.some((c) => c.domain === 'surface' && dist(u, c) < 6500);
  const c = near.find((k) => k.domain === 'sub' && k.err < 1200 && dist(u, k) < HELO.range && !covered(w, u.side, k)); if (c && idle(u)) orderHelo(w, u, c);
}

/** Surface ships close on a submarine contact, pin it down with buoys and pings, then attack. @param {World} w @param {Unit} u @param {Brain} b */
function huntSub(w, u, b) {
  let sub = null, best = 4200;
  for (const c of w.contacts[u.side].values()) if (c.domain !== 'surface' && c.domain !== 'land' && c.err < 1100) { const d = dist(u, c); if (d < best) { best = d; sub = c; } }
  if (!sub) return false;
  if (sub.err > 140) {
    if (u.buoys > 0 && u.cd.buoy <= -20) dropBuoy(w, u, { x: sub.x + (w.rand() - 0.5) * sub.err, z: sub.z + (w.rand() - 0.5) * sub.err });
    if (best < PING.range * 0.9 && u.cd.ping <= 0) { u.cd.ping = PING.cooldown; sensePing(w, u); }
  }
  if (w.time > b.strike && sub.err < 220 && best < 3000) {
    const aim = aimAhead(u, sub);
    if (fireTorpedo(w, u, [{ x: u.x + (aim.x - u.x) * 0.8, z: u.z + (aim.z - u.z) * 0.8 }], 'search', 'circle')) b.strike = w.time + 30;
  }
  u.level = best < 2200 ? 1 : 2;
  if (u.path.length < 8) { const a = headingTo(sub, u) + 0.7; w.sailTo(u, w.inside({ x: sub.x + Math.cos(a) * 1500, z: sub.z + Math.sin(a) * 1500 })); }
  return true;
}
