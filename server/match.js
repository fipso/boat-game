import { HELO, SNAPSHOT_EVERY, TICK } from '../shared/config.js';
import { clamp, dist } from '../shared/math.js';
import { loaded } from './helo.js';
import { contactView, loudness, notices } from './sensors.js';
import { World } from './world.js';
/** @import { ClientMessage, FortClass, FortView, ServerMessage, ShipClass, Side, Snapshot, UnitView, WeaponView } from '../shared/types.js' */
/** @import { Mission } from './missions/index.js' */
/** @import { Unit } from './world.js' */
/** @import { Weapon } from './weapons.js' */

/**
 * @typedef {object} Player
 * @property {Side} side
 * @property {(msg: ServerMessage) => void} send
 * @property {Map<number, number>} paths  Last course version sent per unit.
 */

/**
 * One running game. It hosts the same way in a browser worker for the campaign and in
 * Node for online play; only the send function differs. Players receive what their side
 * can sense and nothing else.
 */
export class Match {
  /** @param {Mission} mission @param {{ solo: boolean, seed?: number }} opts */
  constructor(mission, opts) {
    this.mission = mission;
    this.solo = opts.solo;
    this.world = new World(mission, opts.seed ?? 1);
    /** @type {Set<Player>} */
    this.players = new Set();
    this.paused = false;
    this.scale = 1;
    this.tick = 0;
    this.debt = 0;
    /** @type {Record<Side, 'win' | 'lose' | null>} */
    this.result = { blue: null, red: null };
  }

  /** @param {(msg: ServerMessage) => void} send @returns {Player | null} null when both sides are taken */
  join(send) {
    const taken = new Set([...this.players].map((p) => p.side));
    /** @type {Side | null} */
    const side = !taken.has('blue') ? 'blue' : !this.solo && !taken.has('red') ? 'red' : null;
    if (!side) { send({ t: 'full' }); return null; }
    /** @type {Player} */
    const p = { side, send, paths: new Map() };
    this.players.add(p);
    this.world.auto[side] = false;
    const m = this.mission;
    send({ t: 'welcome', side, map: m.map, mission: { id: m.id, title: m.title, brief: m.brief, ends: m.ends }, canPause: this.solo });
    send(this.snapshot(p, []));
    return p;
  }

  /** The computer takes over an abandoned side. @param {Player} p */
  leave(p) { this.players.delete(p); if (!this.solo) { this.world.auto[p.side] = true; for (const u of this.world.of(p.side)) { u.leader = null; u.dodge = null; } } }

  /** @param {Player} p @param {ClientMessage} msg */
  receive(p, msg) {
    if (msg.t === 'cmd') this.world.command(p.side, msg.cmd);
    else if (msg.t === 'pause' && this.solo) this.paused = !!msg.on;
    else if (msg.t === 'scale' && this.solo) this.scale = msg.scale < 1 && msg.scale > 0 ? 0.25 : clamp(Math.round(msg.scale) || 1, 1, 4); // a quarter while a finger aims
  }

  /** Runs as many fixed steps as real time asks for. @param {number} seconds */
  advance(seconds) {
    if (!this.paused) {
      this.debt = Math.min(this.debt + seconds * this.scale, 0.5 * this.scale);
      while (this.debt >= TICK) { this.debt -= TICK; this.world.step(); this.tick++; if (this.scale < 1 || this.tick % SNAPSHOT_EVERY === 0) this.broadcast(); }
    } else this.broadcast();
  }

  broadcast() {
    this.judge();
    const box = this.world.outbox;
    this.world.outbox = { blue: [], red: [] };
    for (const p of this.players) p.send(this.snapshot(p, box[p.side]));
  }

  judge() {
    for (const side of /** @type {Side[]} */ (['blue', 'red'])) {
      if (this.result[side]) continue;
      const states = this.mission.goals[side].filter((g) => !g.optional).map((g) => g.check(this.world));
      if (!this.world.of(side).length || states.includes('failed')) this.result[side] = 'lose';
      else if (states.every((s) => s === 'done')) this.result[side] = 'win';
    }
  }

  /** @param {Player} p @param {import('../shared/types.js').GameEvent[]} events @returns {Snapshot} */
  snapshot(p, events) {
    const w = this.world, result = this.result[p.side];
    return {
      t: 'snap', time: w.time, paused: this.paused, scale: this.scale, events, result,
      units: w.of(p.side).map((u) => {
        const v = unitView(u);
        if (p.paths.get(u.id) !== u.pathV) { p.paths.set(u.id, u.pathV); v.path = u.path.filter((_, i, a) => i % 3 === 0 || i === a.length - 1); }
        return v;
      }),
      forts: w.forts(p.side).map(fortView),
      contacts: [...w.contacts[p.side].values()].map((c) => contactView(w, c)),
      weapons: w.weapons.flatMap((o) => {
        if (o.side === p.side || this.senses(p.side, o)) return weaponView(o, o.side === p.side);
        // Not in sight, but its ping was heard: the place that side believes in and nothing else.
        return o.flight?.heard ? { id: o.id, kind: o.kind, own: false, h: 0, y: 0, state: 'run', ...o.flight.heard } : [];
      }),
      objectives: this.mission.goals[p.side].map((g) => {
        const s = g.check(w); return { text: g.text, state: s === 'open' && g.keep && result === 'win' ? 'done' : s, zone: g.zone, left: g.limit && s === 'open' ? Math.max(0, Math.ceil(g.limit - w.time)) : undefined };
      }),
    };
  }

  /** @param {Side} side @param {Weapon} o */
  senses(side, o) {
    if (o.kind === 'buoy' || o.state === 'sleep') return false;
    return this.world.units.some((u) => u.side === side && notices(this.world, u, o));
  }
}

/** @param {Unit} u @returns {UnitView} */
function unitView(u) {
  return {
    id: u.id, cls: /** @type {ShipClass} */ (u.cls), name: u.name, x: u.x, z: u.z, h: u.h, v: u.v, depth: u.depth, depthOrder: u.depthOrder, hp: Math.max(0, u.hp / u.spec.hp),
    level: u.level, radar: u.radar, posture: u.posture, tubes: u.tubes, torpedoes: u.torpedoes, missiles: u.missiles, sams: u.sams, turrets: u.turrets.map((t) => t.target !== null), buoys: u.buoys,
    gunAt: u.gun ? { x: u.gun.x, z: u.gun.z } : null, pingIn: Math.max(0, u.cd.ping), heard: clamp(loudness(u) / 1.2, 0, 1),
    leader: u.leader, dodging: u.dodge !== null,
    crew: {
      attack: { level: u.crew.attack, on: u.duty.attack }, sonar: { level: u.crew.sonar, on: u.duty.sonar },
      dodge: { level: u.crew.dodge, on: u.duty.dodge }, follow: { level: u.crew.follow, on: u.leader !== null }, helo: { level: u.crew.helo, on: u.duty.helo },
    },
    helo: u.helo && { state: u.helo.lost ? 'lost' : u.helo.out ? 'out' : u.helo.wait > 0 ? 'deck' : 'ready', wait: u.helo.wait, stock: u.helo.stock, loaded: loaded(u.helo), fuel: u.helo.lost ? 0 : u.helo.out ? u.helo.out.left / u.helo.out.full : 1 - u.helo.wait / HELO.deck, id: u.helo.out?.id ?? null },
    tow: u.tow && { on: u.tow.on, out: u.tow.out },
  };
}

/** @param {Unit} u @returns {FortView} */
function fortView(u) {
  return { id: u.id, cls: /** @type {FortClass} */ (u.cls), name: u.name, x: u.x, z: u.z, h: u.h, hp: u.hp / u.spec.hp, left: u.spec.sams ? u.sams : u.spec.torpedoes ? u.torpedoes : null };
}

/** @param {Weapon} o @param {boolean} own @returns {WeaponView} */
function weaponView(o, own) {
  /** @type {WeaponView} */
  const v = { id: o.id, kind: o.kind, own, x: o.x, z: o.z, h: o.h, y: o.y, state: own || (o.kind !== 'torpedo' && o.kind !== 'helo') ? o.state : 'run' };
  if (o.light) v.light = true;
  if (o.flight) { v.dome = o.dome; v.fish = o.flight.fish; v.v = Math.hypot(o.flight.vx, o.flight.vz); if (own) { v.spot = o.flight.post; v.ship = o.from?.id; } }
  if (own) {
    v.fuel = o.left / o.full;
    if (o.cone) v.cone = o.cone;
    if (o.kind === 'torpedo') { v.mode = o.mode; v.path = (o.path ?? []).filter((_, i, a) => i % 3 === 0 || i === a.length - 1).slice(0, o.light ? 30 : 60); }
    if (o.kind === 'buoy') v.hears = o.hears;
  }
  return v;
}
