import assert from 'node:assert/strict';
import { test } from 'node:test';
import { model } from '../client/view/ships.js';
import { isFort, UNITS } from '../shared/config.js';
/** @import { ShipClass } from '../shared/types.js' */

const classes = /** @type {ShipClass[]} */ (Object.keys(UNITS).filter((c) => !isFort(/** @type {ShipClass} */ (c))));

test('every vessel is as big as the rules say and has no broken geometry', () => {
  for (const cls of classes) {
    const m = model(cls), s = UNITS[cls];
    for (const g of [m.body, m.small, ...m.mounts.map((o) => o.geo)]) { assert.ok(g, cls); for (const name of ['position', 'normal', 'color']) assert.ok(g.attributes[name].array.every(Number.isFinite), `${cls} ${name}`); }
    m.body.computeBoundingBox(); const b = m.body.boundingBox; assert.ok(b);
    assert.ok(Math.abs(b.max.x - b.min.x - s.length) < s.length * 0.04, `${cls} is ${(b.max.x - b.min.x).toFixed(1)} m long`);
    assert.ok(b.max.z - b.min.z < s.beam * (s.sub ? 1.9 : 1.35), `${cls} is ${(b.max.z - b.min.z).toFixed(1)} m wide`);
  }
});

test('every weapon in the rules has a place on the vessel', () => {
  for (const cls of classes) {
    const m = model(cls), s = UNITS[cls];
    assert.equal(m.mounts.some((o) => o.kind === 'gun'), s.gun > 0, `${cls} gun`);
    for (const kind of /** @type {const} */ (['missile', 'sam', 'buoy'])) assert.equal(Boolean(m.from[kind]), s[/** @type {const} */ ({ missile: 'missiles', sam: 'sams', buoy: 'buoys' })[kind]] > 0, `${cls} ${kind}`);
  }
});
