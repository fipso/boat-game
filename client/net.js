import { angleDiff, lerp } from '../shared/math.js';
/** @import { ClientMessage, Command, ContactView, FortView, GameEvent, ServerMessage, Snapshot, UnitView, Vec2, WeaponView, Welcome } from '../shared/types.js' */

/**
 * The client never talks to the simulation directly. It holds a transport, and it cannot
 * tell whether the server behind it is a worker in this tab or a machine across the world.
 *
 * @typedef {object} Transport
 * @property {(msg: ClientMessage) => void} send
 * @property {(handler: (msg: ServerMessage) => void) => void} listen
 * @property {() => void} close
 */

/** @param {string} mission @returns {Transport} */
export function localTransport(mission) {
  const worker = new Worker(new URL('../server/worker.js', import.meta.url), { type: 'module' });
  worker.postMessage({ t: 'host', mission });
  return {
    send: (msg) => worker.postMessage(msg),
    listen: (f) => { worker.onmessage = (e) => f(e.data); },
    close: () => worker.terminate(),
  };
}

/** @param {string} url @param {() => void} onClose @returns {Promise<Transport>} */
export function socketTransport(url, onClose) {
  return new Promise((ok, fail) => {
    const ws = new WebSocket(url);
    ws.onerror = () => fail(new Error(`No game server at ${url}`));
    ws.onopen = () => {
      ws.onclose = onClose;
      ok({ send: (msg) => ws.send(JSON.stringify(msg)), listen: (f) => { ws.onmessage = (e) => f(JSON.parse(e.data)); }, close: () => { ws.onclose = null; ws.close(); } });
    };
  });
}

/** Seconds of game time the picture runs behind the server, so there is always a next snapshot to blend to. */
const DELAY = 0.14;

/** Buffers snapshots and plays them back smoothly. */
export class Session {
  /** @param {Transport} transport */
  constructor(transport) {
    this.transport = transport;
    /** @type {Welcome | null} */
    this.welcome = null;
    /** @type {Snapshot[]} */
    this.buffer = [];
    /** @type {GameEvent[]} */
    this.pending = [];
    /** Remaining course per own unit. @type {Map<number, Vec2[]>} */
    this.paths = new Map();
    this.time = 0;
    /** Interpolated picture for this frame. */
    /** @type {UnitView[]} */
    this.units = [];
    /** @type {FortView[]} */
    this.forts = [];
    /** @type {ContactView[]} */
    this.contacts = [];
    /** @type {WeaponView[]} */
    this.weapons = [];
    /** Hears every order the player gives. @type {(cmd: Command) => void} */
    this.onOrder = () => {};
    /** Resolves once the match and its first snapshot are here. @type {Promise<Welcome>} */
    this.ready = new Promise((ok, fail) => transport.listen((msg) => {
      if (msg.t === 'full') fail(new Error('That room already has two players.'));
      else if (msg.t === 'welcome') this.welcome = msg;
      else if (msg.t === 'snap') { this.receive(msg); if (this.welcome) ok(this.welcome); }
    }));
    transport.send({ t: 'join' });
  }

  /** @returns {Snapshot | undefined} */
  get latest() { return this.buffer[this.buffer.length - 1]; }

  /** @param {Command} cmd */
  order(cmd) { this.transport.send({ t: 'cmd', cmd }); this.onOrder(cmd); }
  /** @param {boolean} on */
  pause(on) { this.transport.send({ t: 'pause', on }); }
  /** @param {number} scale */
  speed(scale) { this.transport.send({ t: 'scale', scale }); }

  /** @param {Snapshot} s */
  receive(s) {
    if (!this.buffer.length) this.time = s.time;
    for (const u of s.units) if (u.path) this.paths.set(u.id, u.path);
    this.buffer.push(s);
    if (this.buffer.length > 40) this.buffer.shift();
  }

  /** Advances playback and returns the events that happen in this frame. @param {number} dt @returns {GameEvent[]} */
  advance(dt) {
    const last = this.latest;
    if (!last) return [];
    // While paused, show the newest state so orders given then are visible at once.
    const target = last.paused ? last.time : last.time - DELAY * Math.max(last.scale, 0.5); // slowed down, snapshots are further apart
    if (!last.paused) this.time += dt * last.scale;
    if (Math.abs(target - this.time) > 1.2 * Math.max(last.scale, 1)) this.time = target;
    else this.time += (target - this.time) * Math.min(1, dt * 4);

    /** @type {GameEvent[]} */
    const events = [];
    let a = this.buffer[0], b = a;
    for (const s of this.buffer) { if (s.time <= this.time) { a = s; b = s; if (s.events.length) { events.push(...s.events); s.events = []; } } else { b = s; break; } }
    const k = b.time > a.time ? Math.min(1, Math.max(0, (this.time - a.time) / (b.time - a.time))) : 1;
    this.units = blend(a.units, b.units, k); this.forts = b.forts;
    this.contacts = blend(a.contacts, b.contacts, k);
    this.weapons = blend(a.weapons, b.weapons, k);
    return events;
  }
}

/**
 * @template {{ id: number | string, x: number, z: number, h: number }} T
 * @param {T[]} a @param {T[]} b @param {number} k @returns {T[]}
 */
function blend(a, b, k) {
  if (a === b) return b;
  const prev = new Map(a.map((o) => [o.id, o]));
  return b.map((o) => {
    const p = prev.get(o.id);
    if (!p) return o;
    /** @type {any} */
    const m = { ...o, x: lerp(p.x, o.x, k), z: lerp(p.z, o.z, k), h: p.h + angleDiff(p.h, o.h) * k };
    for (const f of ['depth', 'y', 'err', 'v', 'dome']) if (f in o) m[f] = lerp(/** @type {any} */ (p)[f], /** @type {any} */ (o)[f], k);
    return m;
  });
}
