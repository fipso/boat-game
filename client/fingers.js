/** Pixels a finger may slip and still count as standing still. */
export const SLOP = 10;
/** A finger that stands still this long is a press, not a tap (ms). */
export const HOLD = 280;
/** Longest time between the two taps of a double tap, and for a tap with two fingers (ms). */
const TWICE = 320, BOTH = 360;

/**
 * What the fingers mean, in screen pixels.
 * @typedef {object} Gestures
 * @property {(x: number, y: number, twice: boolean) => void} tap
 * @property {(x: number, y: number) => void} hold       A finger stands still. `pull` and `release` follow.
 * @property {(x: number, y: number) => void} pull
 * @property {(x: number, y: number) => void} release
 * @property {(x: number, y: number, dx: number, dy: number, free: boolean) => void} grab  A drag began at x, y and has gone dx, dy. `free` is what is left of a pinch, which only moves the view.
 * @property {(x: number, y: number) => void} drag
 * @property {(x: number, y: number) => void} drop
 * @property {() => void} cancel                         Takes back the press or drag that was going on.
 * @property {(x: number, y: number, gap: number) => void} pinch  Two fingers landed, with their middle at x, y.
 * @property {(x: number, y: number, gap: number) => void} spread
 * @property {() => void} part                           The pinch is over.
 * @property {() => void} both                           Tap with two fingers.
 */

/**
 * Tells taps, presses, drags and pinches apart. Times are handed in, so it runs without a screen.
 * A second finger always takes back what the first one was doing, which makes it the way out of any mistake.
 */
export class Fingers {
  /** @param {Gestures} on */
  constructor(on) {
    this.on = on;
    /** Fingers on the glass, oldest first. @type {Map<number, { x: number, y: number }>} */
    this.down = new Map();
    /** `wait` is one finger that has not decided yet, `lift` what is left of two until the last one is gone. @type {'none' | 'wait' | 'hold' | 'drag' | 'pinch' | 'lift' | 'over'} */
    this.state = 'none';
    this.from = { x: 0, y: 0, t: 0 };
    /** Two fingers that have not moved, so it can still become a tap. */
    this.still = false; this.gap = 0; this.mid = { x: 0, y: 0 };
    /** @type {{ x: number, y: number, t: number } | null} */
    this.last = null;
  }

  /** Middle of the first two fingers and how far apart they are. */
  pair() { const [a, b] = [...this.down.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, gap: Math.max(24, Math.hypot(a.x - b.x, a.y - b.y)) }; }

  /** @param {number} id @param {number} x @param {number} y @param {number} t */
  press(id, x, y, t) {
    this.down.set(id, { x, y }); const n = this.down.size;
    if (n === 1) { this.state = 'wait'; this.from = { x, y, t }; return; }
    if (n > 2) { if (this.state === 'pinch') this.on.part(); else if (this.state === 'hold' || this.state === 'drag') this.on.cancel(); this.state = 'over'; return; }
    if (this.state === 'over') return;
    this.still = this.state === 'wait'; if (this.state === 'hold' || this.state === 'drag') this.on.cancel();
    this.last = null; const p = this.pair(); this.state = 'pinch'; this.mid = p; this.gap = p.gap; this.on.pinch(p.x, p.y, p.gap);
  }

  /** @param {number} id @param {number} x @param {number} y */
  move(id, x, y) {
    const f = this.down.get(id); if (!f) return; f.x = x; f.y = y;
    const dx = x - this.from.x, dy = y - this.from.y;
    if (this.state === 'wait') { if (Math.hypot(dx, dy) > SLOP) { this.state = 'drag'; this.on.grab(this.from.x, this.from.y, dx, dy, false); this.on.drag(x, y); } }
    else if (this.state === 'hold') this.on.pull(x, y);
    else if (this.state === 'drag') this.on.drag(x, y);
    else if (this.state === 'lift') { if (Math.hypot(dx, dy) > SLOP) { this.state = 'drag'; this.on.grab(this.from.x, this.from.y, dx, dy, true); this.on.drag(x, y); } }
    else if (this.state === 'pinch') {
      const p = this.pair(), m = this.mid;
      // Two fingers never stand quite still, so the view waits until they mean it.
      if (this.still && Math.hypot(p.x - m.x, p.y - m.y) < SLOP && Math.abs(p.gap - this.gap) < SLOP * 1.6) return;
      this.still = false; this.on.spread(p.x, p.y, p.gap);
    }
  }

  /** @param {number} id @param {number} t */
  lift(id, t) {
    const f = this.down.get(id); if (!f) return; this.down.delete(id); const was = this.state, left = this.down.values().next().value;
    if (was === 'pinch') { this.on.part(); if (left) { this.state = 'lift'; this.from = { x: left.x, y: left.y, t: this.from.t }; } return; }
    if (left) return;
    this.state = 'none';
    if (was === 'wait') {
      if (t - this.from.t >= HOLD) { this.on.hold(this.from.x, this.from.y); this.on.release(f.x, f.y); return; } // a slow frame missed the press
      const p = this.last, twice = !!p && t - p.t < TWICE && Math.hypot(p.x - f.x, p.y - f.y) < SLOP * 3; this.last = twice ? null : { x: f.x, y: f.y, t };
      this.on.tap(f.x, f.y, twice);
    } else if (was === 'hold') this.on.release(f.x, f.y);
    else if (was === 'drag') this.on.drop(f.x, f.y);
    else if (was === 'lift' && this.still && t - this.from.t < BOTH) this.on.both();
  }

  /** The browser took the fingers away, for a system gesture or a call. */
  lose() { const was = this.state; this.down.clear(); this.state = 'none'; this.last = null; if (was === 'pinch') this.on.part(); else if (was === 'hold' || was === 'drag') this.on.cancel(); }

  /** Call every frame, a press has no event of its own. @param {number} t */
  tick(t) { if (this.state === 'wait' && t - this.from.t >= HOLD) { this.state = 'hold'; this.on.hold(this.from.x, this.from.y); } }
}
