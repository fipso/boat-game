import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Match } from '../server/match.js';
import { missions } from '../server/missions/index.js';
import { contactView } from '../server/sensors.js';
import { HELO, KNOT, TOW, turnRadius, UNITS } from '../shared/config.js';
import { dist } from '../shared/math.js';
import { arena, run, summit } from './arena.js';
/** @import { Command } from '../shared/types.js' */
/** @import { World } from '../server/world.js' */

const FRIGATE = /** @type {const} */ ({ cls: 'frigate', name: 'F', x: 0, z: 0, h: 0 }), SUB = /** @type {const} */ ({ cls: 'dieselSub', name: 'E', h: 0, depth: 200 });
/** @param {World} w @param {Command} c */
const order = (w, c) => w.command('blue', c);
/** @param {World} w */
const air = (w) => w.weapons.find((o) => o.kind === 'helo');
/** @param {World} w @param {'blue' | 'red'} side @param {string} words */
const said = (w, side, words) => w.outbox[side].some((e) => e.type === 'log' && e.text.includes(words));

test('the helicopter finds a deep submarine, attacks it, lands and is made ready again', () => {
  let hurt = 0; const n = 12;
  for (let i = 0; i < n; i++) {
    const w = arena([FRIGATE], [{ ...SUB, x: 4500, z: 300, h: i * 0.52 }], i + 1), [f, e] = w.units, b = f.helo; assert.ok(b);
    order(w, { type: 'speed', unit: f.id, level: 2 }); order(w, { type: 'move', unit: f.id, x: 0, z: 5000 });
    order(w, { type: 'helo', unit: f.id, x: 4300, z: 0 }); const o = air(w); assert.ok(o);
    assert.ok(run(w, 90, () => (o.dome ?? 0) > 100), 'never lowered its sonar'); assert.ok(dist(o, { x: 4300, z: 0 }) < 60 && o.y <= HELO.hover + 2);
    assert.ok(run(w, 30, () => w.contacts.blue.size > 0), 'never found it'); assert.ok(run(w, 60, () => w.weapons.some((t) => t.light && t.state !== 'drop')), 'never dropped a torpedo');
    assert.ok(run(w, HELO.fuel, () => !b.out && !b.lost), 'never landed on the moving ship'); if (e.hp < e.spec.hp) hurt++;
    assert.ok(b.wait > 0 && b.stock < 6); order(w, { type: 'helo', unit: f.id, x: f.x + 2000, z: f.z }); assert.equal(air(w), undefined, 'took off without fuel');
    assert.ok(run(w, HELO.deck + 1, () => b.wait === 0)); order(w, { type: 'helo', unit: f.id, x: f.x + 2000, z: f.z }); assert.ok(air(w), 'cannot fly twice');
  }
  // A submarine that just stops must not be safe: the torpedo turns round and attacks again.
  assert.ok(hurt >= n * 0.7, `hit in ${hurt} of ${n} flights`);
});

test('with the attack switch off it only searches, and it comes back when called', () => {
  const w = arena([FRIGATE], [{ ...SUB, x: 4500, z: 300 }]), [f] = w.units;
  order(w, { type: 'crew', unit: f.id, station: 'helo', on: false }); order(w, { type: 'helo', unit: f.id, x: 4300, z: 0 });
  run(w, 110); assert.ok(w.contacts.blue.size, 'found nothing'); assert.ok(!w.weapons.some((t) => t.light), 'dropped a torpedo without permission');
  order(w, { type: 'recall', unit: f.id }); assert.ok(run(w, 120, () => !air(w))); assert.equal(f.helo?.lost, false); assert.equal(f.helo?.stock, UNITS.frigate.lightTorpedoes);
});

test('it can be sent elsewhere in the air, but not out of range, into shallow water or without a helicopter', () => {
  const isle = { x: 3000, z: 3000, r: 700 }, w = arena([FRIGATE, { cls: 'destroyer', name: 'D', x: -900, z: 0, h: 0 }], [], 3, { islands: [isle] }), [f, d] = w.units;
  order(w, { type: 'helo', unit: d.id, x: 1000, z: 0 }); order(w, { type: 'helo', unit: f.id, ...summit(isle) }); order(w, { type: 'recall', unit: f.id }); order(w, { type: 'tow', unit: d.id, on: true });
  order(w, { type: 'helo', unit: f.id, x: NaN, z: 0 }); w.command('red', { type: 'helo', unit: f.id, x: 1000, z: 0 }); f.x = -4000; order(w, { type: 'helo', unit: f.id, x: 4000, z: 0 }); assert.equal(air(w), undefined);
  f.x = 0; order(w, { type: 'helo', unit: f.id, x: 3000, z: 0 }); const o = air(w); assert.ok(o); assert.ok(run(w, 60, () => (o.dome ?? 0) > 10));
  order(w, { type: 'helo', unit: f.id, x: 0, z: -3000 }); assert.ok(run(w, 60, () => o.state === 'dip')); assert.ok(dist(o, { x: 0, z: -3000 }) < 60);
});

test('it goes home before the fuel runs out, over islands and back to where the ship is by then', () => {
  const isle = { x: 2500, z: 0, r: 900 }, w = arena([FRIGATE], [], 3, { islands: [isle] }), [f] = w.units; let low = Infinity;
  order(w, { type: 'speed', unit: f.id, level: 3 }); order(w, { type: 'move', unit: f.id, x: -4500, z: -2000 }); order(w, { type: 'helo', unit: f.id, x: 5000, z: 0 }); const o = air(w); assert.ok(o);
  const down = run(w, HELO.fuel + 5, () => { if (o.state !== 'rise' && o.state !== 'land') low = Math.min(low, o.y - Math.max(0, w.terrain.height(o.x, o.z))); return !air(w); });
  assert.ok(down && f.helo && !f.helo.lost, 'ditched'); assert.ok(low > 8, `came within ${low.toFixed(1)} m of the ground`);
});

test('its ping gives away the helicopter and not the frigate', () => {
  const w = arena([FRIGATE], [{ ...SUB, cls: 'attackSub', x: 5200, z: 0 }]), [f] = w.units; f.radar = false;
  order(w, { type: 'crew', unit: f.id, station: 'helo', on: false }); order(w, { type: 'helo', unit: f.id, x: 5200, z: 1200 });
  const m = new Match({ ...Object.values(missions)[0], goals: { blue: [], red: [] } }, { solo: false }); m.world = w; m.join(() => {}); const red = m.join(() => {}); assert.ok(red);
  assert.ok(run(w, 100, () => w.outbox.red.some((e) => e.type === 'ping' && e.air)), 'the submarine heard nothing'); run(w, 1);
  assert.ok(said(w, 'red', 'helicopter sonar')); assert.equal(w.contacts.red.size, 0, 'the frigate was given away');
  const v = m.snapshot(red, []).weapons.find((o) => o.kind === 'helo'); assert.ok(v, 'not on the map of the submarine'); assert.equal(v.ship, undefined); assert.equal(v.spot, undefined); assert.equal(v.state, 'run');
  const o = air(w), e = w.units[1]; assert.ok(o && v.err && v.err > 60, 'one listener knew too much'); assert.ok(dist(v, o) > 20 && dist(v, o) <= v.err, `the guess is ${dist(v, o).toFixed(0)} m off, ±${v.err.toFixed(0)}`);
  for (const p of /** @type {any[]} */ (w.outbox.red.filter((k) => k.type === 'ping'))) assert.ok(p.ears.length && dist(p, o) > 20 && dist(p.ears[0], e) < 40, 'the ping effect shows the true place');
});

test('ships with rockets shoot it down, submarines cannot', () => {
  const near = { x: 3600, z: 0 }, w = arena([FRIGATE], [{ cls: 'destroyer', name: 'R', x: 4800, z: 0, h: 0 }]), [f, r] = w.units; r.radar = true; r.posture = 'defend';
  let lost = 0; for (let i = 0; i < 6; i++) { const t = arena([FRIGATE], [{ cls: 'destroyer', name: 'R', x: 4800, z: 0, h: 0 }], i + 1); t.units[1].radar = true; t.units[1].posture = 'defend'; order(t, { type: 'helo', unit: t.units[0].id, ...near }); run(t, 200); if (t.units[0].helo?.lost) lost++; }
  assert.ok(lost >= 3, `only ${lost} of 6 were shot down`);
  r.posture = 'hold'; order(w, { type: 'helo', unit: f.id, ...near }); run(w, 200); assert.equal(f.helo?.lost, false, 'shot down by a ship that holds fire');
});

test('the towed sonar hears below the thermal layer, slows the ship and is stowed in shallow water', () => {
  /** @param {boolean} on */
  const hears = (on) => { const w = arena([FRIGATE], [{ ...SUB, x: 0, z: 1100 }]), [f, e] = w.units; e.v = 8; e.level = 2; order(w, { type: 'tow', unit: f.id, on }); w.command('red', { type: 'move', unit: e.id, x: 6000, z: 1100 }); run(w, TOW.out + 5); return w.contacts.blue.size > 0; };
  assert.equal(hears(false), false, 'the hull heard it as well'); assert.equal(hears(true), true, 'the towed sonar did not hear it');

  const isle = { x: 0, z: 4200, r: 800 }, w = arena([FRIGATE], [], 3, { islands: [isle] }), [f] = w.units, t = f.tow; assert.ok(t);
  order(w, { type: 'speed', unit: f.id, level: 3 }); order(w, { type: 'move', unit: f.id, x: 5000, z: 0 }); run(w, 30); assert.ok(f.v > 20 * KNOT);
  order(w, { type: 'tow', unit: f.id, on: true }); run(w, TOW.out - 3); assert.ok(t.out > 0 && t.out < 1); run(w, 20); assert.equal(t.out, 1); assert.ok(f.v <= TOW.knots * KNOT + 0.1, `${(f.v / KNOT).toFixed(0)} knots`);
  assert.ok(turnRadius(UNITS.frigate, t) > UNITS.frigate.turnRadius); order(w, { type: 'tow', unit: f.id, on: false }); run(w, TOW.out + 20); assert.equal(t.out, 0); assert.ok(f.v > 20 * KNOT, 'still slow');
  order(w, { type: 'tow', unit: f.id, on: true }); run(w, TOW.out + 1); const s = summit(isle); while (w.terrain.height(s.x, s.z) > -40) s.z -= 10; f.x = s.x; f.z = s.z; f.path = []; run(w, 2); assert.equal(t.on, false, 'dragged it over the seabed'); assert.ok(said(w, 'blue', 'too shallow'));
});

test('a ship in sight shows whether its helicopter is away', () => {
  const w = arena([FRIGATE], [{ cls: 'dieselSub', name: 'E', x: 700, z: 0, h: 0 }]), [f] = w.units, seen = () => { const [c] = w.contacts.red.values(); return contactView(w, c); };
  run(w, 2); assert.equal(seen().away, false); order(w, { type: 'helo', unit: f.id, x: -2500, z: 0 }); run(w, 12); assert.equal(seen().away, true); assert.ok(!('helo' in seen()) && !('tow' in seen()));
});
