import { BUOY, CREW, FORMATION, inText, PING, TICK, TORPEDO } from '../shared/config.js';
import { angleDiff, bearing, clamp, dist, headingTo, TAU } from '../shared/math.js';
import { sensePing } from './sensors.js';
import { dropBuoy, fireGun, fireMissile, fireTorpedo } from './weapons.js';
/** @import { Side, Station, Vec2 } from '../shared/types.js' */
/** @import { Contact } from './sensors.js' */
/** @import { Weapon } from './weapons.js' */
/** @import { Unit, World } from './world.js' */

/**
 * The player's crews. Each station does one job on its own once it is told to, with nothing the
 * player does not have: it reads the side's contacts and fires through the same functions. The
 * numbers behind a station's level are in CREW in config.js.
 *
 * @typedef {object} Dodge  What the vessel was doing before, to go back to.
 * @property {Vec2[]} path
 * @property {number} level
 * @property {number} depth
 * @property {number} until   Clear when nothing has come near by then.
 * @property {number} turn    Time of the next look at the escape course.
 * @property {boolean} locked  The torpedo has found the vessel.
 */

const BEAT = 0.5;
/** Submarines rarely show themselves twice, so the crew takes long shots at them. */
const SUB_REACH = 3000;
/** Seconds between torpedoes at the same submarine: long enough for sonar to improve the fix, which doubles the kills. */
const SPREAD = 9;

/** @param {World} w @param {Side} side */
export function stepCrew(w, side) {
  if (Math.floor(w.time / BEAT) === Math.floor((w.time - TICK) / BEAT)) return;
  for (const u of w.of(side)) {
    if (u.duty.dodge) dodge(w, u);
    if (u.leader !== null && !u.dodge) follow(w, u);
    if (u.duty.attack) attack(w, u);
    if (u.duty.sonar) listen(w, u);
  }
}

// ---------------------------------------------------------------- orders

/** Puts a station to work or relieves it. @param {World} w @param {Unit} u @param {Station} station @param {boolean} on @param {number} [leader] */
export function assign(w, u, station, on, leader) {
  if (!Object.hasOwn(CREW, station) || !u.crew[station]) return;
  if (station === 'follow') return on ? join(w, u, leader) : void (u.leader = null);
  u.duty[station] = on;
  if (station === 'attack' && !on) u.gun = null;
  if (station === 'dodge' && !on) resume(w, u);
}

/** The player steers. A crew that was dodging lets go for a while. @param {Unit} u */
export function takeHelm(u) {
  u.leader = null;
  if (u.dodge) { u.level = u.dodge.level; u.dodge = null; u.cd.dodge = 12; }
}

/** Formations stay one deep: everyone follows the same vessel. @param {World} w @param {Unit} u @param {number} [id] without one, the first vessel that sails on its own */
function join(w, u, id) {
  const mates = w.of(u.side).filter((o) => o !== u);
  let lead = id === undefined ? mates.find((o) => o.leader === null) ?? mates[0] : mates.find((o) => o.id === id);
  if (!lead) return;
  if (lead.leader !== null && lead.leader !== u.id) lead = w.unit(lead.leader) ?? lead;
  for (const o of [u, ...mates]) if (o === u || o.leader === u.id) { o.leader = lead.id; o.slot = null; }
  lead.leader = null;
}

// ---------------------------------------------------------------- dodge

/** Closest torpedo running at a vessel. @param {World} w @param {Unit} u @param {number} range */
export function incoming(w, u, range) {
  /** @type {Weapon | null} */
  let near = null; let nd = range;
  for (const o of w.weapons) {
    if (o.kind !== 'torpedo' || o.side === u.side || o.state === 'sleep' || Math.abs(angleDiff(o.h, headingTo(o, u))) > 0.9) continue;
    const d = dist(o, u); if (d < nd && !w.terrain.muffled(o, u)) { nd = d; near = o; }
  }
  return near;
}

/** @param {World} w @param {Unit} u */
function dodge(w, u) {
  const fish = u.cd.dodge > 0 ? null : incoming(w, u, CREW.dodge[u.crew.dodge - 1].range);
  if (!fish) { if (u.dodge && w.time > u.dodge.until) { resume(w, u); w.log(u.side, `${u.name}: clear of the torpedo`, 'info', u); } return; }
  const locked = fish.state === 'home';
  if (!u.dodge) {
    u.dodge = { path: u.path, level: u.level, depth: u.depthOrder, until: 0, turn: 0, locked: !locked };
    w.log(u.side, `${u.name}: dodging a torpedo`, 'info', u);
  }
  const d = u.dodge; d.until = w.time + 5;
  // Sprint out of its way while it is still searching. Once it has locked on, go quiet, because it
  // chases the loudest thing it hears and at full speed that is the ship and not the decoys.
  if (locked !== d.locked) { d.locked = locked; d.turn = 0; u.level = locked ? 1 : 3; }
  if (w.time < d.turn) return;
  d.turn = w.time + 4;
  const away = headingTo(fish, u), a = locked ? away : away + (angleDiff(fish.h, away) < 0 ? -0.9 : 0.9);
  w.sailTo(u, w.inside({ x: u.x + Math.cos(a) * 1700, z: u.z + Math.sin(a) * 1700 }));
}

/** Back to what the vessel was doing. @param {World} w @param {Unit} u */
function resume(w, u) {
  const d = u.dodge; if (!d) return;
  u.dodge = null; u.slot = null; u.level = d.level; u.depthOrder = d.depth;
  if (u.leader !== null) return;
  if (!d.path.length) { u.path = []; u.pathV++; return; }
  // Rejoin the old course further along, so its remaining waypoints still count. The further off, the longer the run back.
  let i = 0; d.path.forEach((p, k) => { if (dist(p, u) < dist(d.path[i], u)) i = k; });
  i = Math.min(i + 15 + Math.round(dist(d.path[i], u) / 20), d.path.length - 1);
  w.sailTo(u, d.path[i], i ? headingTo(d.path[i - 1], d.path[i]) : null);
  u.path = u.path.concat(d.path.slice(i + 1)); u.level = d.level;
}

// ---------------------------------------------------------------- follow

/** Sails for the same goal as the leader, off to its side. @param {World} w @param {Unit} u */
function follow(w, u) {
  const mates = w.of(u.side).filter((o) => o.leader === u.leader), lead = w.unit(/** @type {number} */ (u.leader));
  if (!lead) { for (const o of mates) { o.leader = o === u ? null : u.id; o.slot = null; } if (mates.length > 1) w.log(u.side, `${u.name}: taking the lead`, 'info', u); return; }
  if (lead.dodge) return;
  u.level = lead.level;
  // Close enough to a leader at rest: take the exact place once it sails.
  if (!lead.path.length && !u.path.length && dist(u, lead) < 700) return;
  const n = lead.path.length, [f, r] = FORMATION[1 + mates.indexOf(u) % (FORMATION.length - 1)];
  /** @param {Vec2} p @param {number} h */
  const beside = (p, h) => w.inside({ x: p.x + Math.cos(h) * f - Math.sin(h) * r, z: p.z + Math.sin(h) * f + Math.cos(h) * r });
  const h = n > 1 ? headingTo(lead.path[n - 2], lead.path[n - 1]) : lead.h, slot = beside(n ? lead.path[n - 1] : lead, h);
  if (u.slot && dist(u.slot, slot) < 130) return;
  u.slot = slot;
  // On a long trip it takes its place early and then keeps it, unless there is land in the way.
  const k = 40, hk = n > k * 2 ? headingTo(lead.path[k - 1], lead.path[k]) : 0, meet = n > k * 2 ? beside(lead.path[k], hk) : null;
  if (meet && w.terrain.height(meet.x, meet.z) < -40) { w.sailTo(u, meet, hk); w.sailTo(u, slot, h, true); } else w.sailTo(u, slot, h);
  u.level = lead.level;
}

/** Speed that brings a follower level with its leader. @param {Unit} u @param {Unit} lead @param {number} top */
export function stationSpeed(u, lead, top) {
  const behind = (u.path.length - lead.path.length) * 24;
  return clamp(lead.v + behind * 0.06, lead.path.length ? 0 : 4, top);
}

// ---------------------------------------------------------------- attack

/** Where a target will be when a torpedo gets there, a little short of the full lead. @param {Vec2} from @param {Contact} c @returns {Vec2} */
export function aimAhead(from, c) {
  const T = (dist(from, c) / TORPEDO.speed) * 0.8;
  return { x: c.x + Math.cos(c.h) * c.v * T, z: c.z + Math.sin(c.h) * c.v * T };
}

/** @param {World} w @param {Unit} u @returns {{ c: Contact, d: number }[]} closest first */
const known = (w, u) => [...w.contacts[u.side].values()].map((c) => ({ c, d: dist(u, c) })).sort((a, b) => a.d - b.d);

/** @param {World} w @param {Unit} u */
function attack(w, u) {
  const s = CREW.attack[u.crew.attack - 1], spec = u.spec;
  // Forts come last. They don't run away.
  for (const { c, d } of known(w, u).sort((a, b) => Number(a.c.domain === 'land') - Number(b.c.domain === 'land'))) {
    if (!c.domain) continue;
    if (spec.gun && !u.gun && c.live && c.domain !== 'sub' && c.err < 200 && d < spec.gun) fireGun(w, u, c, c.id);
    if (u.cd.attack > 0 || c.err > s.err) continue;
    // The whole group counts, so two ships do not spend their magazines on one corvette.
    const sent = (/** @type {Weapon['kind']} */ kind) => w.weapons.filter((o) => o.kind === kind && o.side === u.side && o.contact === c.id && o.state !== 'sleep').length;
    const what = c.cls ? inText(c.cls) : c.domain === 'sub' ? 'submarine' : c.domain === 'land' ? 'shore position' : 'surface ship';
    if (c.domain !== 'sub' && !spec.sub) {
      if (u.cd.missile > 0 || d > spec.missileRange * 0.95 || u.missiles <= spec.missiles * s.reserve) continue;
      const n = sent('missile'); if (n >= s.salvo) continue;
      if (fireMissile(w, u, c, c.id)) { if (!n) w.log(u.side, `${u.name}: missiles away, ${what}`, 'info', c); if (n + 1 >= s.salvo) u.cd.attack = s.rest; return; }
    } else if (c.domain !== 'land' && u.tubes.some((t) => t >= 1) && u.torpedoes > spec.torpedoes * s.reserve) {
      const sub = c.domain === 'sub', n = sent('torpedo'), most = sub ? s.fish : 1;
      if (n >= most || d < TORPEDO.arm * 1.5 || d > (sub ? SUB_REACH : s.near)) continue;
      const aim = aimAhead(u, c), at = (/** @type {number} */ k) => ({ x: u.x + (aim.x - u.x) * k, z: u.z + (aim.z - u.z) * k });
      if (fireTorpedo(w, u, [at(0.5), at(0.85)], 'search', 'snake', c.id)) { if (!n) w.log(u.side, `${u.name}: torpedo away, ${what}`, 'info', c); u.cd.attack = n + 1 < most ? SPREAD : s.rest; return; }
    }
  }
}

// ---------------------------------------------------------------- sonar

/** @param {World} w @param {Unit} u */
function listen(w, u) {
  const s = CREW.sonar[u.crew.sonar - 1], subs = known(w, u).filter(({ c }) => c.domain !== 'surface' && c.domain !== 'land');
  if (w.of(u.side).some((o) => dist(o, u) < 2500 && incoming(w, o, 2500))) u.alert = w.time + s.ping;
  if (w.time <= u.alert && u.cd.ping <= 0 && !subs.some(({ c, d }) => d < PING.range && c.err < s.err)) { u.cd.ping = PING.cooldown; sensePing(w, u); return; }
  if (u.cd.sonar > 0 || u.buoys <= u.spec.buoys * s.reserve) return;
  for (const { c, d } of subs) {
    // An echo is exact but only lasts a moment, so a contact nobody hears gets a buoy however good it looks.
    if ((c.live && c.err < s.err) || d > BUOY.range + 400) continue;
    const near = w.weapons.filter((o) => o.kind === 'buoy' && o.side === u.side && dist(o, c) < BUOY.sonar * 0.7).length; if (near >= s.count) continue;
    // Buoys around a contact, not in a row, are what pins it down.
    for (let k = 0; k < 6; k++) {
      const a = headingTo(c, u) + (near + k / 6) * (TAU / 3), r = clamp(c.err * 0.7, 120, 450), p = { x: c.x + Math.cos(a) * r, z: c.z + Math.sin(a) * r };
      if (dist(u, p) > BUOY.range || w.terrain.height(p.x, p.z) > -20) continue;
      dropBuoy(w, u, p); u.cd.sonar = s.rest;
      w.log(u.side, `${u.name}: buoy out, bearing ${String(bearing(headingTo(u, p))).padStart(3, '0')}`, 'info', p); return;
    }
  }
}
