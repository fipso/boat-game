import assert from 'node:assert/strict';
import { test } from 'node:test';
import { radarView } from '../client/radar.js';
import { missions } from '../server/missions/index.js';
import { World } from '../server/world.js';
import { fireMissile, fireTorpedo } from '../server/weapons.js';
import { dist, headingTo, rng, TAU } from '../shared/math.js';
import { MAST } from '../shared/terrain.js';
import { run } from './arena.js';
/** @import { ShipClass, Vec2 } from '../shared/types.js' */

/**
 * One ship each on the Clear Water map, either with an island between them or the same distance apart in open sea.
 * @param {boolean} cover @param {ShipClass} [blue] @param {ShipClass} [red] @param {number} [far]
 */
function pair(cover, blue = 'destroyer', red = 'corvette', far = 2000) {
  const t = new World(missions['clear-water']).terrain, wet = (/** @type {Vec2} */ p) => t.height(p.x, p.z) < -60;
  for (const i of t.islands) for (let k = 0; k < 48; k++) {
    const a = (k / 48) * TAU, off = cover ? 0 : i.r * 5, m = { x: i.x - Math.sin(a) * off, z: i.z + Math.cos(a) * off };
    const p = { x: m.x - Math.cos(a) * far / 2, z: m.z - Math.sin(a) * far / 2 }, q = { x: m.x + Math.cos(a) * far / 2, z: m.z + Math.sin(a) * far / 2 };
    if (!wet(p) || !wet(q) || t.blocked(p, q) !== cover || t.muffled(p, q) !== cover) continue;
    const w = new World({ ...missions['clear-water'], units: { blue: [{ cls: blue, name: 'B', ...p, h: a }], red: [{ cls: red, name: 'R', ...q, h: a }] }, forts: {}, goals: { blue: [], red: [] } }, 3);
    w.auto.red = false; for (const u of w.units) { u.posture = 'hold'; u.radar = u.spec.radar > 0; }
    return { w, b: w.of('blue')[0], r: w.of('red')[0] };
  }
  throw new Error('no such place on the map');
}

test('an island hides a ship from radar, sonar and electronic listening', () => {
  for (const cover of [false, true]) {
    const { w, b } = pair(cover); run(w, 3);
    assert.equal(w.contacts.blue.size, cover ? 0 : 1, `radar, cover ${cover}`); assert.equal(w.contacts.red.size, cover ? 0 : 1, `radar of the other side, cover ${cover}`);
    const deaf = pair(cover); for (const u of deaf.w.units) u.radar = false; deaf.r.v = 25; deaf.r.level = 3; deaf.b.depth = 0; run(deaf.w, 1);
    assert.equal(deaf.w.contacts.blue.size, cover ? 0 : 1, `sonar and eyes, cover ${cover}`);
    assert.ok(b.radar);
  }
  // Too far for the listener's own radar, so only the other one's signal can give it away.
  for (const cover of [false, true]) { const { w, b } = pair(cover, 'destroyer', 'corvette', 4200); b.radar = false; run(w, 1); assert.equal(w.contacts.blue.size, cover ? 0 : 1, `listening, cover ${cover}`); }
});

test('an island stops a ping both ways', () => {
  for (const cover of [false, true]) {
    const { w, b, r } = pair(cover, 'attackSub', 'dieselSub'); for (const u of w.units) { u.depth = u.depthOrder = 30; u.v = 0; }
    r.radar = false; b.radar = false; w.contacts.blue.clear(); w.command('blue', { type: 'ping', unit: b.id }); w.step();
    assert.equal(w.contacts.blue.size, cover ? 0 : 1, `echo, cover ${cover}`); assert.equal(w.contacts.red.size, cover ? 0 : 1, `heard, cover ${cover}`);
  }
});

test('a missile from behind an island is a surprise', () => {
  /** @param {boolean} cover */
  const shot = (cover) => {
    const { w, b, r } = pair(cover, 'destroyer', 'corvette', 3200); b.radar = false; w.contacts.red.clear(); fireMissile(w, b, r, null);
    const given = w.contacts.red.size, m = w.weapons[0]; let near = Infinity; run(w, 60, () => { if (m.seen) near = dist(m, r); return m.seen || m.dead; });
    return { given, near };
  };
  const open = shot(false), hidden = shot(true);
  assert.equal(open.given, 1, 'a launch in plain sight gives the ship away'); assert.equal(hidden.given, 0, 'a launch behind an island does not');
  assert.ok(open.near > 3000, `seen at ${open.near.toFixed(0)} m in the open`); assert.ok(hidden.near < open.near - 400, `seen at ${hidden.near.toFixed(0)} m behind the island`);
});

test('a torpedo behind an island is not heard', () => {
  for (const cover of [false, true]) {
    const { w, b, r } = pair(cover, 'attackSub', 'corvette', 1800); r.v = 20;
    fireTorpedo(w, b, [{ x: r.x, z: r.z }], 'direct', 'snake'); const t = w.weapons[0]; w.step();
    assert.equal(Boolean(t.seen), !cover, `cover ${cover}`);
  }
});

test('the radar picture on screen agrees with the server', () => {
  const t = new World(missions['clear-water']).terrain, rand = rng(4), range = 7000;
  /** @param {Vec2[]} poly @param {Vec2} p */
  const inside = (poly, p) => { let odd = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) odd = !odd; } return odd; };
  let n = 0, wrong = 0, hidden = 0;
  for (const from of [{ x: -7480, z: 3560 }, { x: -1200, z: 900 }, { x: 4600, z: -2600 }]) {
    const { rims, shadows } = radarView(t, from, range); assert.ok(shadows.length > 0 && rims.length > 0);
    for (let i = 0; i < 1500; i++) {
      const a = rand() * TAU, d = 400 + rand() * (range - 500), p = { x: from.x + Math.cos(a) * d, z: from.z + Math.sin(a) * d };
      if (t.height(p.x, p.z) > -5) continue;
      const dark = shadows.some((s) => inside(s, p)); n++; if (dark) hidden++; if (dark !== t.blocked(from, p)) wrong++;
    }
  }
  assert.ok(hidden > 200, 'too few hidden places to prove anything'); assert.ok(wrong / n < 0.02, `${wrong} of ${n} places drawn wrong`);
});
