import { BUOY, DEPTH_STOPS, DISPLAY_SCALE, FIX_ERROR, FORMATION, HELO, isFort, MISSILE_DEPTH, SAM, TORPEDO, turnRadius, UNITS } from '../shared/config.js';
import { bend, createNav, planCourse, searchPattern } from '../shared/course.js';
import { clamp, dist, headingTo } from '../shared/math.js';
/** @import { ContactView, FortView, SearchPattern, Station, TorpedoMode, UnitClass, UnitView, Vec2, WeaponView } from '../shared/types.js' */
/** @import { Session } from './net.js' */
/** @import { World3D } from './view/world3d.js' */
/** @import { Terrain } from '../shared/terrain.js' */

/** @typedef {'torpedo' | 'missile' | 'gun' | 'buoy' | 'helo'} Arm */
/** @typedef {{ unit: UnitView, path: Vec2[], end: Vec2 & { h: number } }} Plan */
/** Something the selected vessels can do about an enemy. `why` says what is missing, and is empty when it can be done now. @typedef {{ id: Arm | 'crew', unit: UnitView, why: string }} Answer */
/** The two places where a finger holds a torpedo's course. @typedef {'end' | 'bend'} Grip */

/** How fast time runs while a finger lays out a torpedo's course. */
const SLOW = 0.25;

/** What the player has selected and is about to do. Input writes it; the overlay and HUD read it. */
export class Game {
  /** @param {Session} session @param {World3D} view @param {Terrain} terrain */
  constructor(session, view, terrain) {
    this.session = session; this.view = view; this.terrain = terrain;
    this.nav = createNav(terrain);
    /** Selected vessels, first one leads. @type {number[]} */
    this.selected = [];
    /** Selected torpedo. @type {number | null} */
    this.fish = null;
    /** @type {Arm | null} */
    this.arm = null;
    /** @type {TorpedoMode} */
    this.mode = 'search';
    /** @type {SearchPattern} */
    this.pattern = 'snake';
    /** Missiles per order, by vessel. One until the player asks for more. @type {Map<number, number>} */
    this.salvos = new Map();
    this.mouse = { x: 0, y: 0, over: false };
    /** Point pressed while aiming a torpedo; dragging from it bends the path. @type {Vec2 | null} */
    this.pinned = null;
    /** Order being dragged out with the right button. @type {{ to: Vec2, h: number | null, queue: boolean } | null} */
    this.moving = null;
    /** @type {Plan[]} */
    this.plans = [];
    /** Depth being dragged on a submarine. @type {{ id: number, depth: number } | null} */
    this.diving = null;
    /** @type {{ x0: number, y0: number, x1: number, y1: number } | null} */
    this.box = null;
    /** Active sonar on screen. `ears` are the listeners that only know roughly where it came from. @type {{ x: number, z: number, r: number, ears?: Vec2[], t: number }[]} */
    this.pings = [];
    this.menu = true;
    /** Screen height the control panel covers, in pixels. */
    this.panel = 0;

    /** Whether a finger was the last thing on the screen, and not the mouse. */
    this.touch = false;
    /** Enemy with the wheel of weapons around it. @type {string | null} */
    this.target = null;
    /** Torpedo course laid out by touch. Its middle is pulled off the straight line by shares of its length. @type {{ unit: number, end: Vec2, along: number, across: number } | null} */
    this.aimed = null;
    /** The handle under the finger. @type {Grip | null} */
    this.grip = null;
    /** Speed to go back to after aiming. @type {number | null} */
    this.rate = null;
    /** Parts of the screen that lie under the thumb plates. @type {{ x0: number, y0: number, x1: number, y1: number }[]} */
    this.plates = [];
    /** How small a vessel may be drawn before a symbol stands in for it, compared to a desktop. Phones are held closer and have finer screens. */
    this.fine = 1;
    /** Edges of the screen the wheel keeps clear of. */
    this.room = { l: 0, t: 0, r: 0, b: 0 };
  }

  get units() { return this.session.units; }
  /** @returns {UnitView[]} */
  get picked() { return this.selected.map((id) => this.units.find((u) => u.id === id)).filter((u) => u !== undefined); }
  /** @returns {UnitView | undefined} */
  get lead() { return this.picked[0]; }
  /** Selected vessels that take helm orders. One that follows another selected vessel gets them through its leader. */
  get helms() { return this.picked.filter((u) => u.leader === null || !this.selected.includes(u.leader)); }

  /** @param {number[]} ids @param {boolean} [add] */
  select(ids, add = false) {
    this.fish = null;
    this.selected = add ? [...new Set([...this.selected, ...ids])] : ids;
    if (this.arm && !this.shooter()) this.disarm();
  }
  /** Drops anything that no longer exists. */
  prune() {
    this.selected = this.selected.filter((id) => this.units.some((u) => u.id === id));
    if (this.fish !== null && !this.session.weapons.some((w) => w.id === this.fish)) this.fish = null;
    if (this.arm === 'helo') { const u = this.shooter(); if (!u || !this.flies(u)) this.disarm(); }
    if (this.aimed && !this.shooter('torpedo')) this.disarm();
    if (this.target !== null && !this.foe) this.target = null;
    if (!this.selected.length && this.fish === null && this.units.length && !this.menu) this.selected = [this.units[0].id];
  }

  /** @param {UnitView} u @param {Arm} arm */
  carries(u, arm) { const s = UNITS[u.cls]; return arm === 'torpedo' ? s.tubes > 0 : arm === 'missile' ? s.missiles > 0 : arm === 'gun' ? s.gun > 0 : arm === 'helo' ? !!s.pad : s.buoys > 0; }
  /** The selected vessel that will fire. @param {Arm | null} [arm] @returns {UnitView | undefined} */
  shooter(arm = this.arm) {
    if (!arm) return undefined;
    if (arm === 'torpedo' && this.aimed) { const id = this.aimed.unit; return this.units.find((u) => u.id === id); }
    const can = this.picked.filter((u) => this.carries(u, arm));
    return can.find((u) => (arm === 'torpedo' ? u.tubes.some((t) => t >= 1) : arm === 'missile' ? u.missiles > 0 : arm === 'buoy' ? u.buoys > 0 : arm === 'helo' ? this.flies(u) : true)) ?? can[0];
  }
  /** Whether its helicopter can be sent somewhere now. @param {UnitView} u */
  flies(u) { return u.helo?.state === 'ready' || u.helo?.state === 'out'; }
  /** @param {Arm} arm */
  toggleArm(arm) {
    if (this.arm === arm) return this.disarm();
    if (!this.shooter(arm)) { const u = this.units.find((o) => this.carries(o, arm)); if (!u) return; this.select([u.id]); }
    if (arm === 'helo') { const u = this.shooter(arm); if (!u || !this.flies(u)) return; }
    this.disarm(); this.arm = arm; this.fish = null; this.target = null;
    if (arm === 'torpedo' && this.touch) this.layOut();
  }
  disarm() { this.arm = null; this.pinned = null; this.aimed = null; this.grip = null; this.speedUp(); }
  cycleMode() { this.mode = this.mode === 'direct' ? 'search' : this.mode === 'search' ? 'wait' : 'direct'; }
  cyclePattern() { this.pattern = this.pattern === 'snake' ? 'circle' : this.pattern === 'circle' ? 'spiral' : 'snake'; }

  /** Missiles the next order sends, never more than are left. @param {UnitView} u */
  salvo(u) { return Math.min(this.salvos.get(u.id) ?? 1, u.missiles); }
  /** Changes how many missiles an order sends, for every selected vessel that has some. @param {number} by */
  changeSalvo(by) {
    const u = this.picked.find((o) => o.missiles); if (!u) return; const n = clamp(this.salvo(u) + by, 1, u.missiles);
    for (const o of this.picked) if (o.missiles) this.salvos.set(o.id, n);
  }
  /** @param {UnitView} u @param {Vec2} p @param {ContactView} [c] */
  fireMissiles(u, p, c) { this.session.order({ type: 'missile', unit: u.id, x: p.x, z: p.z, contact: c?.id ?? null, count: this.salvo(u) }); }

  /** @param {UnitView} u @param {Arm} arm */
  range(u, arm) { const s = UNITS[u.cls]; return arm === 'torpedo' ? TORPEDO.range : arm === 'missile' ? s.missileRange : arm === 'gun' ? s.gun : arm === 'helo' ? HELO.range : BUOY.range; }

  // ---- hit tests in screen space. `slack` is how many pixels further than the mouse a blunt finger reaches.

  /** Pixels from the cursor to a hull, 0 anywhere on it. @param {UnitView | ContactView} o @param {UnitClass} cls @param {number} y height @param {number} sx @param {number} sy */
  toHull(o, cls, y, sx, sy) {
    const v = this.view, L = UNITS[cls].length / 2, c = Math.cos(o.h) * L, s = Math.sin(o.h) * L, a = v.project(o.x - c, y, o.z - s), b = v.project(o.x + c, y, o.z + s), dx = b.x - a.x, dy = b.y - a.y;
    const k = clamp(((sx - a.x) * dx + (sy - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    return Math.max(0, Math.hypot(a.x + dx * k - sx, a.y + dy * k - sy) - (UNITS[cls].beam / 2 / v.cam.H) * v.height);
  }
  /** @param {number} x @param {number} y @param {number} [slack] @returns {UnitView | undefined} */
  unitAt(x, y, slack = 0) {
    let best, bd = 20 + slack;
    for (const u of this.units) {
      const sub = UNITS[u.cls].sub, top = this.view.project(u.x, 0, u.z);
      // A ship is as tall as its deckhouse. A submarine can also be picked by its mark on the surface.
      for (const d of sub ? [this.toHull(u, u.cls, -u.depth, x, y), Math.hypot(top.x - x, top.y - y)] : [this.toHull(u, u.cls, 0, x, y), this.toHull(u, u.cls, 12, x, y)]) if (d < bd) { bd = d; best = u; }
    }
    return best;
  }
  /** Height something is drawn at: forts stand on their hill. @param {{ x: number, z: number, cls: UnitClass | null }} o */
  footing(o) { return o.cls && isFort(o.cls) ? Math.max(0, this.terrain.height(o.x, o.z)) : 0; }
  /** Own fort under the cursor. @param {number} x @param {number} y @returns {FortView | undefined} */
  fortAt(x, y) {
    const reach = Math.max(18, (UNITS.battery.length / this.view.cam.H) * this.view.height * 0.5);
    return this.session.forts.find((f) => { const p = this.view.project(f.x, this.footing(f), f.z); return Math.hypot(p.x - x, p.y - y) < reach; });
  }
  /** @param {number} x @param {number} y @param {number} [slack] @returns {ContactView | undefined} */
  contactAt(x, y, slack = 0) {
    let best, bd = 26 + slack;
    for (const c of this.session.contacts) { const p = this.view.project(c.x, this.footing(c), c.z), d = Math.min(Math.hypot(p.x - x, p.y - y), c.cls && this.isFixed(c) && !isFort(c.cls) ? this.toHull(c, c.cls, -c.depth, x, y) + 6 : Infinity); if (d < bd) { bd = d; best = c; } }
    return best;
  }
  /** @param {number} x @param {number} y @param {number} [slack] @returns {WeaponView | undefined} */
  fishAt(x, y, slack = 0) {
    return this.session.weapons.find((w) => { if (!w.own || w.kind !== 'torpedo') return false; const p = this.view.project(w.x, w.y, w.z); return Math.hypot(p.x - x, p.y - y) < 18 + slack; });
  }

  /** Own helicopter in the air under the cursor. @param {number} x @param {number} y @param {number} [slack] @returns {WeaponView | undefined} */
  heloAt(x, y, slack = 0) {
    const reach = Math.max(16, (8 / this.view.cam.H) * this.view.height) + slack;
    return this.session.weapons.find((w) => { if (!w.own || w.kind !== 'helo' || w.state === 'rise' || w.state === 'land') return false; const p = this.view.project(w.x, w.y, w.z); return Math.hypot(p.x - x, p.y - y) < reach; });
  }
  /** Too shallow for the helicopter's sonar. @param {Vec2} p */
  shallow(p) { return this.terrain.height(p.x, p.z) > -37; }
  /** Whether an enemy you know of could shoot the helicopter down there. @param {Vec2} p */
  exposed(p) { return this.session.contacts.some((c) => c.cls && UNITS[c.cls].sams > 0 && dist(c, p) < (UNITS[c.cls].reach ?? SAM.range)); }

  // ---- planning

  /** Destination per vessel, keeping the group's shape. @param {Vec2} to @param {number | null} h @returns {{ unit: UnitView, to: Vec2 }[]} */
  formation(to, h) {
    const g = this.helms; if (!g.length) return [];
    const dir = h ?? headingTo(g[0], to);
    return g.map((unit, i) => { const [f, s] = FORMATION[i % FORMATION.length]; return { unit, to: { x: to.x + Math.cos(dir) * f - Math.sin(dir) * s, z: to.z + Math.sin(dir) * f + Math.cos(dir) * s } }; });
  }
  /** Recomputes the preview while the right button is held. */
  plan() {
    const m = this.moving; if (!m) { this.plans = []; return; }
    this.plans = this.formation(m.to, m.h).map(({ unit, to }) => {
      const route = m.queue ? this.session.paths.get(unit.id) : undefined, last = route && route.length > 1 ? route[route.length - 1] : null;
      const from = last && route ? { ...last, h: headingTo(route[route.length - 2], last) } : unit;
      return { unit, ...planCourse(this.nav, from, to, turnRadius(UNITS[unit.cls], unit.tow), m.h) };
    });
  }
  commitMove() {
    const m = this.moving; if (!m) return;
    for (const { unit, to } of this.formation(m.to, m.h)) {
      this.session.order({ type: 'move', unit: unit.id, x: to.x, z: to.z, h: m.h, queue: m.queue });
      const p = this.plans.find((o) => o.unit.id === unit.id); if (p) this.session.paths.set(unit.id, (m.queue ? this.session.paths.get(unit.id) ?? [] : []).concat(p.path.filter((_, i) => i % 3 === 0)));
    }
    this.moving = null; this.plans = [];
  }

  /** Path of the torpedo being aimed: a curve to the pinned point, then what its mode does there. */
  torpedoPlan() {
    const u = this.shooter('torpedo'); if (!u) return null;
    const laid = this.aimed, cur = laid ? laid.end : this.view.ground(this.mouse.x, this.mouse.y), end = laid ? laid.end : this.pinned ?? cur, mid = { x: (u.x + end.x) / 2, z: (u.z + end.z) / 2 };
    const pull = laid ? this.sag(u) : this.pinned ? { x: cur.x - end.x, z: cur.z - end.z } : { x: 0, z: 0 }, k = laid ? 2 : 1.7;
    const path = bend(u, end, { x: mid.x + pull.x * k, z: mid.z + pull.z * k }), n = path.length, h = headingTo(path[n - 2], path[n - 1]);
    let length = 0; for (let i = 1; i < n; i++) length += dist(path[i - 1], path[i]);
    return { unit: u, path, end: path[n - 1], h, length, after: this.mode === 'search' ? searchPattern(path[n - 1], h, this.pattern) : [] };
  }

  /** Fires the armed weapon at a screen position. @param {number} x @param {number} y @param {boolean} keep */
  fire(x, y, keep) {
    const u = this.shooter(), c = this.contactAt(x, y), p = c ?? this.view.ground(x, y); if (!u || !this.arm) return;
    if (this.arm === 'torpedo') { const t = this.torpedoPlan(); if (t) this.session.order({ type: 'torpedo', unit: t.unit.id, path: t.path, mode: this.mode, pattern: this.pattern }); }
    else if (this.arm === 'missile') this.fireMissiles(u, p, c);
    else if (this.arm === 'gun') this.session.order({ type: 'gun', unit: u.id, x: p.x, z: p.z, contact: c?.id ?? null });
    else if (this.arm === 'helo') { if (dist(u, p) > HELO.range || this.shallow(p)) return; this.session.order({ type: 'helo', unit: u.id, x: p.x, z: p.z }); }
    else this.session.order({ type: 'buoy', unit: u.id, x: p.x, z: p.z });
    // With a finger every shot is armed on its own, or the next tap on the sea would fire another one.
    this.pinned = null; if (!keep && ((this.arm !== 'buoy' && this.arm !== 'missile') || this.touch)) this.disarm();
  }

  /** Where a torpedo fired now would meet a contact. @param {UnitView} u @param {ContactView} c @returns {Vec2} */
  meet(u, c) { const T = (dist(u, c) / TORPEDO.speed) * 0.75; return { x: c.x + Math.cos(c.h) * c.v * T, z: c.z + Math.sin(c.h) * c.v * T }; }

  /** Right click on an enemy: every selected vessel uses the weapon that suits the target. @param {ContactView} c */
  attack(c) {
    for (const u of this.picked) {
      const s = UNITS[u.cls], d = dist(u, c), aim = this.meet(u, c);
      // Beyond a quick torpedo shot the helicopter goes, and the ship stays out of it.
      if (c.domain === 'sub' && this.flies(u) && u.helo?.loaded && d > 2200 && d < HELO.range && !this.shallow(c)) this.session.order({ type: 'helo', unit: u.id, x: c.x, z: c.z });
      else if (c.domain !== 'sub' && s.gun && d < s.gun && c.err < 300) this.session.order({ type: 'gun', unit: u.id, x: c.x, z: c.z, contact: c.id });
      else if (c.domain !== 'sub' && u.missiles && d < s.missileRange && (!s.sub || u.depth <= MISSILE_DEPTH)) this.fireMissiles(u, c, c);
      else if (u.torpedoes && c.domain !== 'land') this.session.order({ type: 'torpedo', unit: u.id, path: bend(u, { x: u.x + (aim.x - u.x) * 0.85, z: u.z + (aim.z - u.z) * 0.85 }, { x: (u.x + aim.x) / 2, z: (u.z + aim.z) / 2 }), mode: 'search', pattern: 'snake' });
    }
  }

  // ---- touch: the wheel around an enemy

  /** The enemy the wheel is open around. */
  get foe() { return this.target === null ? undefined : this.session.contacts.find((c) => c.id === this.target); }

  /** Middle of the wheel on the screen and the distance to its buttons. It lies on its enemy, unless it would hang over an edge there. */
  hub() {
    const c = this.foe; if (!c) return null; const v = this.view, p = v.project(c.x, this.footing(c), c.z), e = this.room, r = this.answers(c).length > 5 ? 96 : 82, w = r + 42, h = r + 30;
    return { r, x: clamp(p.x, e.l + w, Math.max(e.l + w, v.width - e.r - w)), y: clamp(p.y, e.t + h, Math.max(e.t + h, v.height - e.b - h)) };
  }

  /** What keeps a vessel from using a weapon on a contact now. Empty when nothing does. @param {UnitView} u @param {Arm} arm @param {ContactView} c */
  hitch(u, arm, c) {
    const short = dist(u, c) - this.range(u, arm);
    if (arm === 'torpedo' ? !u.torpedoes : arm === 'missile' ? !u.missiles : arm === 'buoy' && !u.buoys) return 'None left';
    if (arm === 'helo') { if (u.helo?.state === 'lost') return 'Lost'; if (!this.flies(u)) return `Ready in ${Math.ceil(u.helo?.wait ?? 0)} s`; if (this.shallow(c)) return 'Too shallow'; }
    if (arm === 'missile' && UNITS[u.cls].sub && u.depth > MISSILE_DEPTH) return 'Too deep';
    if (arm === 'gun' && c.err >= 300) return 'Too vague';
    if (short > 0) return `${Math.ceil((short * DISPLAY_SCALE) / 1000)} km short`;
    if (arm === 'torpedo' && !u.tubes.some((t) => t >= 1)) return `Loading ${Math.max(1, Math.ceil((1 - Math.max(...u.tubes)) * TORPEDO.reload))} s`;
    return '';
  }
  /** Everything the selected vessels carry that works against this kind of contact, each from the vessel that is best placed. @param {ContactView} c @returns {Answer[]} */
  answers(c) {
    const wet = c.domain === 'sub', unsure = c.domain === null, arms = /** @type {Arm[]} */ (['missile', 'torpedo', 'gun', 'helo', 'buoy']).filter((a) => (a === 'missile' || a === 'gun' ? !wet : a === 'torpedo' ? c.domain !== 'land' : wet || unsure));
    /** @type {Answer[]} */
    const out = arms.flatMap((id) => this.picked.filter((u) => this.carries(u, id)).map((unit) => ({ id, unit, why: this.hitch(unit, id, c) })).sort((a, b) => Number(!!a.why) - Number(!!b.why) || dist(a.unit, c) - dist(b.unit, c)).slice(0, 1));
    const crew = this.picked.find((u) => u.crew.attack.level > 0); if (crew) out.push({ id: 'crew', unit: crew, why: '' });
    return out;
  }
  /** Does one of them. Handing the contact to the crews leaves the wheel open, everything else closes it. @param {Answer} a @param {ContactView} c */
  reply(a, c) {
    if (a.why) return;
    if (a.id === 'crew') { this.delegate('attack'); return; }
    this.disarm(); this.target = null;
    if (a.id === 'missile') this.fireMissiles(a.unit, c, c);
    else if (a.id === 'torpedo') { this.arm = 'torpedo'; this.fish = null; this.layOut(c, a.unit); }
    else if (a.id === 'gun') this.session.order({ type: 'gun', unit: a.unit.id, x: c.x, z: c.z, contact: c.id });
    else this.session.order({ type: a.id, unit: a.unit.id, x: c.x, z: c.z });
  }

  // ---- touch: a torpedo's course with two handles

  /** Lays out a course to drag into shape: to a contact, or else to the nearest one in view, or else straight ahead. @param {ContactView} [c] @param {UnitView} [u] */
  layOut(c, u = this.shooter('torpedo')) {
    if (!u) return; const v = this.view, seen = (/** @type {Vec2} */ p) => { const s = v.project(p.x, 0, p.z); return s.x > 0 && s.x < v.width && s.y > 0 && s.y < v.height; };
    c ??= this.session.contacts.filter((o) => o.domain !== 'land' && dist(o, u) < TORPEDO.range && seen(o)).sort((a, b) => dist(a, u) - dist(b, u))[0];
    const aim = c && this.meet(u, c), far = Math.min(v.cam.H * 0.35, TORPEDO.range * 0.8), end = aim ? { x: u.x + (aim.x - u.x) * 0.85, z: u.z + (aim.z - u.z) * 0.85 } : { x: u.x + Math.cos(u.h) * far, z: u.z + Math.sin(u.h) * far };
    this.aimed = { unit: u.id, end, along: 0, across: 0 }; this.slowDown();
  }
  /** How far the middle of the laid out course is off the straight line. @param {Vec2} u */
  sag(u) { const a = this.aimed; if (!a) return { x: 0, z: 0 }; const dx = a.end.x - u.x, dz = a.end.z - u.z; return { x: dx * a.along - dz * a.across, z: dz * a.along + dx * a.across }; }
  /** Where the handles are on the sea. @returns {Record<Grip, Vec2> | null} */
  grips() { const a = this.aimed, u = a && this.shooter('torpedo'); if (!a || !u) return null; const s = this.sag(u); return { end: a.end, bend: { x: (u.x + a.end.x) / 2 + s.x, z: (u.z + a.end.z) / 2 + s.z } }; }
  /** @param {number} x @param {number} y @returns {{ id: Grip, x: number, y: number } | null} */
  gripAt(x, y) {
    const g = this.grips(); if (!g) return null;
    const all = /** @type {Grip[]} */ (['end', 'bend']).map((id) => ({ id, ...this.view.project(g[id].x, 0, g[id].z) })), near = (/** @type {{ x: number, y: number }} */ p) => Math.hypot(p.x - x, p.y - y);
    const best = near(all[0]) <= near(all[1]) ? all[0] : all[1]; return near(best) < 38 ? best : null;
  }
  /** Drags a handle to a place on the sea. @param {Vec2} p */
  dragGrip(p) {
    const a = this.aimed, u = a && this.shooter('torpedo'); if (!a || !u) return;
    if (this.grip === 'end') { if (dist(u, p) > 60) a.end = p; return; }
    const dx = a.end.x - u.x, dz = a.end.z - u.z, L = dx * dx + dz * dz || 1, ox = p.x - (u.x + a.end.x) / 2, oz = p.z - (u.z + a.end.z) / 2;
    a.along = clamp((ox * dx + oz * dz) / L, -0.45, 0.45); a.across = clamp((oz * dx - ox * dz) / L, -1, 1);
  }
  /** Fires along the laid out course. */
  launch() { const t = this.aimed && this.torpedoPlan(); if (!t || !t.unit.tubes.some((n) => n >= 1)) return; this.session.order({ type: 'torpedo', unit: t.unit.id, path: t.path, mode: this.mode, pattern: this.pattern }); this.disarm(); }

  /** Slows the campaign down while a finger aims. Online the clock belongs to both players. */
  slowDown() { const s = this.session; if (this.rate !== null || !s.welcome?.canPause) return; this.rate = Math.max(1, s.latest?.scale ?? 1); s.speed(SLOW); }
  speedUp() { if (this.rate === null) return; this.session.speed(this.rate); this.rate = null; }

  // ---- crew

  /** Hands a job to the crews, or takes it back once all of them have it. @param {Station} station @param {UnitView[]} [units] */
  delegate(station, units = this.picked) {
    // Several vessels form up on the first. One alone joins whoever sails on their own.
    const first = station === 'follow' && units.length > 1 ? units[0] : null, able = units.filter((u) => u !== first && u.crew[station].level > 0), on = !able.every((u) => u.crew[station].on);
    for (const u of able) this.session.order({ type: 'crew', unit: u.id, station, on, leader: first?.id });
  }
  /** How crews start on a phone, where giving orders takes longer: everyone dodges, and whoever lies near the first vessel follows it. @param {UnitView[]} units */
  muster(units) {
    for (const u of units) if (u.crew.dodge.level && !u.crew.dodge.on) this.session.order({ type: 'crew', unit: u.id, station: 'dodge', on: true });
    const near = units.filter((u) => dist(u, units[0]) < 800); if (near.length > 1 && near.every((u) => u.leader === null)) this.delegate('follow', near);
  }
  /** Sends the selected vessels after another one. @param {UnitView} lead */
  followTo(lead) { for (const u of this.picked) if (u !== lead) this.session.order({ type: 'crew', unit: u.id, station: 'follow', on: true, leader: lead.id }); }

  /** Streams the towed sonar of the selected vessels, or hauls it in. @param {UnitView[]} [units] */
  toggleTow(units = this.picked) { const able = units.filter((u) => u.tow), on = !able.every((u) => u.tow?.on); for (const u of able) this.session.order({ type: 'tow', unit: u.id, on }); }
  /** Calls the helicopters of the selected vessels back. */
  recall() { for (const u of this.picked) if (u.helo?.state === 'out') this.session.order({ type: 'recall', unit: u.id }); }

  // ---- diving

  /** Pixels per metre on the depth line. True to the camera up close, never too short to use, and on a phone short enough to reach the bottom. */
  get depthScale() { const a = this.view.project(this.view.cam.x, 0, this.view.cam.z), b = this.view.project(this.view.cam.x, -100, this.view.cam.z); return Math.max((b.y - a.y) / 100, this.touch ? Math.min(0.72, this.view.height / 760) : 0.72); }
  /** Deepest the submarine can go where it is now. @param {UnitView} u */
  floor(u) { return clamp(-this.terrain.height(u.x, u.z) - 12, 0, UNITS[u.cls].maxDepth); }
  /** @param {UnitView} u @param {number} y screen position of the cursor */
  diveTo(u, y) {
    const top = this.view.project(u.x, 0, u.z).y, k = this.depthScale; let d = clamp((y - top) / k, 0, this.floor(u));
    const snap = DEPTH_STOPS.find((s) => Math.abs(s.depth - d) * k < 9); if (snap && snap.depth <= this.floor(u)) d = snap.depth;
    this.diving = { id: u.id, depth: d };
  }
  /** Sends the submarine to the depth it was dragged to, and the other selected ones with it. */
  commitDive() {
    if (!this.diving) return; const { id, depth } = this.diving, group = this.selected.includes(id) ? this.picked.filter((u) => UNITS[u.cls].sub).map((u) => u.id) : [id];
    for (const unit of group) this.session.order({ type: 'depth', unit, depth }); this.diving = null;
  }

  /** @param {ContactView} c */
  isFixed(c) { return c.err <= FIX_ERROR + 15; }
}

