import { TAU } from '../../shared/math.js';

/** Everything is rendered at this rate; the browser resamples to the sound card. */
export const RATE = 32000;

/** @param {number} t @param {number} k falls to 37% after 1/k seconds */
export const decay = (t, k) => Math.exp(-t * k);
/** @param {number} t @param {number} s rises over s seconds */
export const attack = (t, s) => (t < s ? t / s : 1);

/** State variable filter that stays stable while its cutoff moves. */
export class Filter {
  constructor() { this.a = 0; this.b = 0; this.low = 0; this.band = 0; this.high = 0; }
  /** @param {number} x @param {number} hz @param {number} [q] */
  run(x, hz, q = 0.7) {
    const g = Math.tan((Math.PI * Math.min(hz, RATE * 0.45)) / RATE), k = 1 / q, a1 = 1 / (1 + g * (g + k)), v3 = x - this.b, v1 = a1 * (this.a + g * v3), v2 = this.b + g * v1;
    this.a = 2 * v1 - this.a; this.b = 2 * v2 - this.b; this.low = v2; this.band = v1 * k; this.high = x - k * v1 - v2;
    return this;
  }
}

/** Noise with equal energy per octave. @param {() => number} r */
export function pink(r) {
  let a = 0, b = 0, c = 0;
  return () => { const w = r() * 2 - 1; a = 0.99765 * a + w * 0.099046; b = 0.963 * b + w * 0.2965164; c = 0.57 * c + w * 1.0526913; return (a + b + c + w * 0.1848) * 0.22; };
}
/** Low rumbling noise. @param {() => number} r */
export function brown(r) { let a = 0; return () => { a = a * 0.99 + (r() * 2 - 1) * 0.1; return a; }; }

/** Fills a buffer sample by sample. @param {number} seconds @param {(t: number) => number} f @returns {Float32Array<ArrayBuffer>} */
export function tone(seconds, f) { const s = new Float32Array(Math.round(seconds * RATE)); for (let i = 0; i < s.length; i++) s[i] = f(i / RATE); return s; }

/** Removes rumble below hearing, closes the end and sets the peak. @param {Float32Array<ArrayBuffer>} s @param {number} [peak] */
export function finish(s, peak = 0.9) {
  const f = new Filter(), n = s.length, out = Math.min(n, Math.round(RATE * 0.02));
  let top = 1e-6;
  for (let i = 0; i < n; i++) { s[i] = f.run(s[i], 22).high * (n - i < out ? (n - i) / out : 1); top = Math.max(top, Math.abs(s[i])); }
  for (let i = 0; i < n; i++) s[i] *= peak / top;
  return s;
}

/** Folds the extra tail over the start so the sound can repeat without a seam. @param {Float32Array<ArrayBuffer>} s @param {number} seconds length of the fold @param {number} [peak] */
export function loop(s, seconds, peak = 0.9) {
  const x = Math.round(seconds * RATE), n = s.length - x, o = s.slice(0, n); let top = 1e-6;
  for (let i = 0; i < x; i++) { const k = i / x; o[i] = s[i] * Math.sin((k * Math.PI) / 2) + s[n + i] * Math.cos((k * Math.PI) / 2); }
  for (const v of o) top = Math.max(top, Math.abs(v));
  for (let i = 0; i < n; i++) o[i] *= peak / top;
  return o;
}

/** Adds b into a. @param {Float32Array<ArrayBuffer>} a @param {Float32Array} b @param {number} [at] seconds @param {number} [gain] */
export function mix(a, b, at = 0, gain = 1) { const o = Math.round(at * RATE); for (let i = 0; i < b.length && i + o < a.length; i++) a[i + o] += b[i] * gain; return a; }

/** A struck body: sine partials that each ring and fade. @param {number} seconds @param {number} hz @param {[ratio: number, gain: number, fade: number][]} parts */
export function struck(seconds, hz, parts) {
  return tone(seconds, (t) => { let v = 0; for (const [r, g, k] of parts) if (hz * r < RATE * 0.45) v += Math.sin(TAU * hz * r * t) * g * decay(t, k); return v * attack(t, 0.002); });
}

/** Rising chirps, each one a bubble. @param {number} seconds @param {number} count @param {() => number} r @param {number} lo @param {number} hi */
export function bubbles(seconds, count, r, lo, hi) {
  const s = new Float32Array(Math.round(seconds * RATE));
  for (let n = 0; n < count; n++) {
    const T = 0.03 + r() * 0.1, f = lo * (hi / lo) ** r(), g = 0.3 + r() * 0.7; let p = 0;
    mix(s, tone(T, (t) => { p += (TAU * f * (1 + (t / T) * (0.4 + g))) / RATE; return Math.sin(p) * Math.sin((Math.PI * t) / T) * decay(t, 14); }), r() ** 1.4 * (seconds - T), g);
  }
  return s;
}
