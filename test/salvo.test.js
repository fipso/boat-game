import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MISSILE, UNITS } from '../shared/config.js';
import { arena, run } from './arena.js';
/** @import { UnitClass } from '../shared/types.js' */
/** @import { World } from '../server/world.js' */

/** @param {UnitClass} cls */
const duel = (cls) => { const w = arena([{ cls, name: 'A', x: 0, z: 0, h: 0 }], [{ cls: 'corvette', name: 'E', x: 5000, z: 0, h: 0 }, { cls: 'corvette', name: 'F', x: 0, z: 5000, h: 0 }]); for (const u of w.of('red')) u.posture = 'hold'; return w; };
/** @param {World} w @param {any} count @param {{ x: number, z: number }} [at] */
const fire = (w, count, at = { x: 5000, z: 0 }) => w.command('blue', { type: 'missile', unit: 1, ...at, count });
const flying = (/** @type {World} */ w) => w.weapons.filter((o) => o.kind === 'missile');

for (const [cls, volley] of /** @type {[UnitClass, number][]} */ ([['destroyer', 4], ['frigate', 2], ['attackSub', 1]])) test(`a ${cls} sends ${volley} at once`, () => {
  const w = duel(cls), u = w.units[0]; fire(w, 4);
  run(w, 0.9); assert.equal(flying(w).length, volley, 'first volley');
  run(w, 4.5); assert.equal(flying(w).length, 4, 'the whole order'); assert.equal(u.missiles, u.spec.missiles - 4);
  run(w, 5); assert.equal(u.missiles, u.spec.missiles - 4, 'kept firing');
});

test('salvos at different targets go one after another', () => {
  const w = duel('destroyer'); fire(w, 3); fire(w, 3, { x: 0, z: 5000 }); run(w, 3);
  assert.deepEqual(flying(w).map((m) => m.goal?.x), [5000, 5000, 5000, 0, 0, 0]);
});

test('an order never takes more missiles than are left', () => {
  const w = duel('frigate'), u = w.units[0]; fire(w, 5); fire(w, 99); fire(w, 1);
  assert.deepEqual(u.salvos.map((s) => s.left), [5, 3]); run(w, 12);
  assert.equal(u.missiles, 0); assert.equal(u.salvos.length, 0); fire(w, 2); assert.equal(u.salvos.length, 0);
});

test('junk counts fire one missile, and vessels without any fire none', () => {
  for (const bad of [undefined, null, NaN, Infinity, 'x', 0, -5, 1.9]) { const w = duel('destroyer'); fire(w, bad); assert.deepEqual(w.units[0].salvos.map((s) => s.left), [1], String(bad)); }
  const w = duel('dieselSub'); fire(w, 4); run(w, 3); assert.equal(flying(w).length, 0);
});

test('a submarine that dives keeps the rest of its salvo', () => {
  const w = duel('attackSub'), u = w.units[0]; fire(w, 4); run(w, 0.5); u.depth = u.depthOrder = 90; run(w, 6);
  assert.equal(u.missiles, 3); assert.equal(u.salvos.length, 0);
});

test('every vessel with missiles can launch them', () => { for (const s of Object.values(UNITS)) assert.equal(s.volley > 0, s.missiles > 0, s.label); assert.ok(MISSILE.ripple < MISSILE.cooldown); });
