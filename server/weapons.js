import { BUOY, DECOY, GUN, HELO, inText, LIGHT_TORPEDO, MISSILE, MISSILE_DEPTH, PERISCOPE, SAM, TORPEDO, TURRET } from '../shared/config.js';
import { searchPattern } from '../shared/course.js';
import { angleDiff, approach, bearing, clamp, dist, headingTo, TAU } from '../shared/math.js';
import { shootDown, stepHelo } from './helo.js';
import { flash, hidden, loudness, notices, shoreline } from './sensors.js';
import { enemyOf } from './world.js';
/** @import { SearchPattern, ShellSpec, Side, TorpedoMode, Vec2 } from '../shared/types.js' */
/** @import { Unit, World } from './world.js' */

/**
 * @typedef {object} Weapon
 * @property {number} id
 * @property {Side} side
 * @property {'torpedo' | 'missile' | 'sam' | 'decoy' | 'buoy' | 'helo'} kind
 * @property {number} x
 * @property {number} z
 * @property {number} y          Height above water, negative is depth.
 * @property {number} h
 * @property {string} state      Torpedo: drop, run, search, sleep, home. Helicopter: see helo.js. Others: run.
 * @property {number} left       Metres of range left, or seconds of life for buoys, decoys and the helicopter.
 * @property {number} full
 * @property {Unit | null} from
 * @property {boolean} dead
 * @property {boolean} seen      The enemy side already called it out.
 * @property {TorpedoMode} [mode]
 * @property {SearchPattern} [pattern]
 * @property {Vec2[]} [path]
 * @property {number} [runDepth]
 * @property {number} [wakeAt]
 * @property {number[]} [fooled] Decoys this torpedo has already passed.
 * @property {Vec2} [goal]
 * @property {string | null} [contact]  What it was fired at.
 * @property {boolean} [land]    Missile: fired at a fort, so it ignores ships, and the other way round.
 * @property {Weapon} [target]   What a SAM is chasing.
 * @property {number} [hears]
 * @property {boolean} [light]   Torpedo dropped by a helicopter.
 * @property {number} [cone]     How far to each side this torpedo looks, when it is not the usual.
 * @property {number} [dome]     Depth of the helicopter's sonar, 0 while it is not in the water.
 * @property {import('./helo.js').Flight} [flight]  Helicopter only.
 *
 * @typedef {{ side: Side, x: number, z: number, at: number, from: Unit, damage: number }} Shell
 * @typedef {{ x: number, z: number, contact: string | null, left: number }} Salvo  `left` missiles still to go.
 */

/** @param {World} w @param {Partial<Weapon> & { side: Side, kind: Weapon['kind'], x: number, z: number, h: number, left: number }} o @returns {Weapon} */
export function spawn(w, o) {
  /** @type {Weapon} */
  const n = { id: w.nextId++, y: 0, state: 'run', full: o.left, from: null, dead: false, seen: false, ...o };
  w.weapons.push(n);
  return n;
}

/** Where a torpedo enters the water: at the bow, or where the land ends in front of a fort. Null when it doesn't. @param {World} w @param {Unit} u @param {number} h @returns {Vec2 | null} */
function muzzle(w, u, h) {
  return u.spec.land ? shoreline(w, u, h) : { x: u.x + Math.cos(h) * u.spec.length * 0.3, z: u.z + Math.sin(h) * u.spec.length * 0.3 };
}

// ---------------------------------------------------------------- orders

/** @param {World} w @param {Unit} u @param {Vec2[]} path @param {TorpedoMode} mode @param {SearchPattern} pattern @param {string | null} [contact] */
export function fireTorpedo(w, u, path, mode, pattern, contact = null) {
  const tube = u.tubes.findIndex((t) => t >= 1);
  if (tube < 0 || u.torpedoes <= 0) { w.log(u.side, u.torpedoes > 0 ? `${u.name}: tubes are reloading` : `${u.name}: no torpedoes left`, 'warn', u); return false; }
  const h = headingTo(u, path[0]), at = muzzle(w, u, h); if (!at) return false;
  u.tubes[tube] = 0; u.torpedoes--;
  spawn(w, {
    side: u.side, kind: 'torpedo', ...at,
    y: -Math.max(6, u.depth), h, left: TORPEDO.range, from: u, mode, pattern, path: path.map((p) => ({ x: p.x, z: p.z })), runDepth: Math.max(8, u.depth), fooled: [], contact,
  });
  w.show({ type: 'launch', kind: 'torpedo', ...at, h, depth: u.depth }, u.side);
  return true;
}

/** @param {World} w @param {Weapon} t @param {Vec2} p */
export function steerTorpedo(w, t, p) {
  t.path = [{ x: p.x, z: p.z }]; t.state = 'run'; t.wakeAt = undefined;
  if (t.mode === 'wait') t.mode = 'search';
}

/** @param {World} w @param {Weapon} t @param {number} delay seconds */
export function wakeTorpedo(w, t, delay) {
  if (t.state !== 'sleep') return;
  if (delay > 0) { t.wakeAt = w.time + Math.min(delay, 600); return; }
  t.wakeAt = undefined; t.mode = 'search'; t.state = 'search'; t.path = searchPattern(t, t.h, t.pattern ?? 'circle');
}

/** One missile, right now. Waits for the player's salvos. @param {World} w @param {Unit} u @param {Vec2} p @param {string | null} contact */
export function fireMissile(w, u, p, contact) {
  if (u.missiles <= 0 || u.cd.missile > 0 || u.salvos.length || !canLaunch(w, u, p)) return false;
  launch(w, u, p, contact); u.cd.missile = MISSILE.cooldown;
  return true;
}

/** Several missiles with one order. Salvos queue, so targets can be given one after another. @param {World} w @param {Unit} u @param {Vec2} p @param {string | null} contact @param {number} count */
export function orderSalvo(w, u, p, contact, count) {
  if (!u.spec.missiles) return;
  const free = u.missiles - u.salvos.reduce((n, s) => n + s.left, 0), left = clamp(Math.floor(count), 1, free);
  if (free <= 0) return w.log(u.side, u.missiles ? `${u.name}: every missile already has a target` : `${u.name}: no missiles left`, 'warn', u);
  if (canLaunch(w, u, p)) u.salvos.push({ x: p.x, z: p.z, contact, left });
}

/** @param {World} w @param {Unit} u @param {Vec2} p */
function canLaunch(w, u, p) {
  if (u.spec.sub && u.depth > MISSILE_DEPTH) { w.log(u.side, `${u.name}: come up to ${MISSILE_DEPTH} m to launch missiles`, 'warn', u); return false; }
  if (dist(u, p) > u.spec.missileRange) { w.log(u.side, `${u.name}: target is out of missile range`, 'warn', u); return false; }
  return true;
}

/** Sends off what was ordered, one volley after another. @param {World} w @param {Unit} u */
function stepSalvo(w, u) {
  const s = u.salvos[0]; if (!s || u.cd.missile > 0) return;
  if (!canLaunch(w, u, s)) { u.salvos.shift(); return; }
  launch(w, u, s, s.contact); u.rippled++;
  if (--s.left <= 0) u.salvos.shift();
  const more = u.salvos.length > 0 && u.rippled < u.spec.volley; u.cd.missile = more ? MISSILE.ripple : MISSILE.cooldown; if (!more) u.rippled = 0;
}

/** @param {World} w @param {Unit} u @param {Vec2} p @param {string | null} contact */
function launch(w, u, p, contact) {
  // Cells fore and aft take turns, so a volley does not climb as one missile.
  const k = u.spec.length * (u.missiles % 2 ? -0.2 : 0.2), x = u.x + Math.cos(u.h) * k, z = u.z + Math.sin(u.h) * k;
  u.missiles--;
  spawn(w, { side: u.side, kind: 'missile', x, z, y: u.spec.sub ? -u.depth : 8, h: headingTo(u, p), left: u.spec.missileRange * 1.15, from: u, goal: { x: p.x, z: p.z }, contact });
  w.show({ type: 'launch', kind: 'missile', x, z, h: u.h, unit: u.id, depth: u.depth }, u.side);
  flash(w, u, dist(u, p) < 6000 ? 450 : 1400);
}

/** @param {World} w @param {Unit} u @param {Vec2} p @param {string | null} contact */
export function fireGun(w, u, p, contact) {
  if (!u.spec.gun || u.depth > 2) return false;
  if (dist(u, p) > u.spec.gun) { w.log(u.side, `${u.name}: target is out of gun range`, 'warn', u); return false; }
  u.gun = { x: p.x, z: p.z, contact, spread: (u.spec.shell ?? GUN).spread };
  return true;
}

/** @param {World} w @param {Unit} u @param {Vec2} p */
export function dropBuoy(w, u, p) {
  if (u.buoys <= 0 || u.cd.buoy > 0) return;
  if (dist(u, p) > BUOY.range) return w.log(u.side, `${u.name}: too far to drop a buoy`, 'warn', u);
  if (w.terrain.height(p.x, p.z) > -8) return w.log(u.side, `${u.name}: buoys need deeper water`, 'warn', u);
  u.buoys--; u.cd.buoy = 0.8;
  const T = dist(u, p) / BUOY.flight;
  w.show({ type: 'shell', x: u.x, z: u.z, tx: p.x, tz: p.z, T, kind: 'buoy' }, u.side);
  spawn(w, { side: u.side, kind: 'buoy', x: p.x, z: p.z, h: 0, left: BUOY.life + T, full: BUOY.life, state: 'air', hears: 0, from: u });
}

// ---------------------------------------------------------------- simulation

/** @param {World} w @param {number} dt */
export function stepWeapons(w, dt) {
  for (const u of w.units) { defend(w, u); stepSalvo(w, u); }
  for (const o of w.weapons) {
    if (o.kind === 'torpedo') torpedo(w, o, dt);
    else if (o.kind === 'missile') missile(w, o, dt);
    else if (o.kind === 'sam') sam(w, o, dt);
    else if (o.kind === 'helo') stepHelo(w, o, dt);
    else {
      o.left -= dt;
      if (o.kind === 'buoy') { o.hears = (o.hears ?? 0) * (1 - dt * 0.6); if (o.state === 'air' && o.left <= o.full) o.state = 'run'; }
      if (o.left <= 0) o.dead = true;
    }
  }
  for (const s of w.shells) if (w.time >= s.at) impact(w, s);
  w.shells = w.shells.filter((s) => w.time < s.at);
  w.weapons = w.weapons.filter((o) => !o.dead);
}

/** @param {Weapon} o @param {number} h @param {number} rate */
function turnTo(o, h, rate) { o.h += clamp(angleDiff(o.h, h), -rate, rate); }

/**
 * Where a torpedo goes after it was fooled or lost its target. A light one runs on until it has room to turn,
 * comes back over the place and widens its circles from there. Without that a submarine that just stops is safe.
 * @param {Weapon} t @param {Vec2} p @returns {Vec2[]}
 */
function again(t, p) {
  if (!t.light) return searchPattern(t, t.h, 'circle');
  return [{ x: t.x + Math.cos(t.h) * 380, z: t.z + Math.sin(t.h) * 380 }, { x: p.x, z: p.z }, ...searchPattern(p, t.h + Math.PI, 'spiral')];
}

/** @param {World} w @param {Weapon} t @param {number} dt */
function torpedo(w, t, dt) {
  t.fooled ??= []; t.path ??= [];
  const seabed = -w.terrain.height(t.x, t.z), T = t.light ? LIGHT_TORPEDO : TORPEDO;
  if (t.state === 'drop') { // under its parachute
    t.x += Math.cos(t.h) * 34 * dt; t.z += Math.sin(t.h) * 34 * dt; t.y -= 17 * dt;
    if (t.y <= 0) { t.state = 'run'; w.show({ type: 'splash', x: t.x, z: t.z, size: 0.6 }, t.side); }
    return;
  }
  if (t.state === 'sleep') {
    t.left -= dt * (TORPEDO.range / TORPEDO.sleepFor) * 0.35;
    t.y = approach(t.y, -Math.min(seabed - 1.5, 300), 9 * dt);
    if (t.left <= 0) { t.dead = true; return; }
    const heard = w.units.find((e) => e.side !== t.side && dist(e, t) < TORPEDO.wakeRange * Math.pow(loudness(e), 0.7) && !w.terrain.muffled(t, e));
    if (heard) {
      t.mode = 'search'; t.state = 'search'; t.h = headingTo(t, heard); t.path = searchPattern(t, t.h, t.pattern ?? 'circle');
      w.log(t.side, `Sleeping torpedo heard something, bearing ${String(bearing(t.h)).padStart(3, '0')}`, 'good', t);
      w.tell(t.side, { type: 'wake', x: t.x, z: t.z });
    } else if (t.wakeAt !== undefined && w.time >= t.wakeAt) wakeTorpedo(w, t, 0);
    return;
  }

  t.left -= T.speed * dt;
  if (t.left <= 0) { t.dead = true; w.log(t.side, 'Torpedo ran out of battery', 'info', t); return; }

  // Seeker: takes the loudest thing in the cone, which is what makes decoys work.
  const run = t.full - t.left;
  /** @type {{ x: number, z: number, y: number, unit: Unit | null, decoy: Weapon | null } | null} */
  let prey = null; let best = 0;
  if (run > T.arm) {
    for (const e of w.units) {
      if (e.side === t.side || e.spec.land) continue;
      const d = dist(e, t); if (d > T.seeker || Math.abs(angleDiff(t.h, headingTo(t, e))) > (t.state === 'home' ? 1.5 : t.cone ?? T.cone)) continue;
      const s = (0.35 + loudness(e)) / (d + 60); if (s > best && !w.terrain.muffled(t, e)) { best = s; prey = { x: e.x, z: e.z, y: -Math.max(5, e.depth), unit: e, decoy: null }; }
    }
    for (const e of w.weapons) {
      if (e.kind !== 'decoy' || e.side === t.side || t.fooled.includes(e.id)) continue;
      const d = dist(e, t); if (d > T.seeker || Math.abs(angleDiff(t.h, headingTo(t, e))) > 1.2) continue;
      const s = 1.5 / (d + 60); if (s > best) { best = s; prey = { x: e.x, z: e.z, y: e.y, unit: null, decoy: e }; }
    }
  }

  let depth = t.runDepth ?? 10;
  if (prey) {
    if (t.state !== 'home') { t.state = 'home'; w.tell(t.side, { type: 'lock', x: t.x, z: t.z }); }
    const lead = prey.unit ? dist(prey, t) / T.speed * 0.8 : 0;
    const aim = prey.unit ? { x: prey.x + Math.cos(prey.unit.h) * prey.unit.v * lead, z: prey.z + Math.sin(prey.unit.h) * prey.unit.v * lead } : prey;
    turnTo(t, headingTo(t, aim), T.turn * 1.5 * dt);
    depth = -prey.y;
    if (prey.decoy && dist(prey, t) < 35) { t.fooled.push(prey.decoy.id); t.state = 'search'; t.path = again(t, prey); }
    const e = prey.unit;
    if (e) {
      const dx = t.x - e.x, dz = t.z - e.z, along = dx * Math.cos(e.h) + dz * Math.sin(e.h), side = -dx * Math.sin(e.h) + dz * Math.cos(e.h);
      if (Math.abs(along) < e.spec.length * 0.5 && Math.abs(side) < e.spec.beam * 0.5 + 7 && Math.abs(-t.y - Math.max(5, e.depth)) < 20) {
        t.dead = true; w.show({ type: 'boom', kind: 'torpedo', x: t.x, z: t.z, y: -e.depth, unit: e.id }, t.side);
        w.log(t.side, `Torpedo hit${w.contacts[t.side].get(e.id)?.cls ? ` on ${inText(e.cls)}` : ''}`, 'good', t);
        w.log(e.side, `${e.name}: torpedo hit`, 'warn', e);
        w.damage(e, T.damage * (0.85 + w.rand() * 0.3)); return;
      }
    }
  } else {
    if (t.state === 'home') { t.state = 'search'; t.path = again(t, t); }
    while (t.path.length && dist(t, t.path[0]) < 48) t.path.shift();
    if (t.path.length) turnTo(t, headingTo(t, t.path[0]), T.turn * dt);
    else if (t.mode === 'wait') { t.state = 'sleep'; w.log(t.side, 'Torpedo asleep, listening', 'info', t); return; }
    else if (t.mode === 'search') { t.state = 'search'; t.path = searchPattern(t, t.h, t.pattern ?? 'snake'); }
  }
  t.y = approach(t.y, -Math.max(5, Math.min(depth, seabed - 4)), T.dive * dt);
  t.x += Math.cos(t.h) * T.speed * dt; t.z += Math.sin(t.h) * T.speed * dt;
  if (seabed < 5) { t.dead = true; w.show({ type: 'boom', kind: 'ground', x: t.x, z: t.z, y: 0 }, t.side); w.log(t.side, 'Torpedo ran aground', 'warn', t); return; }

  if (!t.seen) {
    const foe = enemyOf(t.side), ear = w.units.find((e) => e.side === foe && notices(w, e, t));
    if (ear) { t.seen = true; w.log(foe, `${ear.name}: torpedo in the water, bearing ${String(bearing(headingTo(ear, t))).padStart(3, '0')}`, 'warn', t); w.tell(foe, { type: 'alarm', kind: 'torpedo' }); }
  }
}

/** @param {World} w @param {Weapon} m @param {number} dt */
function missile(w, m, dt) {
  m.goal ??= { x: m.x, z: m.z };
  m.left -= MISSILE.speed * dt;
  if (m.left <= 0) { m.dead = true; w.show({ type: 'splash', x: m.x, z: m.z, size: 0.6 }, m.side); return; }
  const run = m.full - m.left;
  /** A camp cannot move, so the missile goes for the one it was sent to and not for its neighbour. @type {Unit | null} */
  let camp = null;
  if (m.contact) { const c = [...w.contacts[m.side].values()].find((o) => o.id === m.contact); if (c) { m.land = c.domain === 'land'; if (m.land) camp = c.unit; if (c.err < 900) m.goal = { x: c.x, z: c.z }; } }
  /** @type {Unit | null} */
  let prey = null; let bd = MISSILE.seeker;
  if (dist(m, m.goal) < 1500 || m.state === 'home') for (const e of w.units) {
    if (e.side === m.side || e.depth > 3 || (m.land ?? !!e.spec.land) !== !!e.spec.land || (camp && e !== camp)) continue;
    const d = dist(e, m); if (d < bd && Math.abs(angleDiff(m.h, headingTo(m, e))) < MISSILE.cone) { bd = d; prey = e; }
  }
  if (prey) { m.state = 'home'; turnTo(m, headingTo(m, prey), MISSILE.turn * 1.6 * dt); }
  else if (dist(m, m.goal) > 260 && m.state !== 'home') turnTo(m, headingTo(m, m.goal), MISSILE.turn * dt);
  const slow = Math.min(1, 0.25 + run / 420), ground = Math.max(0, w.terrain.height(m.x, m.z));
  // Climbs no higher than most islands, so a launch behind one stays hidden.
  const alt = Math.max(ground + 22, run < 500 ? 60 : prey && bd < 500 ? 8 : 24);
  m.y = approach(m.y, alt, (m.y < alt ? 95 : 60) * dt);
  m.x += Math.cos(m.h) * MISSILE.speed * slow * dt; m.z += Math.sin(m.h) * MISSILE.speed * slow * dt;
  if (prey && dist(m, prey) < 26) {
    m.dead = true; w.show({ type: 'boom', kind: 'missile', x: m.x, z: m.z, y: prey.y + 8, unit: prey.id }, m.side);
    w.log(m.side, 'Missile hit', 'good', m); w.log(prey.side, `${prey.name}: missile hit`, 'warn', prey);
    w.damage(prey, MISSILE.damage * (0.8 + w.rand() * 0.4)); return;
  }
  if (!m.seen) {
    const foe = enemyOf(m.side), eye = w.units.find((e) => e.side === foe && notices(w, e, m));
    if (eye) { m.seen = true; w.log(foe, `${eye.name}: missile inbound, bearing ${String(bearing(headingTo(eye, m))).padStart(3, '0')}`, 'warn', m); w.tell(foe, { type: 'alarm', kind: 'missile' }); }
  }
}

/** @param {World} w @param {Weapon} s @param {number} dt */
function sam(w, s, dt) {
  s.left -= SAM.speed * dt;
  const t = s.target;
  if (s.left <= 0 || !t || t.dead) { s.dead = true; w.show({ type: 'boom', kind: 'air', x: s.x, z: s.z, y: s.y, size: 0.35 }); return; }
  turnTo(s, headingTo(s, t), 3 * dt);
  const run = s.full - s.left, d = dist(s, t);
  s.y = approach(s.y, run < 260 ? 150 : t.y + d * 0.12, 190 * dt);
  const v = SAM.speed * Math.min(1, 0.2 + run / 500);
  s.x += Math.cos(s.h) * v * dt; s.z += Math.sin(s.h) * v * dt;
  if (d < 40) {
    s.dead = true;
    if (w.rand() < (t.kind === 'helo' ? 1 - HELO.spoof : SAM.kill)) { if (t.kind === 'helo') { shootDown(w, t); return; } t.dead = true; w.show({ type: 'boom', kind: 'air', x: t.x, z: t.z, y: t.y, size: 1 }); w.log(s.side, 'Missile intercepted', 'good', t); }
    else w.show({ type: 'boom', kind: 'air', x: s.x, z: s.z, y: s.y, size: 0.45 });
  }
}

/** Everything a ship does on its own. @param {World} w @param {Unit} u */
function defend(w, u) {
  if (u.gun) shoot(w, u);
  if (u.posture === 'hold') { for (const t of u.turrets) t.target = null; return; }
  const s = u.spec, reach = s.land ? s.radar : SAM.range; // a site fires early, to meet missiles over the ships it covers
  /** @type {Weapon | null} */
  let near = null; let nd = Infinity, fish = false;
  for (const o of w.weapons) {
    if (o.side === u.side || o.dead) continue;
    const d = dist(o, u);
    if (o.kind === 'missile' && d < (u.radar ? reach : 1300) && d < nd && !(d > 500 && w.weapons.filter((q) => q.kind === 'sam' && q.target === o).length >= (d < 1400 ? 2 : 1)) && !hidden(w, u, o, o.y)) { near = o; nd = d; }
    if (o.kind === 'torpedo' && s.sonar > 0 && !s.land && d < 1000 && o.state === 'home') fish = true; // nobody listens on a merchant
  }
  // Helicopters come after missiles, and a site only fires at those within the reach it is drawn with.
  if (!near && s.sams) for (const o of w.weapons) {
    if (o.kind !== 'helo' || o.side === u.side || o.dead || w.weapons.some((q) => q.kind === 'sam' && q.target === o)) continue;
    const d = dist(o, u); if (d < (u.radar ? s.reach ?? SAM.range : 1300) && d < nd && !hidden(w, u, o, o.y)) { near = o; nd = d; }
  }
  if (near && s.sams && u.sams > 0 && u.cd.sam <= 0 && nd > 200) {
    u.sams--; u.cd.sam = SAM.cooldown * (s.land ? 0.5 : 1); // a site has several launchers
    spawn(w, { side: u.side, kind: 'sam', x: u.x, z: u.z, y: u.y + 12, h: headingTo(u, near), left: reach * 1.6, from: u, target: near });
    w.show({ type: 'launch', kind: 'sam', x: u.x, y: u.y + 9, z: u.z, h: s.land ? headingTo(u, near) : u.h, unit: u.id }, u.side);
  }
  turrets(w, u);
  if (fish && u.cd.decoy <= 0) {
    u.cd.decoy = DECOY.cooldown;
    for (const k of [-1, 1]) spawn(w, { side: u.side, kind: 'decoy', x: u.x - Math.cos(u.h + k * 0.5) * s.length * 0.7, z: u.z - Math.sin(u.h + k * 0.5) * s.length * 0.7, y: -Math.max(5, u.depth), h: 0, left: DECOY.life });
    w.show({ type: 'decoy', x: u.x, z: u.z, depth: u.depth }, u.side); w.log(u.side, `${u.name}: decoys out`, 'info', u);
  }
}

/** Every turret picks its own missile, first the ones no other turret of the ship is shooting at. Guns on land reach farther, but fewer of those rounds hit. @param {World} w @param {Unit} u */
function turrets(w, u) {
  const range = u.spec.reach ?? TURRET.range, near = w.weapons.filter((o) => (o.kind === 'missile' || o.kind === 'helo') && !o.dead && o.side !== u.side && dist(o, u) < range).sort((a, b) => Number(a.kind === 'helo') - Number(b.kind === 'helo') || dist(a, u) - dist(b, u));
  u.turrets.forEach((t, i) => {
    if (t.target && !near.includes(t.target)) t.target = null;
    if (!t.target && near.length) {
      const load = (/** @type {Weapon} */ m) => u.turrets.filter((o) => o.target === m).length;
      t.target = near.reduce((a, b) => (load(b) < load(a) ? b : a)); t.ready = Math.max(t.ready, w.time + TURRET.swing);
    }
    const m = t.target; if (!m || m.dead || w.time < t.ready) return;
    t.ready = w.time + TURRET.interval;
    const [ahead, right, y] = u.spec.turrets[i], c = Math.cos(u.h), s = Math.sin(u.h);
    w.show({ type: 'turret', unit: u.id, x: u.x + c * ahead - s * right, z: u.z + s * ahead + c * right, y: u.y + y + 2.4, tx: m.x, ty: m.y, tz: m.z }, u.side);
    if (w.rand() >= TURRET.kill * TURRET.range / range) return;
    if (m.flight) { if (--m.flight.hull <= 0) shootDown(w, m); } else { m.dead = true; w.show({ type: 'boom', kind: 'air', x: m.x, z: m.z, y: m.y, size: 0.9 }, u.side); w.log(u.side, `${u.name}: turret stopped a missile`, 'good', m); }
  });
}

/** Long range gunfire that walks onto the target. @param {World} w @param {Unit} u */
function shoot(w, u) {
  const g = u.gun, /** @type {ShellSpec} */ G = u.spec.shell ?? GUN; if (!g) return;
  /** @type {Vec2} */
  let aim = g;
  if (g.contact) {
    const c = [...w.contacts[u.side].values()].find((o) => o.id === g.contact);
    if (!c || c.err > 700) { u.gun = null; return; }
    const T = dist(u, c) / G.shell; aim = { x: c.x + Math.cos(c.h) * c.v * T, z: c.z + Math.sin(c.h) * c.v * T }; g.x = c.x; g.z = c.z;
  }
  if (dist(u, aim) > u.spec.gun * 1.05) { u.gun = null; w.log(u.side, `${u.name}: target left gun range`, 'info', u); return; }
  if (u.cd.gun > 0) return;
  u.cd.gun = G.cooldown;
  for (let i = 0; i < (G.salvo ?? 1); i++) {
    const a = w.rand() * TAU, r = g.spread * Math.sqrt(w.rand()), p = { x: aim.x + Math.cos(a) * r, z: aim.z + Math.sin(a) * r }, T = dist(u, p) / G.shell;
    w.shells.push({ side: u.side, ...p, at: w.time + T, from: u, damage: G.damage });
    w.show({ type: 'shell', unit: u.id, x: u.x, y: u.y + 12, z: u.z, tx: p.x, tz: p.z, T, kind: 'shell', heavy: !!u.spec.shell }, u.side);
  }
  g.spread = Math.max(G.minSpread, g.spread * G.tighten);
  if (g.spread < 60) flash(w, u, 200);
}

/** @param {World} w @param {Shell} s */
function impact(w, s) {
  const e = w.units.find((o) => {
    if (o.side === s.side || o.depth > PERISCOPE) return false;
    const dx = s.x - o.x, dz = s.z - o.z, along = dx * Math.cos(o.h) + dz * Math.sin(o.h), side = -dx * Math.sin(o.h) + dz * Math.cos(o.h);
    return Math.abs(along) < o.spec.length * 0.5 && Math.abs(side) < o.spec.beam * 0.5 + 5;
  });
  if (!e) return w.show({ type: 'splash', x: s.x, z: s.z, size: 1, land: w.terrain.height(s.x, s.z) > 0 }, s.side);
  w.show({ type: 'boom', kind: 'shell', x: s.x, z: s.z, y: e.y + 8, unit: e.id }, s.side);
  w.damage(e, s.damage * (0.7 + w.rand() * 0.6));
}
