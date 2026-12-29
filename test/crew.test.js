import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fireTorpedo } from '../server/weapons.js';
import { CREW, UNITS } from '../shared/config.js';
import { dist, rng } from '../shared/math.js';
import { arena, run } from './arena.js';
/** @import { Station } from '../shared/types.js' */
/** @import { World } from '../server/world.js' */

/** @param {World} w @param {number} unit @param {Station} station @param {boolean} [on] @param {number} [leader] */
const crew = (w, unit, station, on = true, leader) => w.command('blue', { type: 'crew', unit, station, on, leader });
const HUNTER = /** @type {const} */ ({ cls: 'dieselSub', name: 'E', h: 0, depth: 90 });

test('a better dodge crew is hit less often', () => {
  /** @param {number} level */
  const hits = (level) => {
    const rand = rng(77); let n = 0;
    for (let i = 0; i < 90; i++) {
      const a = rand() * 6.283, d = 1400 + rand() * 2000, h = rand() * 6.283;
      const w = arena([{ cls: 'frigate', name: 'F', x: 0, z: 0, h, crew: { dodge: level } }], [{ ...HUNTER, x: Math.cos(a) * d, z: Math.sin(a) * d }], i + 1), [f, e] = w.units; f.v = 23;
      w.command('blue', { type: 'move', unit: f.id, x: Math.cos(h) * 6000, z: Math.sin(h) * 6000 });
      const T = d / 74 * 0.8 * 22, aim = { x: Math.cos(h) * T, z: Math.sin(h) * T };
      fireTorpedo(w, e, [{ x: (e.x + aim.x) / 2, z: (e.z + aim.z) / 2 }], 'direct', 'snake');
      run(w, 160, () => f.hp < f.spec.hp || !w.weapons.some((o) => o.kind === 'torpedo')); if (f.hp < f.spec.hp) n++;
    }
    return n;
  };
  const none = hits(0), first = hits(1), best = hits(3);
  assert.ok(first < none * 0.8 && best < first * 0.7, `hits of 90: ${none} without, ${first} at level 1, ${best} at level 3`);
});

test('after dodging, a ship picks up its old course with all waypoints', () => {
  const w = arena([{ cls: 'destroyer', name: 'D', x: 0, z: 0, h: 0 }], [{ ...HUNTER, x: 2500, z: 1700 }]), [d, e] = w.units;
  w.command('blue', { type: 'move', unit: d.id, x: 3500, z: 0 }); w.command('blue', { type: 'move', unit: d.id, x: 3500, z: -3000, queue: true });
  fireTorpedo(w, e, [{ x: 900, z: 0 }], 'direct', 'snake');
  assert.ok(run(w, 60, () => d.dodge !== null), 'never dodged');
  assert.ok(run(w, 200, () => d.dodge === null), 'never stopped dodging');
  assert.equal(d.level, 2, 'engine order not restored');
  assert.ok(run(w, 300, () => dist(d, { x: 3500, z: 0 }) < 100), 'skipped the first waypoint');
  assert.ok(run(w, 200, () => dist(d, { x: 3500, z: -3000 }) < 60), 'never arrived');
});

test('the player can take the helm in the middle of a dodge', () => {
  const w = arena([{ cls: 'destroyer', name: 'D', x: 0, z: 0, h: 0 }], [{ ...HUNTER, x: 1500, z: 0 }]), [d, e] = w.units;
  fireTorpedo(w, e, [{ x: 700, z: 0 }], 'direct', 'snake'); assert.ok(run(w, 30, () => d.dodge !== null));
  w.command('blue', { type: 'move', unit: d.id, x: 2000, z: 2000 }); run(w, 4);
  assert.equal(d.dodge, null); assert.ok(dist(/** @type {{ x: number, z: number }} */ (d.path.at(-1)), { x: 2000, z: 2000 }) < 60);
});

test('followers sail in formation at the pace of the leader', () => {
  const w = arena([{ cls: 'destroyer', name: 'A', x: 0, z: 0, h: 0 }, { cls: 'frigate', name: 'B', x: -900, z: 300, h: 0 }, { cls: 'attackSub', name: 'C', x: -300, z: -400, h: 0, depth: 90 }], []), [a, b, c] = w.units;
  crew(w, b.id, 'follow'); crew(w, c.id, 'follow'); run(w, 3);
  assert.ok(b.path.length && !c.path.length, 'only the one far away should close up on a leader at rest');
  w.command('blue', { type: 'speed', unit: a.id, level: 1 }); w.command('blue', { type: 'move', unit: a.id, x: 3000, z: 1500 }); run(w, 150);
  for (const u of [b, c]) { assert.equal(u.leader, a.id); assert.ok(Math.abs(u.v - a.v) < 1.5 && dist(u, a) < 340, `${u.name} is ${dist(u, a).toFixed(0)} m away`); }
  assert.ok(run(w, 300, () => w.units.every((u) => !u.path.length && u.v < 1)), 'never settled');
  assert.ok(dist(b, a) < 360 && dist(c, a) < 360 && dist(b, c) > 200);
});

test('a formation has one leader, and any helm order leaves it', () => {
  const w = arena([0, 1, 2].map((i) => ({ cls: 'frigate', name: `F${i}`, x: i * 400, z: 0, h: 0 })), []), [a, b, c] = w.units;
  crew(w, a.id, 'follow', true, b.id); crew(w, b.id, 'follow', true, a.id); assert.deepEqual([a.leader, b.leader], [null, a.id], 'they follow each other');
  crew(w, c.id, 'follow', true, b.id); assert.equal(c.leader, a.id, 'followers of followers join the leader');
  crew(w, a.id, 'follow'); assert.deepEqual([a.leader, b.leader, c.leader], [b.id, null, b.id], 'a leader that follows hands over');
  crew(w, c.id, 'follow', true, 999); crew(w, c.id, 'follow', true, c.id); assert.equal(c.leader, b.id);
  w.command('blue', { type: 'move', unit: c.id, x: 0, z: 2000 }); assert.equal(c.leader, null);
  crew(w, c.id, 'follow'); w.damage(b, 999); run(w, 2); assert.deepEqual([a.leader, c.leader], [null, a.id], 'nobody took the lead');
});

test('the attack crew fires only when told to and saves its reserve', () => {
  const w = arena([{ cls: 'destroyer', name: 'D', x: 0, z: 0, h: 0 }], [{ cls: 'destroyer', name: 'E', x: 5000, z: 0, h: 0 }]), [d, e] = w.units; e.hp = 1e6;
  run(w, 60); assert.equal(d.missiles, d.spec.missiles, 'fired without orders');
  crew(w, d.id, 'attack'); run(w, 900);
  assert.equal(d.missiles, d.spec.missiles * CREW.attack[0].reserve);
  e.x = d.x + 1500; e.z = d.z; assert.ok(run(w, 60, () => d.gun !== null), 'gun stayed silent');
  w.command('blue', { type: 'ceasefire', unit: d.id }); run(w, 5); assert.equal(d.gun, null, 'fired on after a cease fire');
});

test('the sonar crew pings only once a torpedo has given the ship away, then marks the spot', () => {
  const w = arena([{ cls: 'frigate', name: 'F', x: 0, z: 0, h: 0 }], [{ ...HUNTER, x: 2200, z: 0 }]), [f, e] = w.units;
  crew(w, f.id, 'sonar'); run(w, 30);
  assert.ok(f.cd.ping <= 0, 'gave itself away'); assert.equal(f.buoys, f.spec.buoys);
  fireTorpedo(w, e, [{ x: 1000, z: 0 }], 'direct', 'snake');
  assert.ok(run(w, 10, () => f.cd.ping > 0), 'no ping'); assert.ok(run(w, 10, () => f.buoys < f.spec.buoys), 'no buoy');
  assert.ok(w.weapons.some((o) => o.kind === 'buoy' && dist(o, e) < 700));
});

test('crew orders are checked like any other', () => {
  const w = arena([{ cls: 'attackSub', name: 'S', x: 0, z: 0, h: 0, depth: 60, crew: { attack: 0 } }], [{ cls: 'frigate', name: 'E', x: 3000, z: 0, h: 0 }]), [s, e] = w.units;
  for (const station of ['sonar', 'attack', '__proto__', 'toString', null, 7]) crew(w, s.id, /** @type {any} */ (station));
  crew(w, e.id, 'attack'); crew(w, s.id, 'follow', true, e.id); crew(w, s.id, 'follow'); run(w, 5);
  assert.deepEqual(s.duty, { attack: false, sonar: false, dodge: true, helo: false }); assert.equal(e.duty.attack, false); assert.equal(s.leader, null);
});

test('every vessel starts with crew levels that exist', () => {
  for (const [cls, s] of Object.entries(UNITS)) for (const k of /** @type {Station[]} */ (Object.keys(CREW))) assert.ok(s.crew[k] >= 0 && s.crew[k] <= CREW[k].length, `${cls} ${k}`);
});
