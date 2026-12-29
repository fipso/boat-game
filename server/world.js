import { DEPTH_STOPS, DRAFT, KNOT, PING, SPEED_LEVELS, TICK, TOW, turnRadius, UNITS } from '../shared/config.js';
import { createNav, planCourse } from '../shared/course.js';
import { angleDiff, approach, clamp, dist, headingTo, rng } from '../shared/math.js';
import { createTerrain } from '../shared/terrain.js';
import { stepAi } from './ai.js';
import { assign, stationSpeed, stepCrew, takeHelm } from './crew.js';
import { stepForts } from './forts.js';
import { hangar, orderHelo, recall, stepDeck } from './helo.js';
import { hidden, sensePing, stepSensors } from './sensors.js';
import { dropBuoy, fireGun, fireTorpedo, orderSalvo, steerTorpedo, stepWeapons, wakeTorpedo } from './weapons.js';
/** @import { Command, GameEvent, Posture, Side, Station, UnitClass, UnitSpec, Vec2 } from '../shared/types.js' */
/** @import { Nav } from '../shared/course.js' */
/** @import { Terrain } from '../shared/terrain.js' */
/** @import { Contact } from './sensors.js' */
/** @import { Weapon, Shell } from './weapons.js' */
/** @import { Mission, Spawn } from './missions/index.js' */

/**
 * @typedef {object} Unit
 * @property {number} id
 * @property {Side} side
 * @property {UnitClass} cls
 * @property {UnitSpec} spec
 * @property {string} name
 * @property {number} x
 * @property {number} z
 * @property {number} y                  Ground it stands on, 0 at sea.
 * @property {number} h
 * @property {number} v
 * @property {number} depth
 * @property {number} depthOrder
 * @property {number} hp
 * @property {number} level
 * @property {boolean} radar
 * @property {Posture} posture
 * @property {number[]} tubes
 * @property {number} torpedoes
 * @property {number} missiles
 * @property {number} sams
 * @property {{ target: Weapon | null, ready: number }[]} turrets
 * @property {number} buoys
 * @property {Vec2[]} path
 * @property {number} pathV              Bumped when the course changes, so snapshots can skip it.
 * @property {{ x: number, z: number, contact: string | null, spread: number } | null} gun
 * @property {import('./weapons.js').Salvo[]} salvos  Missiles ordered but still in their cells.
 * @property {number} rippled            Missiles of the current volley that are already away.
 * @property {number} astern             Seconds left of backing off a shoal.
 * @property {Record<'gun' | 'missile' | 'sam' | 'ping' | 'decoy' | 'buoy' | Station, number>} cd
 * @property {Record<Station, number>} crew  Level of each crew station.
 * @property {Record<Exclude<Station, 'follow'>, boolean>} duty  Stations told to work on their own.
 * @property {number | null} leader     Vessel it follows.
 * @property {Vec2 | null} slot         Where following last sent it.
 * @property {number} alert      Until this time the sonar crew may ping.
 * @property {import('./crew.js').Dodge | null} dodge  Set while the crew steers clear of a torpedo.
 * @property {import('./helo.js').Hangar | null} helo
 * @property {{ on: boolean, out: number, depth: number } | null} tow  Towed sonar: the order, how much of the cable is out and how deep the end hangs.
 * @property {import('./ai.js').Brain | null} ai  Null for forts.
 */

/** @param {Side} s @returns {Side} */
export const enemyOf = (s) => (s === 'blue' ? 'red' : 'blue');

/** The whole simulation. It knows nothing about players, sockets or rendering. */
export class World {
  /** @param {Mission} mission @param {number} [seed] */
  constructor(mission, seed = 1) {
    this.mission = mission;
    this.rand = rng(seed);
    /** @type {Terrain} */
    this.terrain = createTerrain(mission.map);
    /** @type {Nav} */
    this.nav = createNav(this.terrain);
    this.time = 0;
    this.nextId = 1;
    /** Everything that can be hit, forts included. `of` gives the vessels of a side. @type {Unit[]} */
    this.units = [];
    /** @type {Weapon[]} */
    this.weapons = [];
    /** @type {Shell[]} */
    this.shells = [];
    /** @type {Record<Side, Map<number, Contact>>} */
    this.contacts = { blue: new Map(), red: new Map() };
    /** Vessels and forts that are gone for good, and merchants that got through. @type {Unit[]} */
    this.sunk = [];
    /** @type {Unit[]} */
    this.arrived = [];
    /** @type {Record<Side, GameEvent[]>} */
    this.outbox = { blue: [], red: [] };
    /** Sides steered by the computer. @type {Record<Side, boolean>} */
    this.auto = { blue: false, red: true };
    for (const side of /** @type {Side[]} */ (['blue', 'red'])) for (const s of /** @type {Spawn[]} */ ([...mission.units[side], ...(mission.forts?.[side] ?? [])])) {
      const spec = UNITS[s.cls], land = !!spec.land, { lightTorpedoes, ...stock } = { torpedoes: spec.torpedoes, missiles: spec.missiles, sams: spec.sams, buoys: spec.buoys, lightTorpedoes: spec.lightTorpedoes, ...s.stock };
      /** @type {Unit} */
      const u = {
        id: this.nextId++, side, cls: s.cls, spec, name: s.name, x: s.x, z: s.z, y: land ? this.terrain.height(s.x, s.z) : 0, h: s.h, v: 0,
        depth: s.depth ?? 0, depthOrder: s.depth ?? 0, hp: spec.hp * (s.hull ?? 1), level: 2, radar: spec.radar > 0 && (s.radar ?? (land || side === 'blue')), posture: 'defend',
        tubes: Array.from({ length: spec.tubes }, (_, i) => (i < stock.torpedoes ? 1 : 0)), ...stock, turrets: spec.turrets.map(() => ({ target: null, ready: 0 })),
        path: [], pathV: 0, gun: null, salvos: [], rippled: 0, astern: 0, cd: { gun: 0, missile: 0, sam: 0, ping: 0, decoy: 0, buoy: 0, attack: 0, sonar: 0, dodge: 0, follow: 0, helo: 0 },
        crew: { ...spec.crew, ...s.crew }, duty: { attack: false, sonar: false, dodge: (s.crew?.dodge ?? spec.crew.dodge) > 0, helo: (s.crew?.helo ?? spec.crew.helo) > 0 }, leader: null, slot: null, dodge: null, alert: -1,
        helo: null, tow: spec.tow ? { on: false, out: 0, depth: 0 } : null,
        ai: land ? null : { patrol: s.patrol ?? [], route: s.route ?? null, escort: s.escort ?? null, datum: null, leg: 0, next: 0, evade: 0, strike: 20, hide: 0 },
      };
      u.helo = hangar(u, lightTorpedoes); this.units.push(u);
    }
  }

  /** @param {number} id */
  unit(id) { return this.units.find((u) => u.id === id); }
  /** Vessels of a side. @param {Side} side */
  of(side) { return this.units.filter((u) => u.side === side && !u.spec.land); }
  /** @param {Side} side */
  forts(side) { return this.units.filter((u) => u.side === side && u.spec.land); }

  /** @param {Side} side @param {GameEvent} ev */
  tell(side, ev) { this.outbox[side].push(ev); }
  /** @param {Side} side @param {string} text @param {'info' | 'good' | 'warn'} [level] @param {Vec2} [at] */
  log(side, text, level = 'info', at) { this.tell(side, { type: 'log', text, level, x: at?.x, z: at?.z }); }
  /** Sends an effect to every side that has something close enough to see it, with no land in between. @param {GameEvent & Vec2} ev @param {Side} [always] */
  show(ev, always) {
    for (const side of /** @type {Side[]} */ (['blue', 'red'])) {
      if (side === always || this.units.some((u) => u.side === side && dist(u, ev) < 5200 && !hidden(this, u, ev, 'y' in ev ? ev.y ?? 0 : 0))
        || this.weapons.some((w) => w.side === side && dist(w, ev) < (w.kind === 'buoy' ? 2200 : 1100))) this.tell(side, ev);
    }
  }

  step() {
    const dt = TICK;
    this.time += dt;
    for (const u of this.units) this.sail(u, dt);
    for (let i = 0; i < this.units.length; i++) for (let j = i + 1; j < this.units.length; j++) this.nudge(this.units[i], this.units[j]);
    stepSensors(this, dt);
    for (const side of /** @type {Side[]} */ (['blue', 'red'])) if (this.auto[side]) stepAi(this, side); else stepCrew(this, side);
    stepForts(this);
    stepWeapons(this, dt);
  }

  /** @param {Unit} u @param {number} dt */
  sail(u, dt) {
    const s = u.spec, top = s.knots * KNOT * (u.hp < s.hp * 0.35 ? 0.6 : 1);
    for (const k of /** @type {(keyof Unit['cd'])[]} */ (Object.keys(u.cd))) u.cd[k] -= dt;
    for (let i = 0; i < u.tubes.length; i++) if (u.tubes[i] < 1 && u.torpedoes > u.tubes.filter((t) => t >= 1).length) u.tubes[i] = Math.min(1, u.tubes[i] + dt / 16);
    if (s.land) return;
    stepDeck(this, u, dt); this.tow(u, dt);

    const reach = Math.max(20, u.v * 0.8);
    while (u.path.length > 1 && (dist(u, u.path[0]) < reach || dist(u, u.path[1]) < dist(u, u.path[0]))) u.path.shift();
    const lead = u.dodge || u.leader === null ? undefined : this.unit(u.leader);
    let want = 0;
    if (u.path.length) {
      const goal = u.path[0], left = u.path.length * 24;
      if (u.path.length === 1 && dist(u, goal) < 16) { u.path = []; u.pathV++; }
      else {
        want = Math.min(lead ? stationSpeed(u, lead, top) : top * SPEED_LEVELS[u.level].f, Math.sqrt(2 * s.accel * left) + 2, u.tow?.out ? TOW.knots * KNOT : Infinity);
        const turn = angleDiff(u.h, headingTo(u, goal));
        const rate = (Math.max(u.v, 5) / turnRadius(s, u.tow)) * 1.25;
        u.h += clamp(turn * 3, -rate, rate) * dt;
      }
    }
    u.v = approach(u.v, want, (want < u.v ? 1.6 : 1) * s.accel * dt);
    const nx = u.x + Math.cos(u.h) * u.v * dt, nz = u.z + Math.sin(u.h) * u.v * dt;
    const bow = this.terrain.height(nx + Math.cos(u.h) * s.length * 0.5, nz + Math.sin(u.h) * s.length * 0.5);
    if (u.astern > 0) {
      u.astern -= dt; u.v = 0;
      u.x -= Math.cos(u.h) * 11 * dt; u.z -= Math.sin(u.h) * 11 * dt;
      if (u.astern <= 0 && u.path.length) this.sailTo(u, u.path[u.path.length - 1]);
    } else if (bow > -DRAFT && bow > this.terrain.height(u.x, u.z)) {
      u.astern = 9;
      this.log(u.side, `${u.name}: shoal ahead, backing off`, 'warn', u);
    } else { u.x = nx; u.z = nz; }

    if (s.sub) {
      const floor = -Math.max(this.terrain.height(u.x, u.z), bow) - 12;
      const target = clamp(Math.min(u.depthOrder, floor), 0, s.maxDepth);
      u.depth = approach(u.depth, target, (3.2 + u.v * 0.08) * dt);
    }
  }

  /** Pays out the towed sonar or hauls it in. @param {Unit} u @param {number} dt */
  tow(u, dt) {
    const t = u.tow; if (!t || (!t.on && !t.out)) return;
    const water = this.towDepth(u), was = t.out;
    if (t.on && water < TOW.shoal) { t.on = false; this.log(u.side, `${u.name}: too shallow for the towed sonar, hauling it in`, 'warn', u); }
    t.depth = clamp(water - 15, 0, TOW.depth); t.out = approach(t.out, t.on ? 1 : 0, dt / TOW.out);
    if (t.out !== was && t.out === (t.on ? 1 : 0)) this.log(u.side, `${u.name}: towed sonar ${t.on ? 'is listening' : 'is back on board'}`, t.on ? 'good' : 'info', u);
  }
  /** Water under the ship and under the end of its cable. @param {Unit} u */
  towDepth(u) { return -Math.max(this.terrain.height(u.x, u.z), this.terrain.height(u.x - Math.cos(u.h) * TOW.back, u.z - Math.sin(u.h) * TOW.back)); }

  /** Keeps hulls from overlapping. @param {Unit} a @param {Unit} b */
  nudge(a, b) {
    if (a.spec.land || b.spec.land || Math.abs(a.depth - b.depth) > 22) return;
    const d = dist(a, b), min = (a.spec.length + b.spec.length) * 0.42;
    if (d >= min || d < 0.01) return;
    const push = (min - d) * 0.02, x = ((a.x - b.x) / d) * push, z = ((a.z - b.z) / d) * push;
    a.x += x; a.z += z; b.x -= x; b.z -= z;
  }

  /** @param {Unit} u @param {Vec2} to @param {number | null} [heading] @param {boolean} [queue] */
  sailTo(u, to, heading = null, queue = false) {
    const last = queue && u.path.length > 1 ? u.path[u.path.length - 1] : null;
    const from = last ? { ...last, h: headingTo(u.path[u.path.length - 2], last) } : { x: u.x, z: u.z, h: u.h };
    const { path } = planCourse(this.nav, from, to, turnRadius(u.spec, u.tow), heading);
    u.path = last ? u.path.concat(path) : path;
    u.pathV++;
    if (u.level === 0) u.level = 2;
  }

  /** @param {Unit} u @param {number} amount */
  damage(u, amount) {
    if (u.hp <= 0) return;
    u.hp -= amount;
    if (u.hp > 0) return;
    this.units = this.units.filter((o) => o !== u); this.sunk.push(u);
    const ev = { type: 'sunk', id: u.id, cls: u.cls, side: u.side, name: u.name, x: u.x, y: u.y, z: u.z, h: u.h, depth: u.depth };
    this.tell('blue', ev); this.tell('red', ev);
    for (const side of /** @type {Side[]} */ (['blue', 'red'])) this.contacts[side].delete(u.id);
    this.log(u.side, `${u.name} is lost`, 'warn', u);
    this.log(enemyOf(u.side), `${u.spec.label} ${u.spec.land ? 'destroyed' : 'sunk'}`, 'good', u);
  }

  /** A merchant is through. Nobody can touch it any more. @param {Unit} u */
  arrive(u) {
    this.units = this.units.filter((o) => o !== u); this.arrived.push(u);
    const foe = enemyOf(u.side); this.contacts[foe].delete(u.id);
    this.log(u.side, `${u.name} is in port`, 'good', u); this.log(foe, `${u.spec.label} reached port`, 'warn', u);
  }

  /** Orders are checked here and nowhere else. Anything a client may not do is ignored. @param {Side} side @param {Command} c */
  command(side, c) {
    if (!c || typeof c !== 'object') return;
    const num = (/** @type {unknown} */ v) => typeof v === 'number' && Number.isFinite(v);
    if ('x' in c && !(num(c.x) && num(c.z))) return;
    if (c.type === 'steer' || c.type === 'wake') {
      const w = this.weapons.find((o) => o.id === c.weapon && o.side === side && o.kind === 'torpedo');
      if (!w) return;
      if (c.type === 'steer') steerTorpedo(this, w, c); else wakeTorpedo(this, w, num(c.delay) ? Number(c.delay) : 0);
      return;
    }
    const u = this.units.find((o) => o.id === c.unit && o.side === side && !o.spec.land);
    if (!u) return;
    switch (c.type) {
      case 'move': takeHelm(u); return this.sailTo(u, this.inside(c), num(c.h) ? c.h : null, !!c.queue);
      case 'stop': takeHelm(u); u.path = []; u.pathV++; return;
      case 'speed': if (SPEED_LEVELS[c.level]) { u.level = c.level; u.leader = null; if (u.dodge) u.dodge.level = c.level; } return;
      case 'depth': if (u.spec.sub && num(c.depth)) { u.depthOrder = clamp(c.depth, DEPTH_STOPS[0].depth, u.spec.maxDepth); if (u.dodge) u.dodge.depth = u.depthOrder; } return;
      case 'torpedo':
        if (Array.isArray(c.path) && c.path.length && c.path.length <= 80 && c.path.every((p) => p && num(p.x) && num(p.z))
          && ['direct', 'search', 'wait'].includes(c.mode) && ['snake', 'circle', 'spiral'].includes(c.pattern)) fireTorpedo(this, u, c.path, c.mode, c.pattern);
        return;
      case 'missile': return orderSalvo(this, u, c, c.contact ?? null, num(c.count) ? Number(c.count) : 1);
      case 'gun': return void fireGun(this, u, c, c.contact ?? null);
      case 'ceasefire': u.gun = null; u.duty.attack = false; return;
      case 'buoy': return dropBuoy(this, u, c);
      case 'helo': return void orderHelo(this, u, this.inside(c));
      case 'recall': if (u.helo?.out) recall(this, u.helo.out); return;
      case 'tow':
        if (u.tow && c.on && !u.tow.on && this.towDepth(u) < TOW.shoal) this.log(side, `${u.name}: too shallow here for the towed sonar`, 'warn', u);
        else if (u.tow) u.tow.on = !!c.on;
        return;
      case 'ping': if (u.cd.ping <= 0) { u.cd.ping = PING.cooldown; sensePing(this, u); } return;
      case 'radar': if (u.spec.radar) u.radar = !!c.on; return;
      case 'posture': if (['hold', 'defend'].includes(c.posture)) u.posture = c.posture; return;
      case 'crew': return assign(this, u, c.station, !!c.on, c.leader);
    }
  }

  /** @param {Vec2} p @returns {Vec2} */
  inside(p) { const m = this.terrain.size / 2 - 300; return { x: clamp(p.x, -m, m), z: clamp(p.z, -m, m) }; }
}
