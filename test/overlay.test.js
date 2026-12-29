import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Overlay } from '../client/overlay.js';

/** Runs `Overlay.clip` on an 800 x 600 screen and returns the path it builds, or null if it kept the traced one. @param {{ x: number, y: number }[]} s @param {number[]} dash */
function clip(s, dash) {
  /** @type {(string | number)[][]} */
  const ops = [], c = { beginPath: () => ops.push(['B']), moveTo: (/** @type {number} */ x, /** @type {number} */ y) => ops.push(['M', x, y]), lineTo: (/** @type {number} */ x, /** @type {number} */ y) => ops.push(['L', x, y]) };
  Overlay.prototype.clip.call(/** @type {any} */ ({ c, w: 800, h: 600 }), s, dash);
  return ops.length ? ops.slice(1) : null;
}

test('lines on screen are stroked as traced', () => {
  assert.equal(clip([{ x: 10, y: 10 }, { x: 500, y: 300 }, { x: 790, y: 590 }], [6, 6]), null);
});

test('a line far past the screen is cut down to the screen, dashes where they were', () => {
  const ops = clip([{ x: -100003, y: 300 }, { x: 100000, y: 300 }], [6, 6]);
  assert.ok(ops && ops.length === 2);
  const [[, x0], [, x1]] = /** @type {[string, number][]} */ (ops);
  assert.ok(x0 < 0 && x0 > -40 && x1 > 800 && x1 < 840, `${x0}..${x1}`);
  assert.ok(Math.abs((x0 + 100003) % 12) < 1e-6, 'starts where the dash pattern starts');
});

test('a course that leaves the screen and comes back is two pieces, each in step with the dashes', () => {
  const s = [{ x: 100, y: 100 }, { x: 5000, y: 100 }, { x: 5000, y: 500 }, { x: 100, y: 500 }], ops = /** @type {[string, number, number][]} */ (clip(s, [5, 6]));
  assert.deepEqual(ops.map((o) => o[0]), ['M', 'L', 'M', 'L']);
  const along = 4900 + 400 + (5000 - ops[2][1]);
  assert.ok(Math.abs(along % 11) < 1e-6 || Math.abs((along % 11) - 11) < 1e-6, `second piece starts ${along % 11} into the pattern`);
  assert.equal(ops[3][1], 100);
});

test('points that cannot be projected break the line instead of joining across', () => {
  const ops = /** @type {[string, number, number][]} */ (clip([{ x: 10, y: 10 }, { x: Infinity, y: 5 }, { x: 300, y: 300 }, { x: 400, y: 400 }], []));
  assert.deepEqual(ops, [['M', 300, 300], ['L', 400, 400]]);
});
