import { DEPTH_STOPS, FIX_ERROR, isFort, KNOT, UNITS } from '../../shared/config.js';
import { clamp, dist, lerp, smoothstep } from '../../shared/math.js';
import { RATE } from './dsp.js';
import { Music, roomFor } from './music.js';
/** @import { Recipe } from './bank.js' */
/** @import { Command, GameEvent, UnitView, WeaponView } from '../../shared/types.js' */
/** @import { Game } from '../game.js' */

const STORE = 'boat-game.sound';
/** Sounds with more than one take. @type {Record<'gun' | 'launch' | 'sam' | 'boomShell' | 'boomAir' | 'splash' | 'creak' | 'gull', Recipe[]>} */
const TAKES = { gun: ['gun1', 'gun2'], launch: ['launch1', 'launch2'], sam: ['sam1', 'sam2'], boomShell: ['boomShell1', 'boomShell2'], boomAir: ['boomAir1', 'boomAir2'], splash: ['splash1', 'splash2', 'splash3'], creak: ['creak1', 'creak2', 'creak3'], gull: ['gull1', 'gull2', 'gull3'] };
/** @typedef {Recipe | keyof typeof TAKES} Name */
/** `hold`: seconds before it fades out, 0 to play it to the end. @typedef {{ gain?: number, pan?: number, rate?: number, delay?: number, cut?: number, space?: number, every?: number, bus?: AudioNode, hold?: number }} Shot */
/** `short` voices were given a `hold` and end by themselves. @typedef {{ name: Name, at: number, src: AudioBufferSourceNode, gain: GainNode, short: boolean }} Voice */
/** Copies of one sound that may ring at once. Long blasts and launches pile into mud, so a new one fades out the oldest. @type {Partial<Record<Name, number>>} */
const POLY = { launch: 3, sam: 3, tube: 2, boomAir: 3, boomHull: 3, boomShell: 4, boomSea: 2, splash: 4, dirt: 3, gun: 4, turret: 3, sinking: 2, fizz: 2 };
/** One shots at once, all sounds together. Past this the oldest makes room. */
const VOICES = 32;
/** Seconds within which copies of a sound count as one burst: each one after the first is a little quieter. */
const CROWD = 0.5;
/** Game seconds between missiles of one launcher that make them a volley. Volleys leave `MISSILE.ripple` apart, single shots `cooldown`. */
const RIPPLE = 0.6;

/** A loop that is always running and only changes its level, side and pitch. */
class Bed {
  /** @param {AudioContext} ctx @param {AudioBuffer} buffer @param {AudioNode} out */
  constructor(ctx, buffer, out) {
    this.ctx = ctx; this.source = ctx.createBufferSource(); this.source.buffer = buffer; this.source.loop = true; this.gain = ctx.createGain(); this.gain.gain.value = 0; this.pan = ctx.createStereoPanner();
    this.source.connect(this.gain).connect(this.pan).connect(out); this.source.start(0, Math.random() * buffer.duration);
  }
  /** @param {number} level @param {number} [pan] @param {number} [rate] @param {number} [ease] seconds */
  set(level, pan = 0, rate = 1, ease = 0.25) { const t = this.ctx.currentTime; this.gain.gain.setTargetAtTime(level, t, ease); this.pan.pan.setTargetAtTime(clamp(pan, -1, 1), t, 0.15); this.source.playbackRate.setTargetAtTime(rate, t, 0.4); }
}

/**
 * Turns the game into sound. It only listens: events from the server, orders the player gives
 * and the picture on screen. You hear from where the camera is, or through the hull of a
 * submarine while a submerged one is selected.
 */
export class Sound {
  /** @param {Game} game */
  constructor(game) {
    this.game = game;
    this.levels = { music: 0.6, effects: 0.8, muted: false };
    try { const s = JSON.parse(localStorage.getItem(STORE) ?? '{}'); for (const k of /** @type {const} */ (['music', 'effects'])) if (Number.isFinite(s[k])) this.levels[k] = clamp(s[k], 0, 1); this.levels.muted = s.muted === true; } catch { /* private window or old data */ }
    /** @type {Partial<Record<Recipe, AudioBuffer>>} */
    this.bank = {};
    /** @type {AudioContext | null} */
    this.ctx = null;
    /** @type {ReturnType<Sound['build']> | null} */
    this.rig = null;
    this.rendered = false;
    /** @type {Map<string, number>} */
    this.last = new Map();
    /** Take each sound used last, so two in a row are never the same recording. @type {Map<string, number>} */
    this.took = new Map();
    /** When each launcher last fired, for telling a volley from single shots. @type {Map<string, number>} */
    this.launched = new Map();
    /** One shots still ringing, oldest first. @type {Voice[]} */
    this.live = [];
    this.under = 0; this.shore = { near: 0, pan: 0, wait: 0 };
    this.heat = 0; this.watch = 0; this.alarm = { wait: 0, for: 0 }; this.gullIn = 4; this.creakIn = 8; this.ended = false; this.paused = false; this.fired = false;
    /** @type {Command[]} */
    this.orders = [];
    /** What was on screen a frame ago; differences make the console click. @type {ReturnType<Sound['look']> | null} */
    this.was = null;
    game.session.onOrder = (cmd) => { this.orders.push(cmd); };

    const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (!data) { worker.terminate(); this.rendered = true; this.begin(); return; }
      const b = new AudioBuffer({ length: data.channels[0].length, numberOfChannels: data.channels.length, sampleRate: RATE });
      data.channels.forEach((/** @type {Float32Array<ArrayBuffer>} */ c, /** @type {number} */ i) => b.copyToChannel(c, i)); this.bank[/** @type {Recipe} */ (data.name)] = b;
    };
    // Browsers only allow sound after the first click or key.
    const wake = () => { if (!this.ctx) { this.ctx = new AudioContext(); this.begin(); } if (this.ctx.state === 'suspended' && !document.hidden) void this.ctx.resume().catch(() => {}); };
    for (const type of ['pointerdown', 'pointerup', 'keydown']) addEventListener(type, wake, true); // a finger only counts once it lifts
    document.addEventListener('visibilitychange', () => { if (this.ctx) void (document.hidden ? this.ctx.suspend() : this.ctx.resume()); });
  }

  begin() { if (this.ctx && this.rendered && !this.rig) { this.rig = this.build(this.ctx); this.mix(0.01); } }

  /** @param {AudioContext} ctx */
  build(ctx) {
    const node = (/** @type {AudioNode} */ to, gain = 1) => { const g = ctx.createGain(); g.gain.value = gain; g.connect(to); return g; };
    const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -9; limit.knee.value = 6; limit.ratio.value = 14; limit.attack.value = 0.002; limit.release.value = 0.18; limit.connect(ctx.destination);
    const master = node(limit, 0), effects = node(master), ui = node(effects), air = node(effects);
    // Everything out at sea passes the ear, which closes when you listen from inside a submarine.
    const ear = ctx.createBiquadFilter(); ear.frequency.value = 20000; ear.connect(effects); const world = node(ear);
    const space = ctx.createConvolver(); if (this.bank.open) space.buffer = roomFor(ctx, this.bank.open); space.connect(world); const send = node(space);
    const music = node(master), veil = ctx.createBiquadFilter(); veil.frequency.value = 20000; veil.connect(music); const duck = node(veil);
    const bed = (/** @type {Recipe} */ n, /** @type {AudioNode} */ to) => new Bed(ctx, /** @type {AudioBuffer} */ (this.bank[n]), to);
    return { ctx, master, effects, ui, air, ear, world, send, music, veil, duck, score: new Music(ctx, this.bank, duck),
      beds: { sea: bed('sea', air), surf: bed('surf', air), wind: bed('wind', air), deep: bed('deep', air), engine: bed('engine', world), wash: bed('wash', world), rocket: bed('rocket', world), screw: bed('screw', world), rotor: bed('rotor', world) } };
  }

  // ---- mixer

  /** @param {'music' | 'effects'} which @param {number} level 0..1 */
  setLevel(which, level) { this.levels[which] = clamp(level, 0, 1); if (level > 0) this.levels.muted = false; this.save(); }
  toggleMute() { this.levels.muted = !this.levels.muted; this.save(); }
  save() { try { localStorage.setItem(STORE, JSON.stringify(this.levels)); } catch { /* still works for this visit */ } this.mix(0.04); }
  /** @param {number} ease */
  mix(ease) {
    const r = this.rig; if (!r) return; const t = r.ctx.currentTime, l = this.levels;
    r.master.gain.setTargetAtTime(l.muted ? 0 : 1, t, ease); r.music.gain.setTargetAtTime(l.music ** 2 * 2, t, ease); r.effects.gain.setTargetAtTime(l.effects ** 2 * 1.25, t, ease);
  }

  // ---- one shots

  /** @param {Name} name @param {Shot} [o] */
  play(name, { gain = 1, pan = 0, rate = 1, delay = 0, cut = 0, space = 0, every = 0.03, bus, hold = 0 } = {}) {
    const r = this.rig; if (!r || r.ctx.state !== 'running' || gain < 0.004) return;
    const c = r.ctx, now = c.currentTime, at = now + delay; if (now - (this.last.get(name) ?? -9) < every) return; this.last.set(name, now);
    const b = this.bank[this.take(name)]; if (!b) return;
    // Out at sea the same sound piling up gets fuller, not louder, and the oldest copies make room. Console clicks stay as they are.
    const same = this.live.filter((v) => v.name === name), full = same.filter((v) => !v.short); if (bus === r.world) gain /= Math.sqrt(1 + same.filter((v) => Math.abs(at - v.at) < CROWD).length * 0.7);
    if (!hold && full.length >= (POLY[name] ?? 6)) this.fade(full[0], now);
    if (this.live.length >= VOICES) this.fade(this.live[0], now);
    const s = c.createBufferSource(), g = c.createGain(), p = c.createStereoPanner(); s.buffer = b; s.playbackRate.value = rate; g.gain.value = gain; p.pan.value = clamp(pan, -1, 1);
    if (cut) { const f = c.createBiquadFilter(); f.frequency.value = cut; s.connect(f).connect(g); } else s.connect(g);
    g.connect(p).connect(bus ?? r.ui); if (space) { const w = c.createGain(); w.gain.value = space; p.connect(w).connect(r.send); }
    /** @type {Voice} */
    const v = { name, at, src: s, gain: g, short: hold > 0 }; this.live.push(v);
    s.onended = () => { const i = this.live.indexOf(v); if (i >= 0) this.live.splice(i, 1); }; s.start(at);
    if (hold) { g.gain.setTargetAtTime(0, at + hold, 0.06); s.stop(at + hold + 0.4); }
  }
  /** Lets a voice go in a few hundredths of a second, without a click. @param {Voice} v @param {number} now */
  fade(v, now) {
    const i = this.live.indexOf(v); if (i >= 0) this.live.splice(i, 1);
    const t = Math.max(now, v.at); v.gain.gain.setTargetAtTime(0, t, 0.025); try { v.src.stop(t + 0.15); } catch { /* already stopped */ }
  }
  /** A recording of the sound, never the one used last time. @param {Name} name @returns {Recipe} */
  take(name) {
    if (!(name in TAKES)) return /** @type {Recipe} */ (name);
    const takes = TAKES[/** @type {keyof typeof TAKES} */ (name)], was = this.took.get(name); let i = Math.floor(Math.random() * (was === undefined ? takes.length : takes.length - 1));
    if (was !== undefined && i >= was) i++; this.took.set(name, i); return takes[i];
  }

  /** How a point at sea sounds from the camera. @param {number} x @param {number} z */
  place(x, z) {
    const { cam, camera } = this.game.view, dx = x - cam.x, dz = z - cam.z, d = Math.hypot(dx, dz, cam.H * 0.5);
    return { d, pan: clamp(dx / (cam.H * camera.aspect * 0.5), -1, 1) * 0.75, gain: 1 / (1 + (d / 700) ** 1.25), cut: 900 + 17000 * Math.exp(-d / 2600) };
  }
  /** Something happening at sea. Far things are quiet, dull and late; `floor` keeps what matters audible. @param {Name} name @param {{ x: number, z: number }} at @param {Shot & { floor?: number }} [o] */
  at(name, at, { gain = 1, floor = 0, rate = 1, delay = 0, every, hold } = {}) {
    const p = this.place(at.x, at.z); this.play(name, { gain: gain * Math.max(p.gain, floor), pan: p.pan, cut: p.cut, rate: rate * (0.96 + Math.random() * 0.08), delay: delay + Math.min(0.7, p.d / 3200), space: 0.12 + 0.4 * Math.min(1, p.d / 3000), every, bus: this.rig?.world, hold });
  }
  /**
   * A missile or rocket leaving. A volley is one roar: the ones after the first only crack out of
   * their cells, or four full launches a beat apart would sound like an echo of each other.
   * @param {GameEvent} e a `launch` event
   */
  launch(e) {
    const name = e.kind === 'torpedo' ? 'tube' : e.kind === 'sam' ? 'sam' : 'launch', now = this.game.session.time, key = `${name}${e.unit}`;
    const volley = name !== 'tube' && e.unit !== undefined && now - (this.launched.get(key) ?? -Infinity) < RIPPLE; if (e.unit !== undefined) this.launched.set(key, now);
    this.at(name, /** @type {any} */ (e), { gain: (name === 'sam' ? 0.7 : 0.95) * (volley ? 0.75 : 1), floor: 0.1, hold: volley ? 0.45 : 0 });
  }

  /** @param {GameEvent} e */
  handle(e) {
    const s = this.game.session, own = e.unit !== undefined && s.units.some((u) => u.id === e.unit), near = e.x !== undefined && s.units.some((u) => dist(u, /** @type {any} */ (e)) < 2600);
    switch (e.type) {
      case 'boom':
        if (near || own) this.heat = 22;
        if (e.kind === 'torpedo') { this.at('boomSea', /** @type {any} */ (e), { gain: 1.3, floor: 0.35 }); this.dip(); } else if (e.kind === 'missile') { this.at('boomHull', /** @type {any} */ (e), { gain: 1.2, floor: own ? 0.4 : 0.25 }); this.dip(); }
        else if (e.kind === 'shell') this.at('boomShell', /** @type {any} */ (e), { gain: 0.75, floor: own ? 0.25 : 0.1 }); else if (e.kind === 'air') this.at('boomAir', /** @type {any} */ (e), { gain: 0.95 * (e.size ?? 1), floor: 0.08 });
        else this.at('dirt', /** @type {any} */ (e), { gain: 0.8, floor: 0.1 }); break;
      case 'splash': if (e.land) this.at('dirt', /** @type {any} */ (e), { gain: 0.4 }); else this.at('splash', /** @type {any} */ (e), { gain: 0.55 * (e.size ?? 1) }); break;
      case 'launch': this.launch(e); if (e.kind === 'sam') this.heat = 22; break;
      case 'shell': if (e.kind === 'buoy') { this.at('thunk', /** @type {any} */ (e), { gain: 0.8, floor: 0.1 }); this.at('plop', { x: e.tx, z: e.tz }, { gain: 0.8, delay: e.T / (s.latest?.scale ?? 1) }); } else { this.at('gun', /** @type {any} */ (e), e.heavy ? { gain: 1, floor: 0.14, rate: 0.62, every: 0.15 } : { gain: 0.8, floor: 0.06 }); if (near) this.heat = Math.max(this.heat, 12); } break;
      case 'turret': this.at('turret', /** @type {any} */ (e), { gain: 0.6, floor: 0.1, every: 0.2 }); this.heat = 22; break;
      case 'decoy': this.at('fizz', /** @type {any} */ (e), { gain: 0.6, floor: 0.12 }); break;
      case 'ping': this.at(e.own === s.welcome?.side ? 'ping' : 'pingFoe', /** @type {any} */ (e), { gain: 0.8, floor: 0.3, every: 0.4, rate: e.air ? 1.2 : 1 }); break;
      case 'sunk': this.at('sinking', /** @type {any} */ (e), { gain: 1, floor: 0.35, delay: 0.7 }); if (e.depth < 20) this.at('boomHull', /** @type {any} */ (e), { gain: 1.3, floor: 0.35 }); this.dip(); break;
      case 'log': if (e.level === 'warn') this.play('notice', { gain: 0.4, every: 1.5 }); break;
    }
  }
  /** Music steps back for a moment under a heavy blast. */
  dip() { const r = this.rig; if (!r) return; const g = r.duck.gain, t = r.ctx.currentTime; g.cancelScheduledValues(t); g.setTargetAtTime(0.45, t, 0.03); g.setTargetAtTime(1, t + 0.7, 0.7); }

  // ---- every frame

  look() {
    const g = this.game, d = g.diving;
    return { picked: g.selected.join(), fish: g.fish, target: g.target, arm: g.arm, mode: g.mode, pattern: g.pattern, salvo: g.salvos.get(g.selected[0]) ?? 1, dive: d ? d.depth : null, contacts: new Set(g.session.contacts.map((c) => c.id)), goals: g.session.latest?.objectives.map((o) => o.state).join() ?? '', tubes: new Map(g.units.map((u) => [u.id, u.tubes.filter((t) => t >= 1).length])) };
  }

  /** @param {number} dt real seconds */
  update(dt) {
    const r = this.rig, g = this.game, s = g.session, orders = this.orders; this.orders = []; if (!r) return;
    const now = this.look(), was = this.was; this.was = now;
    if (was && !g.menu) { this.console(was, now, orders); }
    this.mood(dt); this.sea(dt); this.vessels(); r.score.tick();
    const paused = !!s.latest?.paused && !g.menu;
    if (paused !== this.paused) { this.paused = paused; const t = r.ctx.currentTime; r.world.gain.setTargetAtTime(paused ? 0 : 1, t, 0.08); r.veil.frequency.setTargetAtTime(paused ? 750 : 20000, t, paused ? 0.06 : 0.2); this.play('panel', { gain: 0.7, rate: paused ? 0.8 : 1.15 }); }
  }

  /** The console answers what the player does. @param {ReturnType<Sound['look']>} was @param {ReturnType<Sound['look']>} now @param {Command[]} orders */
  console(was, now, orders) {
    const g = this.game, fired = orders.some((o) => o.type === 'torpedo' || o.type === 'missile' || o.type === 'buoy' || o.type === 'gun' || o.type === 'helo');
    if (now.picked !== was.picked && now.picked) this.play('select', { gain: 0.42, rate: g.selected.length > 1 ? 1.335 : [1, 1.1225, 1.26][g.units.findIndex((u) => u.id === g.selected[0])] ?? 1 });
    if (now.fish !== was.fish && now.fish !== null) this.play('select', { gain: 0.42, rate: 1.5 });
    if (now.target !== was.target && now.target !== null) this.play('select', { gain: 0.42, rate: 0.75 });
    if (now.arm !== was.arm) { if (now.arm) this.play('arm', { gain: 0.55, rate: { torpedo: 0.84, missile: 1, gun: 0.75, buoy: 1.19, helo: 1.335 }[now.arm] }); else if (!fired) this.play('disarm', { gain: 0.45 }); }
    else if (now.mode !== was.mode) this.play('toggle', { gain: 0.6, rate: { direct: 1.1, search: 1, wait: 0.88 }[now.mode] }); else if (now.pattern !== was.pattern) this.play('notch', { gain: 0.7 });
    if (now.salvo !== was.salvo && now.picked === was.picked) this.play('notch', { gain: 0.7, rate: 0.9 + 0.04 * now.salvo });
    // The depth line clicks every ten metres, lower as it goes down, and rings at the marked depths.
    if (now.dive !== null && now.dive !== was.dive) {
      if (DEPTH_STOPS.some((d) => d.depth === now.dive)) this.play('snap', { gain: 0.5, rate: lerp(1.2, 0.6, now.dive / 320) });
      else if (was.dive !== null && Math.floor(now.dive / 10) !== Math.floor(was.dive / 10)) this.play('notch', { gain: 0.55, rate: lerp(1.5, 0.6, now.dive / 320) });
    }
    for (const type of new Set(orders.map((o) => o.type))) {
      const o = /** @type {any} */ (orders.find((c) => c.type === type));
      if (type === 'move' || type === 'steer' || type === 'wake') this.play('order', { gain: 0.5, rate: o.queue ? 1.1225 : 1 });
      else if (type === 'speed') { const rate = [0.75, 0.84, 1, 1.19][o.level] ?? 1; this.play('bell', { gain: 0.32, rate }); if (o.level) this.play('bell', { gain: 0.4, rate, delay: 0.17, every: 0 }); }
      else if (type === 'depth') { const u = g.units.find((v) => v.id === o.unit); this.play('vent', { gain: 0.4, rate: u && o.depth < u.depth ? 1.3 : 0.9 }); }
      else if (type === 'helo') this.play('order', { gain: 0.5, rate: 1.26 }); else if (type === 'recall') this.play('order', { gain: 0.5, rate: 0.84 });
      else if (type === 'tow') { this.play('toggle', { gain: 0.6, rate: o.on ? 1 : 0.88 }); this.play('vent', { gain: 0.18, rate: o.on ? 0.7 : 0.9 }); }
      else if (type === 'crew') this.play('toggle', { gain: 0.6, rate: o.on ? 1.1 : 0.88 });
      else if (type === 'stop' || type === 'ceasefire') this.play('disarm', { gain: 0.5 }); else if (type === 'radar' || type === 'posture' || type === 'gun') this.play('toggle', { gain: 0.6 });
    }
    for (const c of g.session.contacts) if (!was.contacts.has(c.id)) this.play('contact', { gain: 0.5, pan: this.place(c.x, c.z).pan, every: 0.8 });
    for (const [id, n] of now.tubes) if (n > (was.tubes.get(id) ?? n)) this.play('loaded', { gain: g.selected.includes(id) ? 0.5 : 0.2, every: 0.25 });
    if (now.goals !== was.goals && was.goals) this.play(now.goals.split('done').length > was.goals.split('done').length ? 'done' : 'notice', { gain: 0.6 });
  }

  /** Follows how dangerous it is, sounds alarms and tells the score. @param {number} dt */
  mood(dt) {
    const s = this.game.session, last = s.latest, r = this.rig; if (!last || !r) return;
    if (last.result && !this.ended) { this.ended = true; r.score.set(last.result === 'win' ? 'won' : 'lost'); }
    if (this.ended || this.game.menu || last.paused) return;
    let fish = Infinity, air = Infinity;
    for (const w of s.weapons) if (!w.own && (w.kind === 'torpedo' || w.kind === 'missile')) for (const u of s.units) { const d = dist(u, w); if (w.kind === 'torpedo') fish = Math.min(fish, d); else air = Math.min(air, d); }
    const threat = fish < 4200 || air < 5200, a = this.alarm;
    if (threat) {
      this.heat = 22; a.for += dt; a.wait -= dt;
      // Loud at first, then it makes room. The closer it is, the faster it calls.
      if (a.wait <= 0) { const f = fish < 4200 && (air >= 5200 || fish / 74 < air / 300), near = f ? 1 - fish / 4200 : 1 - air / 5200; this.play(f ? 'alarmFish' : 'alarmAir', { gain: a.for < 5 ? 0.42 : 0.2 + 0.16 * near }); a.wait = f ? lerp(2.4, 0.85, near) : lerp(1.7, 0.6, near); }
    } else { a.for = 0; a.wait = 0; }
    if (s.weapons.some((w) => w.own && (w.kind === 'missile' || (w.kind === 'torpedo' && w.state !== 'sleep'))) || s.contacts.some((c) => c.live && s.units.some((u) => dist(u, c) < 4000))) this.watch = 14;
    this.heat -= dt; this.watch -= dt; r.score.set(this.heat > 0 ? 'battle' : this.watch > 0 ? 'alert' : 'calm');
  }

  /** Wind, waves and wildlife, by height and by what is in view. @param {number} dt */
  sea(dt) {
    const r = this.rig, g = this.game; if (!r) return; const { cam, camera } = g.view, H = cam.H, lead = g.lead, sub = !g.menu && lead && UNITS[lead.cls].sub ? lead.depth : 0, k = this.shore, b = r.beds;
    this.under += (smoothstep(4, 22, sub) * (1 - smoothstep(3500, 9000, H)) - this.under) * Math.min(1, dt * 2.5); const u = this.under;
    if ((k.wait -= dt) <= 0) {
      k.wait = 0.3; let land = 0, side = 0; const n = 7, m = 5;
      for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const fx = (i + 0.5) / n - 0.5, x = cam.x + fx * H * camera.aspect, z = cam.z + ((j + 0.5) / m - 0.5) * H; if (Math.max(Math.abs(x), Math.abs(z)) < g.terrain.size / 2 && g.terrain.height(x, z) > -3) { land++; side += fx; } }
      const f = land / (n * m); k.near = Math.min(1, f * 5) * (f > 0.9 ? 0.4 : 1); k.pan = land ? (side / land) * 1.2 : 0;
      b.sea.set(0.2 * (1 - smoothstep(500, 9000, H)) * (1 - 0.85 * u), 0, 1, 0.6); b.surf.set(0.5 * k.near * (1 - smoothstep(700, 4600, H)) * (1 - 0.8 * u), k.pan, 1, 0.8);
      b.wind.set((0.03 + 0.15 * smoothstep(1500, 6000, H)) * (1 - 0.7 * smoothstep(9000, 18000, H)) * (1 - 0.95 * u), 0, 1, 0.8); b.deep.set(0.42 * u, 0, lerp(1.05, 0.8, clamp(sub / 320, 0, 1)), 0.6);
      r.ear.frequency.setTargetAtTime(lerp(20000, 1900, Math.sqrt(u)), r.ctx.currentTime, 0.2);
    }
    if ((this.gullIn -= dt) <= 0) { this.gullIn = 6 + Math.random() * 13; if (k.near > 0.1 && H < 3200 && u < 0.3) this.play('gull', { gain: 0.1 * (1 - H / 4200) * (0.6 + Math.random() * 0.6), pan: k.pan + (Math.random() - 0.5), rate: 0.92 + Math.random() * 0.2, space: 0.35, bus: r.air }); }
    if ((this.creakIn -= dt) <= 0) { this.creakIn = 8 + Math.random() * 16; if (u > 0.5 && sub > 120) this.play('creak', { gain: 0.1 + 0.28 * (sub / 320), pan: Math.random() - 0.5, rate: 0.8 + Math.random() * 0.35, space: 0.4, bus: r.air }); }
  }

  /** One loop per kind of machinery, placed where most of it is. */
  vessels() {
    const r = this.rig, s = this.game.session, u = this.under; if (!r) return;
    const sum = () => ({ level: 0, pan: 0, rate: 0 }), engine = sum(), wash = sum(), rocket = sum(), screw = sum(), rotor = sum();
    const add = (/** @type {ReturnType<typeof sum>} */ t, /** @type {number} */ g, /** @type {number} */ pan, /** @type {number} */ rate) => { t.level += g; t.pan += pan * g; t.rate += rate * g; };
    for (const v of [...s.units, ...s.contacts]) {
      if (!v.cls || isFort(v.cls) || ('err' in v && v.err > FIX_ERROR + 15)) continue;
      const spec = UNITS[v.cls], p = this.place(v.x, v.z), load = clamp(v.v / (spec.knots * KNOT), 0, 1), dry = 1 - smoothstep(3, 14, v.depth), heft = (150 / spec.length) ** 0.35;
      add(engine, p.gain * (0.12 + 0.5 * load) * (spec.sub ? 0.25 + 0.35 * u : dry), p.pan, (0.72 + 0.7 * load) * heft); add(wash, p.gain * load ** 1.4 * 0.75 * dry, p.pan, 0.85 + 0.35 * load);
    }
    for (const w of s.weapons) { if (w.kind === 'missile' || w.kind === 'sam') { const p = this.place(w.x, w.z); add(rocket, p.gain * 0.6, p.pan, w.kind === 'sam' ? 1.25 : 1); } else if (w.kind === 'torpedo' && w.state !== 'sleep') { const p = this.place(w.x, w.z); add(screw, p.gain * (0.16 + 0.3 * u), p.pan, 1); } else if (w.kind === 'helo' && !w.err) { const p = this.place(w.x, w.z); add(rotor, p.gain * 0.55, p.pan, 1 + 0.0006 * (w.v ?? 0)); } }
    for (const [bed, t, max] of /** @type {const} */ ([[r.beds.engine, engine, 0.5], [r.beds.wash, wash, 0.5], [r.beds.rocket, rocket, 0.6], [r.beds.screw, screw, 0.35], [r.beds.rotor, rotor, 0.45]])) bed.set(Math.min(max, t.level), t.level ? t.pan / t.level : 0, t.level ? t.rate / t.level : 1, 0.15);
  }
}
