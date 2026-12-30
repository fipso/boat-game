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

/** The real camera formulas, looking at the middle of the chart from `H` metres. @param {number} H */
function camera(H) {
  const tilt = 0.56, reach = H / 2 / Math.tan((30 * Math.PI) / 360), cam = { x: 0, z: 0, H };
  const ahead = (/** @type {number} */ z) => reach - z * Math.sin(tilt);
  return { cam, reach, ahead, project: (/** @type {number} */ x, /** @type {number} */ _, /** @type {number} */ z) => { const k = (300 * 2 * reach) / H / Math.max(1, ahead(z)); return { x: 400 + x * k, y: 300 + z * Math.cos(tilt) * k }; } };
}

test('a course that ends behind the leaning camera runs at the right angle on screen', () => {
  const view = camera(600), c = { beginPath() {}, moveTo() {}, lineTo() {} }, o = Object.assign(Object.create(Overlay.prototype), { c, game: { view }, w: 800, h: 600 });
  assert.ok(view.ahead(9000) < 0, 'the end is not behind the camera, so this proves nothing');
  o.trace([{ x: 300, z: 0 }, { x: 300, z: 9000 }, { x: 2000, z: 9000 }, { x: 2000, z: 0 }]);
  const [a, b, d] = o.line, on = view.project(300, 0, 200), x = a.x + ((on.y - a.y) / (b.y - a.y)) * (b.x - a.x);
  assert.equal(o.line.length, 4); assert.ok(b.y > 600 && d.y > 600, JSON.stringify(o.line)); assert.ok(Math.abs(x - on.x) < 0.5, `${x} instead of ${on.x}`);
});

test('markers at the edge point towards far places in every direction', () => {
  /** @type {Record<string, number>} */
  const seen = {}, o = Object.assign(Object.create(Overlay.prototype), { w: 800, h: 600, dart: (/** @type {unknown} */ _, /** @type {number} */ a) => { seen.a = a; }, text() {}, inside: () => false });
  for (const [x, z] of [[9000, 0], [0, 9000], [-9000, 9000], [0, -9000], [-9000, -9000]]) {
    o.game = { view: camera(600), units: [{ x, z, name: 'u' }], panel: 138, plates: [], session: { weapons: [], latest: null } }; o.offscreen();
    assert.ok(Math.cos(seen.a - Math.atan2(z, x)) > 0.9, `${x}, ${z} is marked at ${((seen.a * 180) / Math.PI).toFixed(0)} degrees`);
  }
});
