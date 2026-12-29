import { clamp, lerp, rng, smoothstep, TAU } from '../../shared/math.js';
import { attack, brown, bubbles, decay, Filter, finish, loop, mix, pink, RATE, struck, tone } from './dsp.js';

/**
 * Every sound in the game, made from scratch. A recipe returns one channel, or two for stereo.
 * Names ending in a number are takes of the same sound; `play('gun')` picks one of gun1, gun2...
 */
/** @typedef {Float32Array<ArrayBuffer>} Wave */

/** @param {number} midi */
export const hertz = (midi) => 440 * 2 ** ((midi - 69) / 12);

/**
 * Explosion: a crack, a body that closes down, a falling thump and a long tail.
 * @param {number} seed @param {{ T: number, hi: number, lo: number, fall: number, thump: number, bright: number, dark: number, close: number, body: number, tail: number, crack?: number, drive?: number, debris?: number }} o
 */
function blast(seed, o) {
  const r = rng(seed), low = brown(r), a = new Filter(), b = new Filter(), c = new Filter(); let p = 0;
  const s = tone(o.T, (t) => {
    const w = r() * 2 - 1; p += (TAU * (o.lo + (o.hi - o.lo) * decay(t, o.fall))) / RATE;
    const crack = a.run(w, 1800).high * decay(t, 60) * (o.crack ?? 1), body = b.run(w, o.dark + (o.bright - o.dark) * decay(t, o.close), 0.8).low * decay(t, o.body) * 2.2;
    const tail = c.run(low(), 320).low * decay(t, o.tail) * attack(t, 0.08) * (1.1 + 0.5 * Math.sin(t * 9 + Math.sin(t * 5.3) * 2));
    return Math.tanh((crack + body + Math.sin(p) * decay(t, o.thump) * 1.5 + tail * 0.9) * (o.drive ?? 1.5));
  });
  for (let i = 0; i < (o.debris ?? 0); i++) { const f = new Filter(), hz = 700 + r() * 2600, k = 30 + r() * 60; mix(s, tone(0.12, (t) => f.run(r() * 2 - 1, hz, 2.5).band * decay(t, k)), 0.12 + r() ** 1.5 * (o.T - 0.6), 0.1 + r() * 0.22); }
  return finish(s, 0.95);
}

/** Water thrown up and falling back. @param {number} seed @param {number} T @param {number} hz @param {number} rise @param {number} drops */
function water(seed, T, hz, rise, drops) {
  const r = rng(seed), a = new Filter(), b = new Filter(), fade = 5 / T;
  const s = tone(T, (t) => { const w = r() * 2 - 1, e = attack(t, rise) * decay(Math.max(0, t - rise), fade); return (a.run(w, hz * (0.55 + 0.6 * e), 0.8).band * 1.4 + b.run(w, hz * 3).high * 0.22 * e) * e; });
  mix(s, bubbles(T, drops, r, 420, 1900), 0, 0.16);
  return finish(s, 0.85);
}

/** Rocket leaving its cell: a crack, then a roar that climbs away. @param {number} seed @param {number} T @param {number} hz */
function rocket(seed, T, hz) {
  const r = rng(seed), low = brown(r), a = new Filter(), b = new Filter(), c = new Filter();
  return finish(tone(T, (t) => {
    const w = r() * 2 - 1, up = attack(t, 0.09) * decay(Math.max(0, t - 0.35), 3.4 / T), flutter = 0.75 + 0.5 * c.run(low(), 24).low;
    const roar = a.run(w, lerp(hz, hz * 0.22, smoothstep(0.1, T, t)), 0.9).low, hiss = b.run(w, 3600).high * 0.18 * decay(t, 1.8);
    return Math.tanh((roar * 1.7 + hiss) * up * flutter * 2 + b.high * decay(t, 45) * 0.8 + Math.sin(TAU * 62 * t) * decay(t, 7) * 0.7);
  }), 0.9);
}

/** Steel under load. @param {number} seed @param {number} T @param {number} hz @param {number} strain */
function groan(seed, T, hz, strain) {
  const r = rng(seed), wander = brown(r), slow = new Filter(), bands = [3.1, 5.3, 8.7, 13.1].map((m) => ({ f: new Filter(), m: m * (0.94 + r() * 0.12) })); let p = 0;
  return finish(tone(T, (t) => {
    const w = slow.run(wander(), 5).low; p += (hz * (1 + w * strain * 2.2 + 0.25 * Math.sin((Math.PI * t) / T))) / RATE;
    // A slipping contact: short pulses that ring the plates around them.
    const saw = (p % 1) * 2 - 1, grip = saw ** 5; let v = 0; for (const b of bands) v += b.f.run(grip, hz * b.m * (1 + w * 0.5), 14).band;
    return v * Math.sin((Math.PI * t) / T) ** 0.7 * (0.6 + 1.2 * Math.abs(w));
  }), 0.85);
}

/** @param {number} seed @param {number} calls @param {number} pitch */
function gull(seed, calls, pitch) {
  const r = rng(seed), s = new Float32Array(Math.round((calls * 0.42 + 0.5) * RATE)); let at = 0;
  for (let i = 0; i < calls; i++) {
    const T = 0.24 + r() * 0.16, f = pitch * (1.08 - i * 0.035), n = new Filter(); let p = 0;
    mix(s, tone(T, (t) => { const k = t / T, hz = f * (0.72 + 0.55 * Math.sin(Math.PI * k ** 0.6) - 0.22 * k); p += (TAU * hz) / RATE; const buzz = Math.sin(p) + 0.6 * Math.sin(2 * p) + 0.42 * Math.sin(3 * p + 0.4) + 0.2 * Math.sin(4 * p); return (buzz + n.run(r() * 2 - 1, hz * 2, 3).band * 0.5) * Math.sin(Math.PI * k) ** 0.8; }), at, 1 - i * 0.12);
    at += T + 0.06 + r() * 0.1;
  }
  return finish(s, 0.8);
}

/** Two channels of the same recipe that do not match, so it sounds wide. @param {(seed: number) => Wave} f @param {number} seed @returns {[Wave, Wave]} */
const wide = (f, seed) => [f(seed), f(seed + 1000)];

/** @param {number} T @param {number} f0 @param {number} f1 @param {number} k */
const chirp = (T, f0, f1, k) => { let p = 0; return tone(T, (t) => { p += (TAU * lerp(f0, f1, Math.min(1, t / T))) / RATE; return Math.sin(p) * attack(t, 0.003) * decay(t, k); }); };
/** Glassy note: soft start, clear ring. @param {number} midi @param {number} T @param {number} k */
const glass = (midi, T, k) => struck(T, hertz(midi), [[1, 1, k], [2.01, 0.28, k * 1.6], [3.02, 0.1, k * 3], [5.4, 0.07, k * 7]]);
/** Short mechanical contact. @param {number} seed @param {number} hz @param {number} k */
const click = (seed, hz, k) => { const r = rng(seed), f = new Filter(); return tone(0.09, (t) => f.run(r() * 2 - 1, hz, 3).band * decay(t, k)); };
/** @param {number} T @param {...[wave: Wave, at: number, gain: number]} parts */
const stack = (T, ...parts) => { const s = tone(T, () => 0); for (const [w, at, g] of parts) mix(s, w, at, g); return s; };

export const RECIPES = {
  // ---- console
  tap: () => finish(stack(0.12, [click(1, 2600, 90), 0, 1], [chirp(0.05, 900, 700, 60), 0, 0.35]), 0.5),
  toggle: () => finish(stack(0.2, [click(2, 1500, 80), 0, 1], [click(3, 2500, 100), 0.055, 0.8], [chirp(0.06, 260, 190, 40), 0.055, 0.6]), 0.55),
  notch: () => finish(stack(0.07, [click(4, 1900, 150), 0, 1], [chirp(0.05, 620, 560, 80), 0, 0.5]), 0.4),
  snap: () => finish(stack(0.7, [click(5, 2200, 110), 0, 0.5], [glass(86, 0.7, 6), 0, 0.7]), 0.5),
  select: () => finish(stack(0.8, [glass(74, 0.8, 6), 0, 0.8], [glass(81, 0.7, 6), 0.045, 0.6]), 0.5),
  arm: () => finish(stack(0.6, [click(6, 1200, 70), 0, 1], [click(7, 2300, 90), 0.07, 0.9], [glass(81, 0.5, 8), 0.07, 0.4], [glass(88, 0.45, 8), 0.13, 0.35]), 0.55),
  disarm: () => finish(stack(0.4, [click(8, 2100, 90), 0, 0.8], [click(9, 1100, 70), 0.06, 1], [glass(76, 0.3, 14), 0.05, 0.3]), 0.45),
  // A drop of water, then a note: the order went in.
  order: () => finish(stack(0.9, [chirp(0.07, 480, 1250, 22), 0, 1], [glass(78, 0.8, 5.5), 0.06, 0.4], [glass(85, 0.7, 6), 0.12, 0.26]), 0.5),
  // Brass bell of the engine order telegraph.
  bell: () => finish(struck(1.6, 1174.7, [[0.5, 0.22, 2.2], [1, 1, 3], [1.19, 0.4, 4], [1.5, 0.28, 5], [2, 0.55, 5], [2.74, 0.32, 8], [3.76, 0.2, 12], [5.1, 0.12, 18]]), 0.5),
  vent: () => { const r = rng(20), a = new Filter(), s = tone(2.2, (t) => a.run(r() * 2 - 1, lerp(2400, 420, smoothstep(0, 1.6, t)), 0.8).band * attack(t, 0.05) * decay(t, 2)); mix(s, bubbles(2.2, 70, r, 140, 700), 0.1, 0.3); return finish(s, 0.6); },
  loaded: () => finish(stack(0.7, [struck(0.7, 172, [[1, 1, 12], [1.83, 0.6, 14], [2.9, 0.5, 17], [4.6, 0.35, 22], [7.1, 0.22, 30]]), 0.1, 0.9], [click(10, 900, 60), 0, 0.8], [click(11, 1700, 70), 0.1, 1.2], [chirp(0.14, 120, 70, 20), 0.1, 1]), 0.6),
  contact: () => finish(stack(1, [glass(81, 0.5, 9), 0, 0.8], [glass(86, 0.9, 5), 0.1, 0.8], [glass(86, 0.6, 8), 0.34, 0.18]), 0.5),
  notice: () => finish(stack(0.7, [glass(76, 0.6, 8), 0, 0.7], [glass(71, 0.6, 7), 0.13, 0.8]), 0.5),
  done: () => finish(stack(1.8, [glass(74, 1.2, 4), 0, 0.7], [glass(78, 1.2, 4), 0.11, 0.7], [glass(81, 1.2, 4), 0.22, 0.7], [glass(86, 1.5, 3), 0.33, 0.8]), 0.6),
  panel: () => { const r = rng(21), a = new Filter(); return finish(stack(0.35, [tone(0.3, (t) => a.run(r() * 2 - 1, lerp(700, 2600, t / 0.3), 1).band * Math.sin((Math.PI * t) / 0.3) ** 2), 0, 1], [glass(83, 0.3, 14), 0.04, 0.14]), 0.35); },
  // Threat alarms. Clear without being harsh: rounded waves, no screaming highs.
  alarmFish: () => { let p = 0; return finish(tone(0.62, (t) => { const u = t % 0.31, hz = lerp(560, 860, smoothstep(0, 0.24, u)); p += (TAU * hz) / RATE; return Math.tanh(1.7 * Math.sin(p) + 0.35 * Math.sin(3 * p)) * attack(u, 0.02) * (u > 0.24 ? Math.max(0, 1 - (u - 0.24) / 0.05) : 1); }), 0.5); },
  alarmAir: () => finish(tone(0.42, (t) => { const u = t % 0.14, on = u < 0.085; return Math.tanh(1.6 * Math.sin(TAU * 1046.5 * t) + 0.25 * Math.sin(TAU * 3139.5 * t)) * (on ? attack(u, 0.008) * Math.min(1, (0.085 - u) / 0.012) : 0); }), 0.42),

  // ---- sonar
  ping: () => { const s = tone(3.4, (t) => Math.sin(TAU * (1174.7 * t - 14 * t * t)) * attack(t, 0.006) * (t < 0.11 ? 1 : decay(t - 0.11, 3.4) * 0.62)); const dry = s.slice(); for (const [at, g] of [[0.23, 0.2], [0.41, 0.15], [0.67, 0.12], [1.02, 0.08]]) mix(s, dry, at, g); return finish(s, 0.7); },
  pingFoe: () => { const s = tone(3.2, (t) => Math.sin(TAU * (740 * t + 9 * t * t)) * attack(t, 0.05) * (t < 0.3 ? 1 : decay(t - 0.3, 3) * 0.6)); const dry = s.slice(); for (const [at, g] of [[0.31, 0.22], [0.58, 0.16], [0.97, 0.1]]) mix(s, dry, at, g); return finish(s, 0.7); },

  // ---- weapons
  gun1: () => blast(101, { T: 1.9, hi: 190, lo: 46, fall: 26, thump: 9, bright: 5200, dark: 240, close: 16, body: 10, tail: 2.8, crack: 1.6, drive: 2.4 }),
  gun2: () => blast(102, { T: 1.9, hi: 175, lo: 43, fall: 23, thump: 8.5, bright: 4600, dark: 220, close: 14, body: 9, tail: 2.6, crack: 1.5, drive: 2.4 }),
  turret: () => { const r = rng(110), a = new Filter(), b = new Filter(); return finish(tone(0.36, (t) => { const u = (t * 74) % 1, on = t < 0.27 ? 1 : decay(t - 0.27, 40), w = r() * 2 - 1; return Math.tanh((a.run(w * decay(u, 7), 2100, 0.9).low * 2.4 + Math.sin(TAU * 148 * t) * decay(u, 5) + b.run(w, 420, 6).band * 0.25) * 1.6) * attack(t, 0.008) * on; }), 0.75); },
  launch1: () => rocket(120, 3.4, 3000), launch2: () => rocket(121, 3.2, 3300),
  sam1: () => rocket(125, 1.9, 5200), sam2: () => rocket(126, 1.8, 5600),
  tube: () => { const r = rng(130), a = new Filter(), s = tone(1.8, (t) => a.run(r() * 2 - 1, lerp(1700, 260, smoothstep(0, 0.5, t)), 0.8).low * attack(t, 0.012) * decay(t, 5) * 1.6 + Math.sin(TAU * (78 * t - 18 * t * t)) * decay(t, 9)); mix(s, bubbles(1.8, 55, r, 180, 900), 0.12, 0.3); return finish(s, 0.8); },
  thunk: () => finish(stack(0.6, [chirp(0.3, 210, 88, 13), 0, 1], [click(140, 700, 40), 0, 1.2], [water(141, 0.5, 1900, 0.01, 0), 0, 0.25]), 0.65),
  boomHull: () => blast(150, { T: 4.2, hi: 125, lo: 31, fall: 9, thump: 2.6, bright: 6200, dark: 130, close: 5, body: 2.7, tail: 1, crack: 1.4, drive: 2, debris: 16 }),
  boomShell1: () => blast(151, { T: 1.8, hi: 150, lo: 48, fall: 18, thump: 7, bright: 4200, dark: 260, close: 11, body: 7, tail: 2.6, drive: 1.9, debris: 5 }),
  boomShell2: () => blast(152, { T: 1.8, hi: 138, lo: 44, fall: 16, thump: 6.5, bright: 3900, dark: 240, close: 10, body: 6.4, tail: 2.5, drive: 1.9, debris: 6 }),
  boomAir1: () => blast(153, { T: 2.6, hi: 105, lo: 42, fall: 14, thump: 7, bright: 7200, dark: 420, close: 7, body: 4.4, tail: 1.6, crack: 1.8, drive: 1.6, debris: 13 }),
  boomAir2: () => blast(154, { T: 2.6, hi: 98, lo: 40, fall: 13, thump: 6.5, bright: 6600, dark: 390, close: 6.5, body: 4.1, tail: 1.6, crack: 1.7, drive: 1.6, debris: 11 }),
  // Under water first the thud, then the column comes up and falls back.
  boomSea: () => { const s = blast(155, { T: 4.8, hi: 78, lo: 27, fall: 5, thump: 1.7, bright: 900, dark: 90, close: 4, body: 2, tail: 0.85, crack: 0.15, drive: 1.9 }); mix(s, water(156, 3.6, 1500, 0.35, 90), 0.22, 0.5); mix(s, bubbles(4, 60, rng(157), 90, 420), 0.7, 0.2); return finish(s, 0.95); },
  splash1: () => water(160, 1.5, 1500, 0.03, 24), splash2: () => water(161, 1.3, 1800, 0.025, 20), splash3: () => water(162, 1.7, 1300, 0.04, 28),
  plop: () => finish(stack(0.7, [chirp(0.1, 260, 760, 18), 0, 0.9], [water(163, 0.6, 1700, 0.02, 12), 0.02, 0.5]), 0.55),
  dirt: () => blast(164, { T: 1.4, hi: 110, lo: 45, fall: 16, thump: 8, bright: 2200, dark: 200, close: 10, body: 6, tail: 3, crack: 0.5, drive: 1.6, debris: 10 }),
  fizz: () => { const r = rng(165), a = new Filter(), s = tone(3.2, (t) => a.run(r() * 2 - 1, 3400, 1).band * attack(t, 0.1) * decay(t, 1.3) * 0.5); mix(s, bubbles(3.2, 260, r, 700, 3800), 0, 0.35); return finish(s, 0.55); },
  sinking: () => { const s = groan(170, 6, 44, 0.8); mix(s, groan(171, 3.4, 61, 1), 1.9, 0.7); mix(s, bubbles(6, 190, rng(172), 70, 520), 0.8, 0.28); return finish(s, 0.85); },

  // ---- the world around
  creak1: () => groan(180, 1.9, 52, 0.7), creak2: () => groan(181, 1.4, 70, 0.9), creak3: () => groan(182, 2.4, 41, 0.6),
  gull1: () => gull(190, 3, 1250), gull2: () => gull(191, 5, 1120), gull3: () => gull(192, 2, 1360),
  // Loops. Each one repeats without a seam.
  sea: () => wide((seed) => { const r = rng(seed), n = pink(r), a = new Filter(), h = new Filter(), ph = r() * TAU; return loop(tone(13, (t) => { const swell = 0.62 + 0.24 * Math.sin((TAU * t) / 6 + ph) + 0.14 * Math.sin((TAU * t) / 4 + ph * 2); return h.run(a.run(n(), 700 + 1500 * swell).low, 260).high * swell; }), 1, 0.6); }, 200),
  surf: () => wide((seed) => { const r = rng(seed), n = pink(r), a = new Filter(), b = new Filter(), h = new Filter(), T = 15; return loop(tone(T + 1, (t) => { let e = 0.07; for (const [at, g] of [[0.6, 1], [5.4, 0.75], [10.1, 0.9]]) { const u = (t - at + T) % T; e += g * (u < 1.5 ? smoothstep(0, 1.5, u) ** 2 : decay(u - 1.5, 1.05)); } const w = n(); return (h.run(a.run(w, 700 + 3600 * e).low, 240).high + b.run(w, 3000).high * 0.9 * e) * e; }), 1, 0.7); }, 210),
  wind: () => wide((seed) => { const r = rng(seed), n = pink(r), a = new Filter(), ph = r() * TAU; return loop(tone(11, (t) => a.run(n(), 360 + 130 * Math.sin((TAU * t) / 5 + ph) + 70 * Math.sin((TAU * t) / 2.5 + ph * 3), 2.2).band * (0.7 + 0.3 * Math.sin((TAU * t) / 5 + ph))), 1, 0.6); }, 220),
  deep: () => wide((seed) => { const r = rng(seed), n = brown(r), a = new Filter(), b = new Filter(), ph = r() * TAU; const s = tone(13, (t) => a.run(n(), 170).low * 1.4 + b.run(n(), 520, 3).band * 0.12 * (0.5 + 0.5 * Math.sin((TAU * t) / 6 + ph)) + 0.1 * Math.sin(TAU * 55 * t + ph) * (0.6 + 0.4 * Math.sin((TAU * t) / 4)) + 0.05 * Math.sin(TAU * 82.5 * t)); mix(s, bubbles(12, 26, r, 160, 640), 0, 0.05); return loop(s, 1, 0.7); }, 230),
  engine: () => { const r = rng(240), n = brown(r), a = new Filter(), b = new Filter(); return loop(tone(4.5, (t) => { let v = 0; for (const [m, g] of [[1, 0.8], [2, 0.6], [3, 0.35], [4, 0.28], [6, 0.16], [9, 0.09]]) v += g * Math.sin(TAU * 38 * m * t + m); return a.run(v * (0.85 + 0.15 * Math.sin(TAU * 9.5 * t)), 420).low * 0.6 + b.run(n(), 260).low * 0.9 + 0.012 * Math.sin(TAU * 1216 * t); }), 0.5, 0.7); },
  wash: () => { const r = rng(250), n = pink(r), a = new Filter(), b = new Filter(), g = brown(r); return loop(tone(6.5, (t) => { const w = n(); return (a.run(w, 900, 0.7).band + b.run(w, 2800).high * 0.35) * (0.8 + 0.5 * clamp(g(), -1, 1)); }), 0.5, 0.6); },
  rocket: () => { const r = rng(260), low = brown(r), a = new Filter(), b = new Filter(); return loop(tone(3.5, (t) => { const w = r() * 2 - 1; return (a.run(w, 1100, 0.8).low * 1.2 + b.run(w, 3200).high * 0.12) * (0.8 + 0.6 * clamp(low(), -1, 1)); }), 0.5, 0.6); },
  screw: () => { const r = rng(270), a = new Filter(); return loop(tone(2.5, (t) => { const beat = 0.62 + 0.38 * Math.sin(TAU * 36 * t); return (0.4 * Math.sin(TAU * 820 * t) + 0.22 * Math.sin(TAU * 1236 * t) + 0.1 * Math.sin(TAU * 2060 * t) + a.run(r() * 2 - 1, 1500, 1.2).band * 0.5) * beat; }), 0.5, 0.5); },

  // Four blades slapping the air under a turbine.
  rotor: () => { const r = rng(280), a = new Filter(), b = new Filter(); return loop(tone(4, (t) => { const u = (t * 17) % 1, slap = attack(u, 0.12) * decay(Math.max(0, u - 0.12), 5), w = r() * 2 - 1; return a.run(w, 420 + 900 * slap, 0.9).low * (0.3 + 1.5 * slap) + Math.sin(TAU * 51 * t) * 0.45 * slap + b.run(w, 2900, 2).band * 0.08 + 0.022 * Math.sin(TAU * 1310 * t); }), 0.5, 0.6); },

  // ---- instruments, one pitch each; the score transposes them
  vibe67: () => vibe(67), vibe74: () => vibe(74), vibe81: () => vibe(81),
  wood55: () => wood(55), wood62: () => wood(62), wood69: () => wood(69), wood76: () => wood(76),
  bellA: () => { const hz = hertz(81); return finish(tone(3.2, (t) => Math.sin(TAU * hz * t + 1.1 * decay(t, 5) * Math.sin(TAU * hz * 3.5 * t)) * attack(t, 0.003) * decay(t, 1.7)), 0.7); },
  bass: () => { const hz = hertz(38), f = new Filter(); return finish(tone(2.6, (t) => f.run(Math.tanh(1.5 * (Math.sin(TAU * hz * t) + 0.45 * Math.sin(TAU * hz * 2 * t + 0.4) + 0.2 * Math.sin(TAU * hz * 3 * t))), 160 + 1100 * decay(t, 9)).low * attack(t, 0.006) * decay(t, 1.2)), 0.8); },
  kick: () => { let p = 0; const c = click(300, 1800, 160); return finish(mix(tone(0.4, (t) => { p += (TAU * (47 + 92 * decay(t, 34))) / RATE; return Math.sin(p) * decay(t, 9.5) * attack(t, 0.002); }), c, 0, 0.16), 0.85); },
  rim: () => finish(stack(0.12, [struck(0.12, 1680, [[1, 1, 60], [0.29, 0.6, 45], [1.62, 0.4, 80]]), 0, 1], [click(301, 2600, 130), 0, 0.6]), 0.6),
  shaker1: () => shaker(302, 0.09, 0.018), shaker2: () => shaker(303, 0.075, 0.012),
  hat: () => { const r = rng(304), f = new Filter(); return finish(tone(0.09, (t) => f.run(r() * 2 - 1, 7800, 0.8).high * decay(t, 55)), 0.45); },
  snare: () => { const r = rng(305), f = new Filter(); return finish(tone(0.32, (t) => f.run(r() * 2 - 1, 2300, 0.7).band * decay(t, 17) + 0.55 * Math.sin(TAU * (196 * t - 60 * t * t)) * decay(t, 26)), 0.7); },
  taiko1: () => drum(306, 98, 60), taiko2: () => drum(307, 134, 84),
  crash: () => { const r = rng(308), f = new Filter(), g = new Filter(); return finish(tone(3.2, (t) => { const w = r() * 2 - 1; let m = 0; for (const h of [2310, 3170, 4090, 5230, 6410]) m += Math.sin(TAU * h * t); return (f.run(w, 3600).high * 0.8 + g.run(w, 6200, 2).band * 0.5 + m * 0.035) * decay(t, 1.8) * attack(t, 0.003); }), 0.6); },
  swell: () => { const r = rng(309), f = new Filter(); return finish(tone(2.4, (t) => f.run(r() * 2 - 1, 3000 + 2600 * (t / 2.4)).high * (t < 2.2 ? (t / 2.2) ** 3 : 1 - (t - 2.2) / 0.2)), 0.5); },
  // Rooms: decaying noise for the convolvers.
  hall: () => wide((seed) => room(seed, 2.9, 2.1, 5200), 400), open: () => wide((seed) => room(seed, 2.2, 2.9, 2300), 410),
};
/** @typedef {keyof typeof RECIPES} Recipe */

/** Metal bar over a tube, with a slow tremolo. @param {number} midi */
function vibe(midi) { const s = struck(3, hertz(midi), [[1, 1, 1.9], [3.98, 0.17, 5], [9.9, 0.05, 16]]); for (let i = 0; i < s.length; i++) s[i] *= 1 + 0.13 * Math.sin((TAU * 4.8 * i) / RATE); return finish(mix(s, click(310 + midi, 1500, 120), 0, 0.05), 0.75); }
/** Wooden bar. @param {number} midi */
function wood(midi) { return finish(mix(struck(0.9, hertz(midi), [[1, 1, 7.5], [3.93, 0.24, 19], [9.2, 0.08, 45]]), click(320 + midi, 1100, 140), 0, 0.14), 0.75); }
/** @param {number} seed @param {number} T @param {number} rise */
function shaker(seed, T, rise) { const r = rng(seed), f = new Filter(); return finish(tone(T, (t) => f.run(r() * 2 - 1, 6200, 1).band * (t < rise ? t / rise : decay(t - rise, 45))), 0.4); }
/** @param {number} seed @param {number} hi @param {number} lo */
function drum(seed, hi, lo) { const r = rng(seed), f = new Filter(); let p = 0; return finish(tone(1.3, (t) => { p += (TAU * (lo + (hi - lo) * decay(t, 16))) / RATE; return Math.tanh(1.8 * (Math.sin(p) * decay(t, 4.6) + f.run(r() * 2 - 1, 900).low * decay(t, 24) * 0.9)); }), 0.9); }
/** @param {number} seed @param {number} T @param {number} k @param {number} hz */
function room(seed, T, k, hz) { const r = rng(seed), f = new Filter(); return finish(tone(T, (t) => f.run(r() * 2 - 1, 500 + hz * decay(t, 1.4)).low * decay(t, k) * attack(t, 0.012)), 0.5); }

/** @returns {Generator<{ name: Recipe, channels: Wave[] }>} */
export function* renderAll() {
  for (const name of /** @type {Recipe[]} */ (Object.keys(RECIPES))) { const w = RECIPES[name](); yield { name, channels: Array.isArray(w) ? w : [w] }; }
}
