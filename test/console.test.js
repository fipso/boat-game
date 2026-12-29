import assert from 'node:assert/strict';
import { test } from 'node:test';
import { layout, modules } from '../client/hud/layout.js';
import { missions } from '../server/missions/index.js';
/** @import { ShipClass } from '../shared/types.js' */

/** @param {ShipClass[]} fleet the gaps each vessel leaves, after checking that nothing overlaps */
function gaps(fleet) {
  const { tight, slots, at, width } = layout(fleet);
  return fleet.map((c) => {
    let end = 0, gap = 0;
    for (const [id, need] of modules(c, tight)) { assert.ok(at[id] >= end, `${id} of the ${c} overlaps the module before it`); assert.ok(slots[id] >= need, `${id} of the ${c} is too narrow`); gap += at[id] - end; end = at[id] + slots[id]; }
    assert.equal(end, width, `the sensors of the ${c} are not at the right end`); return gap;
  });
}

test('the console has no gaps when all vessels are alike', () => {
  for (const c of /** @type {ShipClass[]} */ (['destroyer', 'frigate', 'corvette', 'attackSub', 'dieselSub'])) assert.deepEqual(gaps([c, c, c]), [0, 0, 0], c);
  assert.ok(layout(['corvette']).width < 560, 'three corvettes do not need a wide console');
});

test('the console of a mixed fleet is no wider than its fullest vessel needs', () => {
  for (const m of Object.values(missions)) for (const side of [m.units.blue, m.units.red]) assert.equal(Math.min(...gaps(side.map((u) => u.cls))), 0, m.id);
});

test('modules keep their place in fleets that are not in a mission yet', () => {
  gaps(['corvette', 'destroyer']); gaps(['dieselSub', 'corvette', 'frigate']); gaps(['attackSub', 'corvette']);
});
