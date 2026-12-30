import { BUOY, DEPTH_STOPS, DISPLAY_SCALE, HELO, isFort, LIGHT_TORPEDO, THERMAL_LAYER, TORPEDO, TOW, UNITS, km } from '../shared/config.js';
import { bearing, clamp, dist, headingTo, lerp, smoothstep, TAU } from '../shared/math.js';
import { aside, covered } from './hud/thumbs.js';
import { RadarCache } from './radar.js';
import { outline } from './view/models.js';
/** @import { ContactView, FortClass, UnitClass, UnitView, Vec2, WeaponView, Zone } from '../shared/types.js' */
/** @import { Game } from './game.js' */

const WHITE = '#ffffff', RED = '#ff7a5c', FRAME = 13;
/** What the ring around a fort means. @type {Record<FortClass, string>} */
const COVER = { flak: 'Anti-air guns', samSite: 'Air cover', battery: 'Artillery', torpedoPost: 'Shore torpedoes' };
/** What an own helicopter is doing. @type {Record<string, string>} */
export const SORTIE = { rise: 'Taking off', go: 'On its way', dip: 'Searching', haul: 'Raising sonar', strike: 'Attacking', home: 'Coming back', land: 'Landing' };
const pad3 = (/** @type {number} */ n) => String(n).padStart(3, '0');

/** Hairline graphics on the glass: courses, ranges, contacts, depth lines and the chart frame. */
export class Overlay {
  /** @param {HTMLCanvasElement} canvas @param {Game} game */
  constructor(canvas, game) {
    this.canvas = canvas; this.game = game; this.c = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d')); this.t = 0;
    /** @type {Partial<Record<UnitClass, [number, number][]>>} */
    this.outlines = {};
    /** Name labels already placed this frame. @type {{ x: number, y: number }[]} */
    this.labels = [];
    /** Screen points of the path just traced, until it is stroked. @type {{ x: number, y: number }[] | null} */
    this.line = null;
    /** Where vessels with a towed sonar have been, newest first. The cable lies along it. @type {Map<number, Vec2[]>} */
    this.trails = new Map();
    this.sight = new RadarCache(game.terrain);
    this.hatch = this.makeHatch(WHITE); this.hatchRed = this.makeHatch(RED);
  }
  /** @param {string} color */
  makeHatch(color) {
    const h = document.createElement('canvas'); h.width = h.height = 7; const x = /** @type {CanvasRenderingContext2D} */ (h.getContext('2d'));
    x.strokeStyle = color; x.globalAlpha = 0.5; x.beginPath(); x.moveTo(-1, 8); x.lineTo(8, -1); x.moveTo(-1, 1); x.lineTo(1, -1); x.moveTo(6, 8); x.lineTo(8, 6); x.stroke();
    return /** @type {CanvasPattern} */ (this.c.createPattern(h, 'repeat'));
  }
  /** @param {number} w @param {number} h */
  resize(w, h) { const d = Math.min(devicePixelRatio || 1, 2); this.canvas.width = w * d; this.canvas.height = h * d; this.d = d; this.w = w; this.h = h; }

  // ---- primitives

  /** @param {string} s @param {number} x @param {number} y @param {{ color?: string, align?: CanvasTextAlign, alpha?: number, size?: number, bold?: boolean }} [o] */
  text(s, x, y, { color = WHITE, align = 'left', alpha = 1, size = 12, bold = false } = {}) {
    const c = this.c; c.save(); c.globalAlpha *= alpha; c.font = `${bold ? 700 : 400} ${size}px B612, sans-serif`; c.textAlign = align; c.fillStyle = color; c.shadowColor = 'rgba(3,30,48,.7)'; c.shadowBlur = 4; c.fillText(s, x, y); c.restore();
  }
  /** @param {number} x @param {number} y @param {number} z */
  at(x, y, z) { return this.game.view.project(x, y, z); }
  /** Starts a path through points on the sea. The next `stroke` draws only what of it is on screen. @param {Vec2[]} pts @param {number} [y] */
  trace(pts, y = 0) {
    const c = this.c, v = this.game.view, near = v.reach * 0.05;
    /** @type {{ x: number, y: number }[]} */
    const s = [];
    // Lines are cut where they pass behind the camera, or they would run at a wrong angle. The cut is far below the screen.
    pts.forEach((p, i) => {
      const a = v.ahead(p.z), q = pts[i - 1], b = q ? v.ahead(q.z) : a;
      if (q && a < near !== b < near) { const k = (near - b) / (a - b); s.push(this.at(q.x + (p.x - q.x) * k, y, q.z + (p.z - q.z) * k)); }
      if (a >= near) s.push(this.at(p.x, y, p.z));
    });
    c.beginPath(); s.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); this.line = s;
  }
  /**
   * Swaps the path for the pieces of a line that cross the screen. Zoomed in, a course or a range ring
   * runs for hundreds of thousands of pixels, and dashing all of it costs whole frames.
   * Each piece starts where the dash pattern starts again, so dashes don't crawl while the view moves.
   * @param {{ x: number, y: number }[]} s screen points @param {number[]} dash
   */
  clip(s, dash) {
    const m = 24, x0 = -m, y0 = -m, x1 = (this.w ?? 0) + m, y1 = (this.h ?? 0) + m;
    if (s.every((p) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1)) return;
    const c = this.c, period = dash.reduce((a, b) => a + b, 0) * (dash.length % 2 ? 2 : 1); let along = 0, open = false;
    c.beginPath();
    for (let i = 1; i < s.length; i++) {
      const a = s[i - 1], b = s[i], dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy); if (!(len < Infinity)) { open = false; continue; } if (!(len > 0)) continue;
      // Liang-Barsky: the part of the segment inside the box is t0..t1.
      let t0 = 0, t1 = 1;
      const keep = (/** @type {number} */ p, /** @type {number} */ q) => { if (p === 0) return q >= 0; const r = q / p; if (p < 0) { if (r > t1) return false; t0 = Math.max(t0, r); } else { if (r < t0) return false; t1 = Math.min(t1, r); } return true; };
      if (keep(-dx, a.x - x0) && keep(dx, x1 - a.x) && keep(-dy, a.y - y0) && keep(dy, y1 - a.y)) {
        if (!open || t0 > 0) { const k = t0 - (period ? (along + t0 * len) % period : 0) / len; c.moveTo(a.x + dx * k, a.y + dy * k); } // back off the screen to where a dash begins
        c.lineTo(a.x + dx * t1, a.y + dy * t1); open = t1 >= 1;
      } else open = false;
      along += len;
    }
  }
  /** Circle or ellipse lying on the sea. @param {number} x @param {number} z @param {number} r @param {number} [ratio] @param {number} [axis] */
  ring(x, z, r, ratio = 1, axis = 0) {
    const n = 72; this.trace(Array.from({ length: n + 1 }, (_, i) => { const a = (i / n) * TAU, u = Math.cos(a) * r, v = Math.sin(a) * r * ratio; return { x: x + u * Math.cos(axis) - v * Math.sin(axis), z: z + u * Math.sin(axis) + v * Math.cos(axis) }; }));
  }
  /** @param {string} color @param {number} width @param {number} alpha @param {number[]} [dash] */
  stroke(color, width, alpha, dash = []) { const c = this.c; if (this.line) this.clip(this.line, dash); this.line = null; c.save(); c.strokeStyle = color; c.lineWidth = width; c.globalAlpha *= alpha; c.setLineDash(dash); c.stroke(); c.restore(); }
  /** Hull seen from above. @param {UnitClass} cls @param {number} x @param {number} z @param {number} h @param {number} [y] @param {number} [gap] Clearance around the hull */
  hullPath(cls, x, z, h, y = 0, gap = 0) {
    const o = (this.outlines[cls] ??= outline(cls)); this.trace([...o, o[0]].map(([p, q]) => { const a = p + Math.sign(p) * gap, b = q + Math.sign(q) * gap; return { x: x + Math.cos(h) * a - Math.sin(h) * b, z: z + Math.sin(h) * a + Math.cos(h) * b }; }), y);
  }
  /** Symbol used once a vessel is too small to see. @param {{ x: number, y: number }} s @param {number} h @param {string} color @param {boolean} hollow @param {number} [k] */
  glyph(s, h, color, hollow, k = 1) {
    const c = this.c; c.save(); c.translate(s.x, s.y); c.rotate(h); c.scale(k, k); c.beginPath(); c.moveTo(11, 0); c.lineTo(3, -4.2); c.lineTo(-8, -4.2); c.lineTo(-8, 4.2); c.lineTo(3, 4.2); c.closePath(); c.shadowColor = 'rgba(3,30,48,.6)'; c.shadowBlur = 4;
    if (hollow) { c.strokeStyle = color; c.lineWidth = 1.6 / k; c.stroke(); } else { c.fillStyle = color; c.fill(); }
    c.restore();
  }

  // ---- frame

  /** @param {number} time @param {number} dt */
  draw(time, dt) {
    const c = this.c, g = this.game; this.t += dt; c.setTransform(this.d ?? 1, 0, 0, this.d ?? 1, 0, 0); c.clearRect(0, 0, this.canvas.width, this.canvas.height); c.lineJoin = 'round';
    this.frame();
    if (g.menu) return;
    this.radar(); this.pings(dt);
    for (const z of this.zones()) this.zone(z);
    for (const f of g.session.forts) this.fort(f, f.cls, WHITE, f.name, f.hp, g.mouse.over && g.fortAt(g.mouse.x, g.mouse.y) === f, f.left === null ? UNITS[f.cls].label : `${UNITS[f.cls].label}, ${f.left} ${UNITS[f.cls].sams ? 'rockets' : 'torpedoes'} left`);
    for (const w of g.session.weapons) this.weapon(w);
    for (const u of g.units) { this.course(u); if (u.tow) this.cable(u, u.tow.out); }
    if (g.arm) this.aim(); else if (g.moving) this.plan();
    this.wheel();
    for (const k of g.session.contacts) this.contact(k);
    this.labels = [];
    for (const u of [...g.units].sort((a, b) => Number(b.id === g.lead?.id) - Number(a.id === g.lead?.id))) this.vessel(u);
    this.offscreen();
    if (g.box) { const b = g.box; c.beginPath(); c.rect(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1), Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0)); this.stroke(WHITE, 1, 0.9); c.fillStyle = 'rgba(255,255,255,.08)'; c.fill(); }
  }

  /** The screen edge is a chart border: it always tells you where you are and how far things are. */
  frame() {
    const c = this.c, g = this.game, w = this.w ?? 0, h = this.h ?? 0, half = g.terrain.size / 2, H = g.view.cam.H;
    c.beginPath(); c.rect(FRAME, FRAME, w - FRAME * 2, h - FRAME * 2); this.stroke(WHITE, 1, 0.55);
    const raw = (H / h) * 110, mag = 10 ** Math.floor(Math.log10(raw)), step = ([1, 2, 5, 10].find((n) => n * mag >= raw) ?? 10) * mag;
    const show = (/** @type {number} */ v) => { const k = ((v + half) * DISPLAY_SCALE) / 1000; return step * DISPLAY_SCALE < 1000 ? k.toFixed(step * DISPLAY_SCALE < 100 ? 2 : 1) : String(Math.round(k)); };
    const tl = g.view.ground(FRAME, FRAME), tr = g.view.ground(w - FRAME, FRAME), bl = g.view.ground(FRAME, h - FRAME);
    c.beginPath();
    for (let x = Math.ceil(tl.x / (step / 5)) * (step / 5), i = Math.round(x / (step / 5)); x < tr.x; x += step / 5, i++) {
      const sx = FRAME + ((x - tl.x) / (tr.x - tl.x)) * (w - FRAME * 2), big = i % 5 === 0; c.moveTo(sx, FRAME); c.lineTo(sx, FRAME + (big ? 8 : 4));
      if (big && Math.abs(x) <= half && sx > 60 && sx < w - 60 && !covered({ x: sx, y: FRAME + 16 }, g.plates)) this.text(show(x), sx, FRAME + 20, { align: 'center', size: 11, alpha: 0.8 });
    }
    for (let z = Math.ceil(tl.z / (step / 5)) * (step / 5), i = Math.round(z / (step / 5)); z < bl.z; z += step / 5, i++) {
      const sy = this.at(tl.x + ((z - tl.z) / (bl.z - tl.z)) * (bl.x - tl.x), 0, z).y, big = i % 5 === 0; if (sy < FRAME || sy > h - FRAME) continue;
      c.moveTo(FRAME, sy); c.lineTo(FRAME + (big ? 8 : 4), sy); c.moveTo(w - FRAME, sy); c.lineTo(w - FRAME - (big ? 8 : 4), sy);
      if (big && Math.abs(z) <= half && sy > 40 && sy < h - 40 && !covered({ x: w - FRAME - 20, y: sy }, g.plates)) this.text(show(z), w - FRAME - 12, sy + 4, { align: 'right', size: 11, alpha: 0.8 });
    }
    this.stroke(WHITE, 1, 0.7);
  }

  /** What the selected ship's radar sees, or what an enemy's would while the mouse is on it or the wheel is open around it. The hatched sea is hidden behind islands. */
  radar() {
    const c = this.c, g = this.game, u = g.lead, k = g.foe ?? (g.mouse.over && !g.moving && !g.touch ? g.contactAt(g.mouse.x, g.mouse.y) : null), foe = k?.cls && g.isFixed(k) && UNITS[k.cls].radar ? k : null;
    const from = foe ?? (u?.radar && !g.arm ? u : null), range = from?.cls ? UNITS[from.cls].radar : 0, show = smoothstep(4500, 6500, g.view.cam.H); if (!from || !show) return;
    const { rims, shadows } = this.sight.get(String(from.id), from, range), color = foe ? RED : WHITE;
    c.save(); c.globalAlpha = show;
    for (const s of shadows) {
      this.trace([...s, s[0]]); c.fillStyle = 'rgba(4,38,62,.24)'; c.fill();
      c.save(); c.globalAlpha *= 0.32; c.fillStyle = foe ? this.hatchRed : this.hatch; c.fill(); c.restore(); this.stroke(color, 1, 0.3);
    }
    for (const r of rims) { this.trace(r); this.stroke(color, 1, foe ? 0.6 : 0.4); }
    const s = this.at(from.x, 0, from.z - range); this.text(`${foe ? 'Its radar' : 'Radar'} ${km(range)} km`, s.x, s.y - 6, { align: 'center', size: 11, alpha: 0.7, color });
    c.restore();
  }

  /** Places the open goals are about. @returns {Zone[]} */
  zones() { return (this.game.session.latest?.objectives ?? []).flatMap((o) => (o.zone && o.state === 'open' ? [o.zone] : [])); }
  /** Corner marks around a place to reach. One the enemy must not reach is red, with the course they are expected on. @param {Zone} z */
  zone(z) {
    const c = this.c, color = z.foe ? RED : WHITE, s = this.at(z.x, 0, z.z), r = Math.abs(this.at(z.x + z.r, 0, z.z).x - s.x), lane = z.lane;
    if (lane) {
      this.trace(lane); this.stroke(color, 1.25, 0.55, [10, 8]);
      for (let i = 1; i < lane.length; i++) { const a = lane[i - 1], b = lane[i], p = this.at((a.x + b.x) / 2, 0, (a.z + b.z) / 2); this.dart(p, headingTo(a, b), color, false); }
      const p = this.at(lane[0].x, 0, lane[0].z); this.text('Expected course', p.x, p.y - 12, { align: 'center', size: 11, alpha: 0.85, color });
    }
    this.ring(z.x, z.z, z.r); this.stroke(color, 1.4, 0.9, [3, 5]); c.beginPath();
    for (let i = 0; i < 4; i++) { const a = (i + 0.5) * (TAU / 4); c.moveTo(s.x + Math.cos(a) * r, s.y + Math.sin(a) * r); c.lineTo(s.x + Math.cos(a) * (r + 9), s.y + Math.sin(a) * (r + 9)); } this.stroke(color, 1.6, 0.9);
    // Harbours lie at the edge of the map with land behind them, so the name goes on the side of the open sea.
    const side = z.x > 0 ? -1 : 1; this.text(z.name, s.x + side * (r + 14), s.y + 4, { align: side > 0 ? 'left' : 'right', bold: true, color });
  }

  /** Own pings and those of ships in sight spread as a ring. Any other is a bearing from everyone who heard it. @param {number} dt */
  pings(dt) {
    this.game.pings = this.game.pings.filter((p) => {
      p.t += dt; const k = p.t / (p.ears ? 6 : 2.6); if (k >= 1) return false;
      if (p.ears) for (const o of p.ears) { this.trace([o, p]); this.stroke(WHITE, 1.3, (1 - k) * 0.9, [2, 6]); }
      else { this.ring(p.x, p.z, p.r * (1 - (1 - k) ** 2)); this.stroke(WHITE, 1.5, (1 - k) * 0.9); }
      return true;
    });
  }

  /** @param {UnitView} u */
  course(u) {
    const g = this.game, path = g.session.paths.get(u.id); if (!path?.length) return;
    let i = 0, best = Infinity; path.forEach((p, k) => { const d = dist(p, u); if (d < best) { best = d; i = k; } });
    if (i >= path.length - 1 && u.v < 1) return;
    const on = g.selected.includes(u.id), bow = UNITS[u.cls].length * 0.5; this.trace([{ x: u.x + Math.cos(u.h) * bow, z: u.z + Math.sin(u.h) * bow }, ...path.slice(i + 1).filter((p) => dist(p, u) > bow)]); this.stroke(WHITE, 1.25, on ? 0.85 : 0.3, [6, 6]);
    const a = path[path.length - 2] ?? u, b = path[path.length - 1], px = this.pxLength(u.cls);
    if (on && dist(u, b) > 60) { if (px > 26 * this.game.fine) { this.hullPath(u.cls, b.x, b.z, headingTo(a, b)); this.stroke(WHITE, 1, 0.6); } else { const s = this.at(b.x, 0, b.z); this.c.beginPath(); this.c.arc(s.x, s.y, 4, 0, TAU); this.stroke(WHITE, 1.25, 0.8); } }
  }
  /** The cable of the towed sonar, trailing where the ship came from. The thick end listens. @param {UnitView} u @param {number} out */
  cable(u, out) {
    const g = this.game, L = UNITS[u.cls].length, stern = { x: u.x - Math.cos(u.h) * L * 0.48, z: u.z - Math.sin(u.h) * L * 0.48 }; let trail = this.trails.get(u.id);
    // A ship that was just loaded, or that lay still, has its cable straight astern.
    if (!trail) this.trails.set(u.id, (trail = Array.from({ length: 30 }, (_, i) => ({ x: stern.x - Math.cos(u.h) * 15 * i, z: stern.z - Math.sin(u.h) * 15 * i }))));
    if (dist(trail[0], stern) > 15) { trail.unshift(stern); trail.length = 30; } if (out <= 0.02) return;
    const long = TOW.back * out, deep = Math.min(TOW.depth, Math.max(0, -g.terrain.height(u.x, u.z) - 12)) * out, pts = [{ ...stern, s: 0 }];
    for (const p of trail) { const a = pts[pts.length - 1], d = dist(a, p); if (d < 1) continue; const k = Math.min(1, (long - a.s) / d); pts.push({ x: a.x + (p.x - a.x) * k, z: a.z + (p.z - a.z) * k, s: a.s + d * k }); if (k < 1) break; }
    const on = g.selected.includes(u.id), draw = (/** @type {typeof pts} */ part, /** @type {number} */ width, /** @type {number} */ alpha) => { if (part.length < 2) return; const s = part.map((p) => this.at(p.x, -deep * (p.s / long), p.z)); this.c.beginPath(); s.forEach((p, i) => (i ? this.c.lineTo(p.x, p.y) : this.c.moveTo(p.x, p.y))); this.line = s; this.stroke(WHITE, width, alpha); };
    draw(pts, 1, on ? 0.7 : 0.35); draw(pts.filter((p) => p.s > long * 0.72), 2.6, on ? 0.95 : 0.5);
  }
  /** Strength of the outline around a hull. It would only cross out the ship once that fills the screen. @param {number} px */
  edge(px) { return 1 - 0.92 * smoothstep(520, 1000, px); }
  /** @param {UnitClass} cls */
  pxLength(cls) { return (UNITS[cls].length / this.game.view.cam.H) * (this.h ?? 1); }

  plan() {
    const g = this.game, m = g.moving; if (!m) return;
    for (const p of g.plans) {
      this.trace([p.unit, ...p.path]); this.stroke(WHITE, 1.5, 0.95, [6, 6]);
      if (this.pxLength(p.unit.cls) > 26 * this.game.fine) { this.hullPath(p.unit.cls, p.end.x, p.end.z, p.end.h); this.stroke(WHITE, 1.25, 0.9); } else this.glyph(this.at(p.end.x, 0, p.end.z), p.end.h, WHITE, true, 0.9);
    }
    const lead = g.plans[0]; if (!lead) return;
    const s = this.at(m.to.x, 0, m.to.z), len = lead.path.length * 24;
    const lx = s.x + (g.touch ? 42 : 18);
    this.text(`${km(len)} km`, lx, s.y - 12, { bold: true }); if (m.h !== null) this.text(`Heading ${pad3(bearing(m.h))}°`, lx, s.y + 4, { alpha: 0.85 });
  }

  /** Whether words fit here without landing on others. If so the place is taken. @param {number} x @param {number} y */
  clear(x, y) { if (this.labels.some((l) => Math.abs(l.x - x) < 70 && Math.abs(l.y - y) < 14)) return false; this.labels.push({ x, y }); return true; }
  /** Skips a name that would land on another one. @param {string} s @param {number} x @param {number} y @param {boolean} on @param {CanvasTextAlign} align */
  name(s, x, y, on, align) { const fits = this.clear(x, y); if (fits) this.text(s, x, y, { align, bold: on, alpha: on ? 1 : 0.78 }); return fits; }

  /** @param {UnitView} u */
  vessel(u) {
    const g = this.game, spec = UNITS[u.cls], on = g.selected.includes(u.id), px = this.pxLength(u.cls), top = this.at(u.x, 0, u.z), edge = this.edge(px), small = 1 - smoothstep(22 * g.fine, 34 * g.fine, px), c = this.c;
    const dive = g.diving?.id === u.id, hot = !g.arm && !g.moving && g.mouse.over && g.unitAt(g.mouse.x, g.mouse.y)?.id === u.id;
    if (spec.sub) this.depthLine(u, top, on, dive, hot, small);
    else if (on && px > 26 * g.fine) { this.hullPath(u.cls, u.x, u.z, u.h, 4, 3); this.stroke(WHITE, 1.4, 0.95 * edge); }
    else if (hot && px > 26 * g.fine) { this.hullPath(u.cls, u.x, u.z, u.h, 4, 3); this.stroke(WHITE, 1, 0.5 * edge); }
    if (small > 0) {
      c.save(); c.globalAlpha = small; this.glyph(top, u.h, WHITE, spec.sub, on ? 1.15 : 0.95);
      if (on) { c.beginPath(); c.arc(top.x, top.y, 17, 0, TAU); this.stroke(WHITE, 1.25, 0.9); }
      c.restore();
    }
    let named = true; if (!spec.sub && !dive && this.inside(top)) { const y = top.y + Math.max(20, px * 0.13 + 14) + (small > 0 ? 10 : 0); named = this.name(u.name, top.x, y, on, 'center'); }
    const mate = on ? g.units.find((o) => o.id === u.leader) : undefined; if (mate) { this.trace([u, mate]); this.stroke(WHITE, 1, 0.4, [1.5, 5]); }
    if (!dive && this.inside(top)) {
      const y = top.y + (spec.sub ? small > 0.5 ? 45 : 34 : Math.max(20, px * 0.13 + 14) + (small > 0 ? 10 : 0) + 15), x = spec.sub && small <= 0.5 ? top.x + 13 : top.x, align = x === top.x ? 'center' : 'left';
      if (u.dodging) { if (named && this.clear(x, y)) this.text('Dodging', x, y, { align, size: 11, bold: true, color: RED }); }
      else if (hot && !on && g.selected.length && !spec.sub) this.text('Right click to follow', x, y, { align, size: 11, alpha: 0.85 });
    }
    if (u.gunAt) { this.ring(u.gunAt.x, u.gunAt.z, 45); this.stroke(RED, 1.25, 0.9, [4, 4]); }
  }

  /**
   * A submarine hangs from the surface on a line. Drag it down to dive.
   * @param {UnitView} u @param {{ x: number, y: number }} top @param {boolean} on @param {boolean} dive @param {boolean} hot @param {number} small
   */
  depthLine(u, top, on, dive, hot, small) {
    const c = this.c, g = this.game, k = g.depthScale, body = this.at(u.x, -u.depth, u.z), open = dive || hot;
    if (small < 1) { this.hullPath(u.cls, u.x, u.z, u.h, -u.depth, on ? 2.5 : 0.8); this.stroke(WHITE, on ? 1.4 : 1, (on ? 0.95 : 0.35 + 0.4 * smoothstep(60, 160, u.depth)) * (1 - small) * this.edge(this.pxLength(u.cls))); }
    c.beginPath(); c.ellipse(top.x, top.y, 6, 4.6, 0, 0, TAU); this.stroke(WHITE, 1.4, 1 - small * (open ? 0 : 1));
    if (!open) {
      if (small < 1 && body.y - top.y > 5) { c.beginPath(); c.moveTo(top.x, top.y + 5); c.lineTo(top.x, body.y); this.stroke(WHITE, 1, 0.75 * (1 - small)); }
      const label = u.depth < 2 ? u.name : `${u.name}  −${Math.round(u.depth)} m`;
      // Words that would run in under the buttons of a phone stand on the other side of the mark.
      const back = covered({ x: top.x + 95, y: top.y }, g.plates), x = small > 0.5 ? top.x : top.x + (back ? -13 : 13), align = small > 0.5 ? 'center' : back ? 'right' : 'left';
      if (!this.inside(top)) return; this.name(label, x, top.y + (small > 0.5 ? 30 : 4), on, align);
      if (Math.abs(u.depthOrder - u.depth) > 3) this.text(`→ −${Math.round(u.depthOrder)} m`, x, top.y + (small > 0.5 ? 45 : 19), { align, size: 11, alpha: 0.75 });
      return;
    }
    const max = UNITS[u.cls].maxDepth, floor = g.floor(u), y = (/** @type {number} */ d) => top.y + d * k, want = dive && g.diving ? g.diving.depth : u.depthOrder;
    c.beginPath(); c.moveTo(top.x, top.y + 5); c.lineTo(top.x, y(floor)); this.stroke(WHITE, 1.25, 0.95);
    if (floor < max - 1) { c.fillStyle = this.hatch; c.save(); c.globalAlpha = 0.9; c.fillRect(top.x - 34, y(floor), 68, Math.min(26, (max - floor) * k)); c.restore(); c.beginPath(); c.moveTo(top.x - 34, y(floor)); c.lineTo(top.x + 34, y(floor)); this.stroke(WHITE, 1.25, 0.95); this.text('Seabed', top.x - 40, y(floor) + 4, { align: 'right', size: 11 }); }
    if (THERMAL_LAYER < floor) { c.beginPath(); c.moveTo(top.x - 62, y(THERMAL_LAYER)); c.lineTo(top.x + 62, y(THERMAL_LAYER)); this.stroke(WHITE, 1, 0.75, [2, 4]); this.text('Thermal layer', top.x - 68, y(THERMAL_LAYER) + 4, { align: 'right', size: 11, alpha: 0.8 }); }
    for (const s of DEPTH_STOPS) if (s.depth <= floor && s.depth > 0) { const near = Math.abs(want - s.depth) < 1; c.beginPath(); c.moveTo(top.x - (near ? 11 : 6), y(s.depth)); c.lineTo(top.x + (near ? 11 : 6), y(s.depth)); this.stroke(WHITE, near ? 2 : 1.25, near ? 1 : 0.75); }
    c.beginPath(); c.arc(top.x, y(u.depth), 3, 0, TAU); c.fillStyle = WHITE; c.fill();
    this.hullAt(u, top.x, y(want), dive);
    const stop = DEPTH_STOPS.find((s) => Math.abs(s.depth - want) < 1), lx = top.x + this.pxHalf(u) + 14;
    this.text(want < 1 ? 'Surface' : `−${Math.round(want)} m`, lx, y(want) + 1, { bold: true, size: 14 });
    this.text(dive ? stop && stop.depth ? stop.name : want > THERMAL_LAYER ? 'Hidden below the layer' : want < 1 ? 'Everyone can see you' : 'Above the layer' : 'Drag to change depth', lx, y(want) + 17, { size: 11, alpha: 0.85 });
  }
  /** @param {UnitView} u */
  pxHalf(u) { return clamp(this.pxLength(u.cls) * 0.5 * Math.abs(Math.cos(u.h)), 12, 90); }
  /** Ghost of the ordered depth on the depth line. @param {UnitView} u @param {number} x @param {number} y @param {boolean} solid */
  hullAt(u, x, y, solid) {
    const c = this.c, o = (this.outlines[u.cls] ??= outline(u.cls)), k = Math.max((this.h ?? 1) / this.game.view.cam.H, 0.34); c.save(); c.translate(x, y); c.rotate(u.h); c.scale(k, k); c.beginPath(); o.forEach(([a, b], i) => (i ? c.lineTo(a, b) : c.moveTo(a, b))); c.closePath(); c.restore();
    c.save(); c.globalAlpha = solid ? 0.3 : 0.12; c.fillStyle = WHITE; c.fill(); c.restore(); this.stroke(WHITE, 1.5, 1);
  }

  /**
   * A camp on land. Its reach matters more than the camp, so the ring shows from far off: a dotted line
   * around what an own fort covers, teeth pointing inwards where an enemy one strikes.
   * @param {Vec2} f @param {FortClass} cls @param {string} color @param {string} title @param {number | null} hp @param {boolean} hot @param {string} [note]
   */
  fort(f, cls, color, title, hp, hot, note) {
    const c = this.c, g = this.game, H = g.view.cam.H, px = this.pxLength(cls), foe = color === RED, r = UNITS[cls].reach ?? 0, s = this.at(f.x, g.footing({ ...f, cls }), f.z), small = 1 - smoothstep(30 * g.fine, 46 * g.fine, px), show = Math.max(hot ? 1 : 0, smoothstep(1500, 3200, H));
    if (show > 0) {
      this.ring(f.x, f.z, r); this.stroke(color, 1.2, show * (foe ? 0.75 : 0.5), foe ? [] : [2, 6]);
      if (foe) { const n = 90, tooth = Math.min(r * 0.03, (H / (this.h ?? 1)) * 7); c.beginPath(); for (let i = 0; i < n; i++) { const a = (i / n) * TAU, p = this.at(f.x + Math.cos(a) * r, 0, f.z + Math.sin(a) * r), q = this.at(f.x + Math.cos(a) * (r - tooth), 0, f.z + Math.sin(a) * (r - tooth)); c.moveTo(p.x, p.y); c.lineTo(q.x, q.y); } this.stroke(color, 1.2, show * 0.6); }
      const t = this.at(f.x, 0, f.z - r); this.text(`${COVER[cls]} ${km(r)} km`, t.x, t.y - 7, { align: 'center', size: 11, alpha: show * 0.85, color });
    }
    if (!this.inside(s)) return;
    if (small > 0) { c.save(); c.globalAlpha *= small; this.mark(s, cls, color, hot ? 1.2 : 1); c.restore(); }
    const y = s.y + lerp(px * 0.44 + 16, 24, small);
    if (small > 0) this.plate(title, s.x, y, small);
    this.text(title, s.x, y, { color, align: 'center', bold: foe || hot });
    if (hp !== null && hp < 0.99) { c.beginPath(); c.moveTo(s.x - 24, y + 8); c.lineTo(s.x + 24, y + 8); this.stroke(WHITE, 2, 0.35); c.beginPath(); c.moveTo(s.x - 24, y + 8); c.lineTo(s.x - 24 + 48 * hp, y + 8); this.stroke(color, 2, 1); }
    if (hot && note) this.text(note, s.x, y + (hp !== null && hp < 0.99 ? 25 : 16), { align: 'center', size: 11, alpha: 0.9, color });
  }
  /** Dark strip behind a name, because land on the chart is nearly as pale as the lettering. @param {string} s @param {number} x @param {number} y @param {number} alpha */
  plate(s, x, y, alpha) {
    const c = this.c; c.save(); c.font = `700 12px B612, sans-serif`; const w = c.measureText(s).width / 2 + 7;
    c.globalAlpha *= alpha; c.fillStyle = 'rgba(6,42,66,.62)'; c.beginPath(); c.moveTo(x - w + 5, y - 12); c.lineTo(x + w, y - 12); c.lineTo(x + w, y + 1); c.lineTo(x + w - 5, y + 5); c.lineTo(x - w, y + 5); c.lineTo(x - w, y - 8); c.closePath(); c.fill(); c.restore();
  }
  /** Chart symbol of a camp: a frame with its weapon inside. @param {{ x: number, y: number }} s @param {FortClass} cls @param {string} color @param {number} k */
  mark(s, cls, color, k) {
    const c = this.c; c.save(); c.translate(s.x, s.y); c.scale(k, k); c.beginPath(); c.rect(-11, -7.5, 22, 15); c.fillStyle = 'rgba(6,42,66,.55)'; c.fill(); this.stroke(color, 1.6, 1);
    c.beginPath();
    if (cls === 'battery') { c.arc(0, 0, 3, 0, TAU); c.fillStyle = color; c.fill(); }
    else if (cls === 'torpedoPost') { c.moveTo(-7, 0); c.lineTo(6, 0); c.moveTo(2.5, -3); c.lineTo(6.5, 0); c.lineTo(2.5, 3); this.stroke(color, 1.6, 1); }
    else { c.arc(0, 7.5, 9, Math.PI * 1.13, Math.PI * 1.87); if (cls === 'flak') { c.moveTo(-3, 4.5); c.lineTo(-3, 1); c.moveTo(3, 4.5); c.lineTo(3, 1); } else { c.moveTo(0, 5); c.lineTo(0, 1.5); } this.stroke(color, 1.6, 1); }
    c.restore();
  }

  /** @param {ContactView} k */
  contact(k) {
    const c = this.c, g = this.game, s = this.at(k.x, 0, k.z), known = k.domain !== null, color = known ? RED : WHITE, fade = k.live ? 1 : clamp(1 - k.age / 150, 0.35, 0.8);
    const hot = g.mouse.over && g.contactAt(g.mouse.x, g.mouse.y)?.id === k.id, listed = g.target === k.id && g.plates.length > 0; // a card names it, and the wheel would cover its name
    if (g.isFixed(k) && k.cls && isFort(k.cls)) { const u = g.lead; this.fort(k, k.cls, RED, UNITS[k.cls].label, k.hp, hot, u ? `${km(dist(u, k))} km, bearing ${pad3(bearing(headingTo(u, k)))}` : undefined); return; }
    c.save(); c.globalAlpha = fade;
    const title = k.cls ? UNITS[k.cls].label : k.domain === 'sub' ? 'Submarine' : k.domain === 'surface' ? 'Surface ship' : k.domain === 'land' ? 'Shore position' : 'Unknown';
    if (g.isFixed(k) && k.cls) {
      const px = this.pxLength(k.cls), sub = UNITS[k.cls].sub, p = this.at(k.x, -k.depth, k.z);
      if (px > 26 * g.fine) { this.hullPath(k.cls, k.x, k.z, k.h, sub ? -k.depth : 4, 4); this.stroke(RED, hot ? 2 : 1.4, 0.95 * Math.max(0.35, this.edge(px))); } else this.glyph(p, k.h, RED, sub, hot ? 1.2 : 1);
      const y = p.y + Math.max(22, px * 0.16 + 16); if (!listed) this.text(title, p.x, y, { color: RED, align: 'center', bold: true });
      if (k.hp !== null && k.hp < 0.99) { c.beginPath(); c.moveTo(p.x - 24, y + 8); c.lineTo(p.x + 24, y + 8); this.stroke(WHITE, 2, 0.35); c.beginPath(); c.moveTo(p.x - 24, y + 8); c.lineTo(p.x - 24 + 48 * k.hp, y + 8); this.stroke(RED, 2, 1); }
    } else {
      this.ring(k.x, k.z, k.err, k.ratio, k.axis); c.save(); c.globalAlpha *= 0.55; c.fillStyle = known ? this.hatchRed : this.hatch; c.fill(); c.restore(); this.stroke(color, 1.1, 0.85, k.live ? [] : [5, 5]);
      const r = hot ? 9 : 7; c.beginPath(); c.moveTo(s.x, s.y - r); c.lineTo(s.x + r, s.y); c.lineTo(s.x, s.y + r); c.lineTo(s.x - r, s.y); c.closePath(); c.fillStyle = 'rgba(6,42,66,.35)'; c.fill(); this.stroke(color, 1.7, 1);
      if (!listed) { this.text(title, s.x + 14, s.y - 1, { color, bold: true }); this.text(k.live ? `±${km(k.err)} km` : `Lost ${Math.round(k.age)} s ago`, s.x + 14, s.y + 13, { size: 11, alpha: 0.85, color }); }
    }
    c.restore();
    const lead = g.lead, fixed = g.isFixed(k) && k.cls; if (hot && lead) this.text(`${km(dist(lead, k))} km, bearing ${pad3(bearing(headingTo(lead, k)))}`, fixed ? s.x : s.x + 14, fixed ? this.at(k.x, -k.depth, k.z).y + Math.max(22, this.pxLength(fixed) * 0.16 + 16) + 24 : s.y + 28, { size: 11, align: fixed ? 'center' : 'left' });
  }

  /** @param {WeaponView} w */
  weapon(w) {
    const c = this.c, g = this.game, s = this.at(w.x, w.y, w.z), px = (this.h ?? 1) / g.view.cam.H;
    if (w.kind === 'buoy') {
      if (w.state === 'air') return; const hears = w.hears ?? 0;
      for (let i = 0; i < 3; i++) { const k = (this.t * 0.22 + i / 3 + w.id * 0.17) % 1; this.ring(w.x, w.z, Math.max(150, 34 / px) * k); this.stroke(hears > 0.03 ? RED : WHITE, 1, (1 - k) * (hears > 0.03 ? 0.95 : 0.5)); }
      c.beginPath(); c.arc(s.x, s.y, 3, 0, TAU); c.fillStyle = WHITE; c.fill(); if ((w.fuel ?? 1) < 0.2) this.text('Battery low', s.x + 9, s.y + 4, { size: 11, alpha: 0.7 }); return;
    }
    if (w.kind === 'decoy' || w.kind === 'sam') return;
    if (w.kind === 'helo') { this.helo(w, s, px); return; }
    if (!w.own) {
      const r = 12 + Math.sin(this.t * 9) * 1.5; for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { c.beginPath(); c.moveTo(s.x + a * r, s.y + b * (r - 6)); c.lineTo(s.x + a * r, s.y + b * r); c.lineTo(s.x + a * (r - 6), s.y + b * r); this.stroke(RED, 1.7, 1); }
      this.dart(s, w.h, RED, w.kind === 'torpedo'); return;
    }
    if (w.kind === 'missile') { if (px < 0.8) this.dart(s, w.h, WHITE, false); return; }
    const on = g.fish === w.id; if (w.state === 'drop') { if (px < 1.6) this.dart(s, w.h, WHITE, true); return; }
    if (w.state === 'sleep') {
      this.ring(w.x, w.z, TORPEDO.wakeRange * 0.62); this.stroke(WHITE, 1, on ? 0.7 : 0.32, [1.5, 5]); c.beginPath(); c.arc(s.x, s.y, 8 + Math.sin(this.t * 1.8) * 1.2, 0, TAU); this.stroke(WHITE, 1.5, 1); this.dart(s, w.h, WHITE, true);
      this.text('Waiting', s.x + 15, s.y + 4, { alpha: 0.95 }); return;
    }
    if (w.path?.length) { this.trace([w, ...w.path], w.y); this.stroke(WHITE, 1.1, on ? 0.8 : 0.45, [5, 6]); }
    const r = (w.light ? LIGHT_TORPEDO : TORPEDO).seeker, a = w.state === 'home' ? 0.35 : w.cone ?? TORPEDO.cone, sweep = Math.sin(this.t * 3) * a * 0.82, arc = Array.from({ length: 13 }, (_, i) => { const q = w.h - a + (i / 12) * a * 2; return { x: w.x + Math.cos(q) * r, z: w.z + Math.sin(q) * r }; });
    this.trace([w, ...arc, w], w.y); const far = this.at(w.x + Math.cos(w.h) * r, w.y, w.z + Math.sin(w.h) * r), grad = c.createLinearGradient(s.x, s.y, far.x, far.y), tone = w.state === 'home' ? '255,122,92' : '255,255,255';
    grad.addColorStop(0, `rgba(${tone},.34)`); grad.addColorStop(1, `rgba(${tone},.03)`); c.fillStyle = grad; c.fill(); this.stroke(w.state === 'home' ? RED : WHITE, 1, 0.45);
    if (w.state !== 'home') { this.trace([w, { x: w.x + Math.cos(w.h + sweep) * r, z: w.z + Math.sin(w.h + sweep) * r }], w.y); this.stroke(WHITE, 1, 0.55); }
    if (px < 1.6 || on) this.dart(s, w.h, WHITE, true);
    if (on) { c.beginPath(); c.arc(s.x, s.y, 14, 0, TAU); this.stroke(WHITE, 1.4, 1); }
    this.text(w.state === 'home' ? 'Target locked' : w.state === 'search' ? 'Searching' : 'Running', s.x + 16, s.y + 16, { size: 11, alpha: 0.9, color: w.state === 'home' ? RED : WHITE });
  }
  /** Symbol of a helicopter. @param {{ x: number, y: number }} s @param {number} h @param {string} color */
  rotor(s, h, color) {
    const c = this.c; c.save(); c.translate(s.x, s.y); c.shadowColor = 'rgba(3,30,48,.6)'; c.shadowBlur = 4; c.save(); c.rotate(h); c.beginPath(); c.ellipse(1.5, 0, 5.5, 3.2, 0, 0, TAU); c.rect(-11, -0.9, 9, 1.8); c.rect(-12, -3, 2, 6); c.fillStyle = color; c.fill(); c.restore();
    c.rotate(this.t * 5); c.beginPath(); c.moveTo(-10.5, 0); c.lineTo(10.5, 0); c.moveTo(0, -10.5); c.lineTo(0, 10.5); this.stroke(color, 1.2, 0.85); c.restore();
  }
  /** @param {WeaponView} w @param {{ x: number, y: number }} s @param {number} px pixels per metre */
  helo(w, s, px) {
    const c = this.c, g = this.game, color = w.own ? WHITE : RED;
    if (w.err) { // heard, not seen
      this.ring(w.x, w.z, w.err, w.ratio, w.axis); c.save(); c.globalAlpha *= 0.4; c.fillStyle = this.hatchRed; c.fill(); c.restore(); this.stroke(RED, 1.1, 0.85, [5, 5]);
      this.rotor(s, 0, RED); this.text('Helicopter', s.x + 17, s.y - 1, { color, bold: true }); this.text(`±${km(w.err)} km`, s.x + 17, s.y + 13, { size: 11, alpha: 0.85, color }); return;
    }
    const dome = w.dome ?? 0, on = w.own && w.ship !== undefined && g.selected.includes(w.ship), hot = w.own && !g.arm && !g.moving && g.mouse.over && g.heloAt(g.mouse.x, g.mouse.y)?.id === w.id;
    if (w.spot && w.state !== 'home' && w.state !== 'land') {
      const p = this.at(w.spot.x, 0, w.spot.z); if (dist(w, w.spot) > 60) { c.beginPath(); c.moveTo(s.x, s.y); c.lineTo(p.x, p.y); this.line = [s, p]; this.stroke(WHITE, 1.1, on ? 0.8 : 0.35, [3, 5]); c.beginPath(); c.arc(p.x, p.y, 4, 0, TAU); this.stroke(WHITE, 1.25, on ? 0.9 : 0.45); }
    }
    if (dome > 4) { // its sonar hangs from the surface on a line, like a submarine
      const p = this.at(w.x, 0, w.z), q = this.at(w.x, -dome, w.z); c.beginPath(); c.ellipse(p.x, p.y, 6, 4.6, 0, 0, TAU); this.stroke(color, 1.4, 0.9);
      if (q.y - p.y > 9) { c.beginPath(); c.moveTo(p.x, p.y + 5); c.lineTo(q.x, q.y); this.stroke(color, 1, 0.6); c.beginPath(); c.arc(q.x, q.y, 2.4, 0, TAU); c.fillStyle = color; c.fill(); }
    }
    // Zoomed out it becomes a symbol with a turning rotor, like the vessels do.
    const small = 1 - smoothstep(0.32 * g.fine, 0.6 * g.fine, px); if (small > 0) { c.save(); c.globalAlpha *= small; this.rotor(s, w.h, color); c.restore(); }
    const r = Math.max(15, 11 * px * clamp(g.view.cam.H / 520, 1, 3.2)); if (hot || (on && small > 0.5)) { c.beginPath(); c.arc(s.x, s.y, r + 2, 0, TAU); this.stroke(WHITE, 1.25, hot ? 0.95 : 0.6); }
    if (!w.own) { for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { c.beginPath(); c.moveTo(s.x + a * r, s.y + b * (r - 6)); c.lineTo(s.x + a * r, s.y + b * r); c.lineTo(s.x + a * (r - 6), s.y + b * r); this.stroke(RED, 1.7, 1); } this.text('Helicopter', s.x + r + 6, s.y + 1, { color, bold: true }); if (dome > 4) this.text('Sonar in the water', s.x + r + 6, s.y + 15, { color, size: 11, alpha: 0.85 }); return; }
    if (w.state === 'rise' || w.state === 'land') return;
    this.text(w.state === 'dip' && dome < 20 ? 'Lowering sonar' : SORTIE[w.state] ?? '', s.x + r + 6, s.y + 1, { bold: on || hot }); if (dome > 4) this.text(`−${Math.round(dome)} m`, s.x + r + 6, s.y + 15, { size: 11, alpha: 0.85 }); else if (hot) this.text('Click to send it elsewhere', s.x + r + 6, s.y + 15, { size: 11, alpha: 0.85 });
  }
  /** @param {{ x: number, y: number }} s @param {number} h @param {string} color @param {boolean} slim */
  dart(s, h, color, slim) { const c = this.c, w = slim ? 1.8 : 3.4; c.save(); c.translate(s.x, s.y); c.rotate(h); c.beginPath(); c.moveTo(7, 0); c.lineTo(-6, -w); c.lineTo(slim ? -6 : -3, 0); c.lineTo(-6, w); c.closePath(); c.fillStyle = color; c.fill(); c.restore(); }

  /** The glass under the wheel of weapons. Near the edge of the screen the wheel stands aside, and a line leads to its enemy. */
  wheel() {
    const c = this.c, g = this.game, hub = g.hub(), k = g.foe; if (!hub || !k) return;
    const s = this.at(k.x, g.footing(k), k.z), d = Math.hypot(s.x - hub.x, s.y - hub.y), lead = g.lead;
    if (lead) { this.trace([lead, k]); this.stroke(WHITE, 1.1, 0.6, [2, 5]); }
    c.beginPath(); c.arc(hub.x, hub.y, hub.r, 0, TAU); c.fillStyle = 'rgba(6,42,66,.36)'; c.fill(); this.stroke(WHITE, 1, 0.5);
    if (d > 30) { c.beginPath(); c.moveTo(hub.x, hub.y); c.lineTo(s.x, s.y); this.stroke(RED, 1.3, 0.9); c.beginPath(); c.arc(hub.x, hub.y, 4, 0, TAU); c.fillStyle = RED; c.fill(); }
  }

  /** The two places a finger holds a torpedo's course by. The one it holds grows, so it can be seen around the finger. */
  handles() {
    const c = this.c, g = this.game, all = g.grips(); if (!all) return;
    const b = this.at(all.bend.x, 0, all.bend.z), e = this.at(all.end.x, 0, all.end.z), r = g.grip === 'end' ? 34 : 14;
    c.beginPath(); c.arc(b.x, b.y, g.grip === 'bend' ? 34 : 19, 0, TAU); c.fillStyle = 'rgba(255,255,255,.2)'; c.fill(); this.stroke(WHITE, 1.4, 0.9); c.beginPath(); c.arc(b.x, b.y, 7, 0, TAU); c.fillStyle = WHITE; c.fill();
    c.beginPath(); c.arc(e.x, e.y, r, 0, TAU); c.fillStyle = 'rgba(6,42,66,.4)'; c.fill(); this.stroke(WHITE, 2, 1);
    c.beginPath(); for (let i = 0; i < 4; i++) { const x = Math.cos((i * TAU) / 4), y = Math.sin((i * TAU) / 4); c.moveTo(e.x + x * (r - 6), e.y + y * (r - 6)); c.lineTo(e.x + x * (r + 7), e.y + y * (r + 7)); } this.stroke(WHITE, 2, 1);
  }

  /** Preview of the armed weapon. */
  aim() {
    const c = this.c, g = this.game, arm = g.arm, u = g.shooter(); if (!arm || !u) return;
    // No finger is down, so there is no place to preview yet, only how far it reaches.
    if (g.touch && !g.aimed && !g.mouse.over) { this.ring(u.x, u.z, g.range(u, arm)); this.stroke(WHITE, 1.1, 0.6); return; }
    const m = g.mouse, target = g.contactAt(m.x, m.y), p = target ?? g.view.ground(m.x, m.y), s = this.at(p.x, target ? g.footing(target) : 0, p.z), d = dist(u, p), max = g.range(u, arm), shallow = arm === 'helo' && g.shallow(p), far = d > max || shallow, lx = s.x + (g.touch ? 44 : 22); // clear of the finger
    if (arm !== 'torpedo') { this.ring(u.x, u.z, max); this.stroke(WHITE, 1.1, 0.6); this.trace([u, p]); this.stroke(far ? RED : WHITE, 1.2, 0.8, [3, 5]); }
    if (arm === 'missile') { const x = [[-1, -1], [1, -1], [1, 1], [-1, 1]], r = 15; for (const [a, b] of x) { c.beginPath(); c.moveTo(s.x + a * r, s.y + b * (r - 7)); c.lineTo(s.x + a * r, s.y + b * r); c.lineTo(s.x + a * (r - 7), s.y + b * r); this.stroke(far ? RED : WHITE, 1.7, 1); } }
    if (arm === 'gun') { this.ring(p.x, p.z, 130); this.stroke(far ? RED : WHITE, 1.2, 0.9, [4, 4]); this.ring(p.x, p.z, 15); this.stroke(far ? RED : WHITE, 1.4, 1); }
    if (arm === 'buoy') { this.ring(p.x, p.z, BUOY.sonar * 0.5); this.stroke(WHITE, 1, 0.55, [2, 5]); c.beginPath(); c.arc(s.x, s.y, 4, 0, TAU); this.stroke(far ? RED : WHITE, 1.5, 1); }
    if (arm === 'helo') {
      if (!shallow) { this.ring(p.x, p.z, HELO.search); this.stroke(far ? RED : WHITE, 1, 0.6, [2, 5]); } c.beginPath(); c.arc(s.x, s.y, 5, 0, TAU); this.stroke(far ? RED : WHITE, 1.6, 1);
      const risky = !far && g.exposed(p), note = d > max ? 'Out of range' : shallow ? 'Too shallow for its sonar' : risky ? 'Enemy rockets reach this far' : target?.domain === 'sub' ? 'Hunt this submarine' : 'Search here';
      // Sand and shallows are too pale to read on.
      if (shallow) { c.font = '400 11px B612, sans-serif'; c.fillStyle = 'rgba(6,42,66,.7)'; c.fillRect(s.x + 15, s.y - 22, c.measureText(note).width + 14, 37); }
      this.text(`${km(d)} km`, lx, s.y - 8, { bold: true, color: far ? RED : WHITE }); this.text(note, lx, s.y + 8, { size: 11, alpha: 0.9, color: far || risky ? RED : WHITE }); return;
    }
    if (arm === 'torpedo') {
      const t = g.torpedoPlan(); if (!t) return; const long = t.length > TORPEDO.range;
      this.trace([t.unit, ...t.path]); this.stroke(long ? RED : WHITE, 1.7, 1); const e = this.at(t.end.x, 0, t.end.z);
      if (g.mode === 'search') { this.trace([t.end, ...t.after]); this.stroke(WHITE, 1.2, 0.75, [5, 6]); }
      else if (g.mode === 'wait') { this.ring(t.end.x, t.end.z, TORPEDO.wakeRange * 0.62); this.stroke(WHITE, 1.2, 0.7, [1.5, 5]); }
      else { const f = 1500; this.trace([t.end, { x: t.end.x + Math.cos(t.h) * f, z: t.end.z + Math.sin(t.h) * f }]); this.stroke(WHITE, 1.2, 0.7, [5, 6]); }
      if (g.aimed) {
        // Above the finger, or below it at the top of the screen.
        this.handles(); const r = g.grip === 'end' ? 34 : 14, x = clamp(e.x, 90, Math.max(90, (this.w ?? 0) - 90)), y = e.y - r < 110 ? e.y + r + 22 : e.y - r - 28, align = 'center';
        this.text(`${km(t.length)} km, ${Math.round(t.length / TORPEDO.speed)} s`, x, y, { bold: true, align, color: long ? RED : WHITE });
        this.text(long ? 'Its battery won\'t last' : g.mode === 'search' ? 'Search from here' : g.mode === 'wait' ? 'Sleep here' : 'Straight through here', x, y + 15, { size: 11, alpha: 0.9, align, color: long ? RED : WHITE }); return;
      }
      c.beginPath(); c.arc(e.x, e.y, 5, 0, TAU); this.stroke(WHITE, 1.6, 1); if (g.pinned) { c.beginPath(); c.moveTo(e.x, e.y); c.lineTo(m.x, m.y); this.stroke(WHITE, 1, 0.5, [2, 3]); }
      this.text(`${km(t.length)} km, ${Math.round(t.length / TORPEDO.speed)} s`, m.x + 18, m.y - 10, { bold: true });
      this.text(g.pinned ? 'Pull to bend, release to fire' : g.mode === 'search' ? 'Search from here' : g.mode === 'wait' ? 'Sleep here until something passes' : 'Straight through here', m.x + 18, m.y + 6, { size: 11, alpha: 0.9 });
      return;
    }
    const n = arm === 'missile' ? g.salvo(u) : 1; this.text(`${n > 1 ? `${n} missiles, ` : ''}${km(d)} km`, lx, s.y - 8, { bold: true, color: far ? RED : WHITE });
    this.text(far ? 'Out of range' : target ? (arm === 'buoy' ? 'Drop buoy' : 'Track this contact') : arm === 'buoy' ? 'Drop buoy' : arm === 'gun' ? `Shells land in ${Math.max(1, Math.round(d / 430))} s` : `Bearing ${pad3(bearing(headingTo(u, p)))}`, lx, s.y + 8, { size: 11, alpha: 0.9, color: far ? RED : WHITE });
  }

  /** False for anything that gets a marker on the frame instead, or next to the thumb plate that hides it. @param {{ x: number, y: number }} s */
  inside(s) { const m = FRAME + 16; return s.x > m && s.x < (this.w ?? 0) - m && s.y > m && s.y < (this.h ?? 0) - m && !covered(s, this.game.plates); }

  /** Things you own or fear that are outside the view get a marker on the frame. */
  offscreen() {
    const g = this.game, w = this.w ?? 0, h = this.h ?? 0, m = FRAME + 16;
    /** @param {number} x @param {number} z @param {string} label @param {string} color */
    const mark = (x, z, label, color) => {
      const s = this.at(x, 0, z); if (this.inside(s)) return;
      const a = Math.atan2(s.y - h / 2, s.x - w / 2), k = Math.min(Math.abs((w / 2 - m) / Math.cos(a)), Math.abs((h / 2 - (Math.sin(a) > 0 ? g.panel + 18 : m)) / Math.sin(a))), edge = { x: w / 2 + Math.cos(a) * k, y: h / 2 + Math.sin(a) * k }, p = aside(covered(s, g.plates) ? s : edge, { x: w / 2, y: h / 2 }, g.plates);
      this.dart(p, a, color, false); const right = Math.cos(a) > 0; this.text(label, p.x + (right ? -12 : 12), p.y + 4, { align: right ? 'right' : 'left', size: 11, color });
    };
    for (const u of g.units) mark(u.x, u.z, u.name, WHITE);
    for (const z of this.zones()) mark(z.x, z.z, z.name, z.foe ? RED : WHITE);
    for (const o of g.session.weapons) if (o.kind === 'helo') mark(o.x, o.z, 'Helicopter', o.own ? WHITE : RED); else if (!o.own && (o.kind === 'torpedo' || o.kind === 'missile')) mark(o.x, o.z, o.kind === 'torpedo' ? 'Torpedo' : 'Missile', RED);
  }
}

