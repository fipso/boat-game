import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sensePing } from '../server/sensors.js';
import { PING } from '../shared/config.js';
import { angleDiff, dist, headingTo } from '../shared/math.js';
import { arena } from './arena.js';
/** @import { Spawn } from '../server/missions/index.js' */
/** @import { Vec2 } from '../shared/types.js' */

const DIR = 0.7;
/** @param {number} a @param {number} d @returns {Vec2} */
const at = (a, d) => ({ x: Math.cos(a) * d, z: Math.sin(a) * d });
/** A submarine in the middle pings once, with frigates listening. @param {Vec2[]} ships @param {number} [depth] @param {number} [seed] @param {Vec2[]} [buoys] */
function heard(ships, depth = 60, seed = 3, buoys = []) {
  const w = arena([{ cls: 'attackSub', name: 'S', x: 0, z: 0, h: 1.234, depth }], ships.map((p, i) => /** @type {Spawn} */ ({ cls: 'frigate', name: `F${i}`, ...p, h: 0 })), seed), s = w.units[0];
  for (const p of buoys) w.weapons.push(/** @type {any} */ ({ id: w.nextId++, kind: 'buoy', side: 'red', state: 'run', ...p }));
  w.contacts.blue.clear(); w.contacts.red.clear(); w.outbox.red = []; sensePing(w, s);
  return { w, s, c: [...w.contacts.red.values()][0], ev: /** @type {any} */ (w.outbox.red.find((e) => e.type === 'ping')) };
}

test('one listener gets the bearing of a ping and only a rough distance', () => {
  let off = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const from = at(DIR, 4000), { s, c, ev } = heard([from], 60, seed);
    assert.ok(Math.abs(c.err - 4000 * PING.far) < 1 && Math.abs(c.ratio - PING.wide / PING.far) < 0.01, `±${c.err.toFixed(0)} m, squash ${c.ratio.toFixed(2)}`);
    assert.ok(Math.abs(Math.sin(c.axis - DIR)) < 1e-6, 'the ellipse does not point at the listener');
    assert.ok(Math.abs(angleDiff(headingTo(from, s), headingTo(from, c))) < 0.08, 'the bearing is off');
    const dx = s.x - c.x, dz = s.z - c.z, u = (dx * Math.cos(c.axis) + dz * Math.sin(c.axis)) / c.err, v = (dz * Math.cos(c.axis) - dx * Math.sin(c.axis)) / (c.err * c.ratio);
    assert.ok(Math.hypot(u, v) < 1, 'the submarine is outside of its ellipse');
    assert.deepEqual([c.h, c.v, c.domain, c.cls], [0, 0, null, null], 'a rough bearing gave away more than a place');
    assert.ok(dist(ev, s) > 60 && dist(ev, c) < 1, 'the effect gave away the true place'); off += dist(c, s);
  }
  assert.ok(off / 40 > 350, `the guess is only ${(off / 40).toFixed(0)} m off`);
});

test('pinging again does not average out to the true place', () => {
  const { w, s, c } = heard([at(DIR, 4000)]), first = { x: c.x, z: c.z }; for (let i = 0; i < 10; i++) sensePing(w, s);
  assert.ok(dist(first, c) < 1);
});

test('only bearings that cross pin a ping down', () => {
  const row = heard([at(DIR, 4000), at(DIR + 0.05, 4000), at(DIR - 0.05, 4000)]).c, cross = heard([at(DIR, 4000), at(DIR + 1.57, 4000)]).c;
  assert.ok(row.err > 600, `three side by side know it to ${row.err.toFixed(0)} m`); assert.ok(cross.err < 260, `two at a right angle know it to ${cross.err.toFixed(0)} m`);
  const buoy = heard([at(DIR, 4000)], 60, 3, [at(DIR + 1.57, 2000)]).c; assert.ok(buoy.err < 260, `with a buoy to the side ${buoy.err.toFixed(0)} m`);
});

test('the thermal layer and distance hide a ping', () => {
  assert.ok(heard([at(DIR, 6000)], 60).c, 'not heard above the layer'); assert.equal(heard([at(DIR, 7000)], 60).c, undefined);
  assert.ok(heard([at(DIR, 3500)], 200).c, 'not heard close by below the layer');
  const far = heard([at(DIR, 4500)], 200); assert.equal(far.c, undefined, 'heard through the layer'); assert.equal(far.ev, undefined, 'the effect gave it away');
});

test('a ship in plain sight still pings with a ring', () => {
  const w = arena([{ cls: 'frigate', name: 'A', x: 0, z: 0, h: 0 }], [{ cls: 'frigate', name: 'B', x: 3000, z: 0, h: 0 }]), a = w.units[0];
  for (const u of w.units) u.radar = true; for (let i = 0; i < 60; i++) w.step(); w.outbox.red = []; sensePing(w, a);
  const ev = /** @type {any} */ (w.outbox.red.find((e) => e.type === 'ping')); assert.ok(ev && !ev.ears && dist(ev, a) < 1);
});
