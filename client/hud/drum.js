import { clamp } from '../../shared/math.js';
import { el, flag } from './kit.js';

/** How far a finger rolls the drum for one order, its radius and width, all in pixels, and the angle between two orders on it. */
const PITCH = 30, R = 38, WIDTH = 58, STEP = 0.7;
/** Pixels a finger may slip and still count as a tap. */
const SLIP = 7;
/** How long the drum waits for the ship to confirm an order before it goes back (ms). */
const PATIENCE = 2500;

/** How a drum rolls through a short list. It follows the finger, runs on after a flick and always stops on an entry. */
export class Roll {
  /** @param {number} top the last entry @param {(n: number) => void} pick @param {() => void} click an entry goes by under the finger */
  constructor(top, pick, click) {
    this.top = top; this.pick = pick; this.click = click;
    /** Where it stands and where it is rolling to, counted in entries, and how fast (per second). */
    this.at = 0; this.to = 0; this.v = 0;
    /** The finger on it. @type {{ id: number, y: number, from: number, moved: boolean, last: number, t: number, v: number } | null} */
    this.held = null;
    /** What was ordered and is not confirmed yet. @type {{ n: number, until: number } | null} */
    this.asked = null;
  }

  /** What the ship says it is doing. @param {number} n @param {number} t ms */
  show(n, t) {
    if (this.held) return;
    // Until the ship has heard the order it still reports the old one.
    if (this.asked && n !== this.asked.n && t < this.asked.until) return; this.asked = null; this.to = n;
  }
  /** Another ship: nothing rolls, it simply reads something else. @param {number} n */
  swap(n) { this.held = this.asked = null; this.at = this.to = n; this.v = 0; }
  /** @param {number} n @param {number} t */
  order(n, t) { n = clamp(n, 0, this.top); if (n === this.to) return; this.to = n; this.asked = { n, until: t + PATIENCE }; this.pick(n); }

  /** @param {number} id @param {number} y @param {number} t */
  press(id, y, t) { this.held = { id, y, from: this.at, moved: false, last: y, t, v: 0 }; this.v = 0; }
  /** @param {number} id @param {number} y @param {number} t */
  move(id, y, t) {
    const h = this.held; if (!h || h.id !== id) return; h.moved ||= Math.abs(y - h.y) > SLIP; if (!h.moved) return;
    const was = Math.round(this.at), top = this.top, raw = h.from + (h.y - y) / PITCH, dt = t - h.t;
    if (dt > 0) { h.v = h.v * 0.4 + ((h.last - y) / PITCH / dt) * 600; h.last = y; h.t = t; }
    this.at = raw < 0 ? raw * 0.3 : raw > top ? top + (raw - top) * 0.3 : raw; const now = Math.round(this.at); if (now !== was && now >= 0 && now <= top) this.click();
  }
  /** @param {number} id @param {number} t @param {number} [off] pixels from its middle to where a tap landed */
  lift(id, t, off = 0) {
    const h = this.held; if (!h || h.id !== id) return; this.held = null;
    if (!h.moved) { if (Math.abs(off) > R * 0.36) this.order(this.to + Math.sign(off), t); return; }
    if (t - h.t > 80) h.v = 0; // it stood still before it let go
    this.v = h.v; this.order(Math.round(this.at + clamp(h.v * 0.12, -2, 2)), t);
  }
  /** The system took the finger away: it goes back to where it was. */
  lose() { this.held = null; }

  /** Rolls on. @param {number} dt seconds */
  tick(dt) {
    if (this.held) return;
    for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 0.008) { const s = Math.min(left, 0.008); this.v += ((this.to - this.at) * 420 - this.v * 34) * s; this.at += this.v * s; }
    if (Math.abs(this.to - this.at) < 0.002 && Math.abs(this.v) < 0.02) { this.at = this.to; this.v = 0; }
  }
}

/** A knurled drum on a plate, like the wheel of a camera. Roll it up for more. */
export class Drum extends Roll {
  /** @param {string[]} names from the least to the most @param {(n: number) => void} pick */
  constructor(names, pick) {
    super(names.length - 1, pick, () => { navigator.vibrate?.(6); }); this.names = names; this.drawn = NaN;
    this.el = el(`<div class="roller" role="slider" aria-label="Engine order" aria-valuemin="0" aria-valuemax="${names.length - 1}"><svg aria-hidden="true"><path/></svg><i></i>${names.map((n) => `<b>${n}</b>`).join('')}</div>`);
    this.rows = [...this.el.querySelectorAll('b')]; this.grip = this.el.querySelector('path');
  }

  /** @param {number} dt */
  tick(dt) { super.tick(dt); if (this.at !== this.drawn) this.draw(); }
  draw() {
    this.drawn = this.at; const near = Math.round(this.at);
    this.rows.forEach((b, i) => {
      const a = (i - this.at) * STEP, c = Math.cos(a), out = Math.abs(a) > 1.35; b.style.display = out ? 'none' : ''; if (out) return;
      b.style.transform = `translateY(${(R * Math.sin(a)).toFixed(2)}px) scale(${(0.86 + 0.14 * c).toFixed(3)}, ${c.toFixed(3)})`; b.style.opacity = (0.15 + 0.85 * c * c).toFixed(2); flag(b, 'on', Math.abs(i - this.at) < 0.42);
    });
    // The grip on both edges shows that it turns, also between two orders.
    let d = ''; const gap = STEP / 5, off = (((-this.at * STEP) % gap) + gap) % gap; for (let a = -1.5 + off; a < 1.5; a += gap) { const y = (R + R * Math.sin(a)).toFixed(1); d += `M0 ${y}h5M${WIDTH} ${y}h-5`; }
    this.grip?.setAttribute('d', d); this.el.setAttribute('aria-valuenow', String(near)); this.el.setAttribute('aria-valuetext', this.names[near] ?? '');
  }

  /** Puts it under the fingers. The whole plate counts, so a thumb can't miss it. @param {HTMLElement} plate */
  bind(plate) {
    const off = (/** @type {PointerEvent} */ e) => { const r = this.el.getBoundingClientRect(); return e.clientY - (r.top + r.bottom) / 2; };
    plate.addEventListener('pointerdown', (e) => { e.preventDefault(); if (this.held) return; plate.setPointerCapture(e.pointerId); this.press(e.pointerId, e.clientY, e.timeStamp); });
    plate.addEventListener('pointermove', (e) => this.move(e.pointerId, e.clientY, e.timeStamp));
    plate.addEventListener('pointerup', (e) => this.lift(e.pointerId, performance.now(), off(e)));
    plate.addEventListener('pointercancel', () => this.lose());
    plate.addEventListener('wheel', (e) => { e.preventDefault(); this.order(this.to - Math.sign(e.deltaY), performance.now()); }, { passive: false });
  }
}
