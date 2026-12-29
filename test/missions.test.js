import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Match } from '../server/match.js';
import { bring, intercept, keepAll, sink, unhurt } from '../server/missions/goals.js';
import { campaign, missions } from '../server/missions/index.js';
import { fireMissile, fireTorpedo } from '../server/weapons.js';
import { World } from '../server/world.js';
import { DRAFT, UNITS } from '../shared/config.js';
import { dist } from '../shared/math.js';
import { arena, run } from './arena.js';
/** @import { ServerMessage, Snapshot, Vec2 } from '../shared/types.js' */
/** @import { Goal, Mission, Spawn } from '../server/missions/index.js' */

/** A match on open sea with the player on blue. @param {Spawn[]} blue @param {Spawn[]} red @param {Goal[]} goals */
function match(blue, red, goals) {
  /** @type {Mission} */
  const m = { ...missions['clear-water'], map: { seed: 5, size: 14000, groups: 0, clear: [], islands: [] }, forts: {}, units: { blue, red }, goals: { blue: goals, red: [] } };
  /** @type {Snapshot[]} */
  const snaps = [], game = new Match(m, { solo: true }); game.join((/** @type {ServerMessage} */ s) => { if (s.t === 'snap') snaps.push(s); });
  return { w: game.world, last: () => { game.broadcast(); return /** @type {Snapshot} */ (snaps.at(-1)); } };
}
/** @type {Spawn} */
const CORVETTE = { cls: 'corvette', name: 'Petrel', x: 0, z: 0, h: 0 };
/** @param {Partial<Spawn>} [s] @returns {Spawn} */
const freighter = (s) => ({ cls: 'freighter', name: 'F', x: 0, z: 0, h: 0, route: [{ x: 1500, z: 0 }], ...s });

test('every mission has its own name, words for both endings and goals to win by', () => {
  assert.equal(new Set(campaign.map((m) => m.id)).size, campaign.length);
  for (const m of Object.values(missions)) {
    for (const s of [m.title, m.brief, m.ends.win.title, m.ends.win.text, m.ends.lose.title, m.ends.lose.text]) assert.ok(s, m.id);
    const w = new World(m), must = m.goals.blue.filter((g) => !g.optional);
    assert.ok(must.length && must.every((g) => g.check(w) === 'open') && m.goals.blue.every((g) => g.check(w) !== 'failed'), `${m.id} is decided before it starts`);
    assert.ok(m.units.blue.length <= 3, `${m.id} has more vessels than the panel`);
  }
});

test('no two missions of the campaign give you the same ships', () => {
  const fleets = campaign.map((m) => m.units.blue.map((u) => u.cls).sort().join()); assert.equal(new Set(fleets).size, fleets.length, fleets.join(' | '));
});

test('convoy routes and harbours lie in water deep enough', () => {
  for (const m of Object.values(missions)) {
    const w = new World(m), wet = (/** @type {Vec2} */ p, /** @type {string} */ what) => assert.ok(w.terrain.height(p.x, p.z) < -DRAFT, `${m.id}: ${what} at ${Math.round(p.x)}, ${Math.round(p.z)}`);
    for (const u of [...m.units.blue, ...m.units.red]) for (const p of u.route ?? []) wet(p, u.name);
    for (const g of [...m.goals.blue, ...m.goals.red]) if (g.zone) { wet(g.zone, g.zone.name); for (const p of g.zone.lane ?? []) wet(p, 'lane'); }
  }
});

test('a spawn can start damaged, short of weapons and with its radar off', () => {
  const [u] = arena([{ cls: 'frigate', name: 'K', x: 0, z: 0, h: 0, hull: 0.33, radar: false, stock: { missiles: 4, torpedoes: 1, lightTorpedoes: 2 } }], []).units;
  assert.deepEqual([u.hp / u.spec.hp, u.radar, u.missiles, u.torpedoes, u.helo?.stock, u.sams], [0.33, false, 4, 1, 2, UNITS.frigate.sams]);
  assert.equal(u.tubes.filter((t) => t >= 1).length, 1, 'a torpedo in every tube although there is only one on board');
});

test('merchants sail their route into port, where nobody can reach them', () => {
  const { w, last } = match([{ ...CORVETTE, x: -5000, z: 5000 }], [freighter()], [intercept('red', 0, 'x')]);
  assert.equal(last().objectives[0].state, 'open');
  assert.ok(run(w, 260, () => w.arrived.length === 1), 'never arrived'); assert.equal(w.of('red').length, 0);
  assert.deepEqual([last().objectives[0].state, last().result], ['failed', 'lose'], 'losing the only goal has to end the mission');
});

test('sinking enough merchants wins, even when the last of them gets through', () => {
  const { w, last } = match([{ ...CORVETTE, x: -5000, z: 5000 }], [freighter(), freighter({ z: 900, name: 'G', route: [{ x: 1500, z: 900 }] })], [intercept('red', 1, 'x')]);
  w.damage(w.of('red')[0], 999); assert.equal(last().result, null, 'one is still at sea');
  assert.ok(run(w, 260, () => w.arrived.length === 1)); assert.equal(last().result, 'win');
});

test('a vessel that has to get somewhere in time shows the time left, and loses when it is over', () => {
  const zone = { x: 3000, z: 0, r: 300, name: 'Port' }, start = () => match([CORVETTE], [freighter({ x: -6000, z: -6000, route: [{ x: 6000, z: -6000 }] })], [bring('blue', 'Petrel', zone, 'x', 60), keepAll('blue', 1, 'y')]);
  const late = start(); run(late.w, 20); assert.deepEqual([late.last().objectives[0].left, late.last().objectives[0].zone?.name, late.last().result], [40, 'Port', null]);
  run(late.w, 41); assert.equal(late.last().result, 'lose');
  const good = start(); Object.assign(good.w.of('blue')[0], { x: 2900 }); const s = good.last();
  assert.deepEqual([s.result, ...s.objectives.map((o) => o.state)], ['win', 'done', 'done'], 'what had to hold until the end has held');
});

test('goals to keep ships whole fail without losing the mission', () => {
  const { w, last } = match([CORVETTE, { ...CORVETTE, name: 'Swift', z: 500 }], [freighter({ x: 6000, route: [{ x: -6000, z: 6000 }] })], [sink('red', ['freighter'], 'x'), unhurt('blue', 0.5, 'y'), keepAll('blue', 2, 'z')]);
  const u = w.of('blue')[0]; w.damage(u, u.spec.hp * 0.6); assert.deepEqual([last().result, ...last().objectives.map((o) => o.state)], [null, 'open', 'failed', 'open']);
  w.damage(u, 999); w.damage(w.of('red')[0], 999); assert.deepEqual([last().result, ...last().objectives.map((o) => o.state)], ['win', 'done', 'failed', 'failed']);
});

test('escorts stay ahead of the merchants and run down the track of a torpedo', () => {
  for (const cls of /** @type {const} */ (['corvette', 'frigate'])) {
    const w = arena([{ cls: 'attackSub', name: 'S', x: 1500, z: 2600, h: -1.57, depth: 60 }], [freighter({ x: -3500, route: [{ x: 6000, z: 0 }] }), { cls, name: 'E', x: -2400, z: 0, h: 0, escort: { ahead: 1200, side: 600 } }]);
    const [sub] = w.of('blue'), [ship, guard] = w.of('red'); w.auto.red = true;
    let ahead = 0, n = 0; run(w, 100, () => { n++; if (guard.x > ship.x + 200) ahead++; return false; }); assert.ok(ahead / n > 0.9, `${cls} ahead ${Math.round((ahead / n) * 100)}% of the time`);
    const before = dist(guard, sub); fireTorpedo(w, sub, [{ x: ship.x + 900, z: 0 }], 'direct', 'snake');
    assert.ok(run(w, 60, () => !!guard.ai?.datum), `${cls} did not notice the torpedo`); const spot = guard.ai?.datum; assert.ok(spot && dist(spot, sub) < 1500, `${cls} looks in the wrong place`);
    // The frigate has a helicopter for this and can stay with the merchants.
    if (cls === 'frigate') assert.ok(run(w, 60, () => !!guard.helo?.out && dist(guard.helo.out, spot) < 300), 'no helicopter came');
    else assert.ok(run(w, 80, () => dist(guard, sub) < before - 1000), `still ${Math.round(dist(guard, sub))} m away`);
  }
});

test('a missile goes for the camp it was sent to, not for the one before it', () => {
  // Both camps are moved by hand onto the flat sea, one behind the other in the line of fire.
  const w = arena([{ cls: 'frigate', name: 'K', x: 0, z: 0, h: 0 }], [], 3, { forts: { red: [{ cls: 'battery', name: 'far', x: 3000, z: 0, h: 0 }, { cls: 'torpedoPost', name: 'near', x: 2600, z: 60, h: 0 }] } });
  const [far, near] = w.forts('red'); for (const f of [far, near]) f.y = 10; far.posture = near.posture = 'hold';
  assert.ok(run(w, 30, () => [...w.contacts.blue.values()].filter((c) => c.domain === 'land').length === 2), 'camps not found');
  const at = [...w.contacts.blue.values()].find((c) => c.unit === far); assert.ok(at); fireMissile(w, w.of('blue')[0], at, at.id); run(w, 30);
  assert.deepEqual([far.hp < far.spec.hp, near.hp < near.spec.hp], [true, false]);
});
