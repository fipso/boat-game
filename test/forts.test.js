import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Match } from '../server/match.js';
import { missions } from '../server/missions/index.js';
import { fireMissile, fireTorpedo } from '../server/weapons.js';
import { World } from '../server/world.js';
import { UNITS } from '../shared/config.js';
import { dist } from '../shared/math.js';
import { arena, run, shore, summit } from './arena.js';
/** @import { FortClass, Snapshot } from '../shared/types.js' */
/** @import { FortSpawn, Spawn } from '../server/missions/index.js' */

const ISLAND = { x: 0, z: 0, r: 420 }, TOP = summit(ISLAND), SHORE = shore(ISLAND);
/** One island at 0,0 with a red fort on top of it, or by the water when it has torpedoes. @param {FortClass} cls @param {Spawn[]} blue @param {number} [seed] @param {Spawn[]} [red] */
function island(cls, blue, seed = 3, red = []) {
  const w = arena(blue, red, seed, { islands: [ISLAND], forts: { red: [/** @type {FortSpawn} */ ({ cls, name: 'Fort', ...(cls === 'torpedoPost' ? SHORE : TOP), h: 0 })] } });
  return { w, fort: w.forts('red')[0], ship: w.of('blue')[0] };
}
const FRIGATE = /** @type {const} */ ({ cls: 'frigate', name: 'F', h: 1.57 });

test('every fort in a mission stands on level ground and looks out to sea', () => {
  for (const m of Object.values(missions)) {
    const w = new World(m), t = w.terrain;
    for (const f of [...w.forts('blue'), ...w.forts('red')]) {
      const rim = Array.from({ length: 32 }, (_, i) => t.height(f.x + Math.cos(i / 5) * (i % 2 ? 42 : 20), f.z + Math.sin(i / 5) * (i % 2 ? 42 : 20)));
      assert.ok(Math.min(...rim) > 3, `${m.id} ${f.name} has its feet in the water`); assert.ok(Math.max(...rim) - Math.min(...rim) < 9, `${m.id} ${f.name} stands on a slope`);
      let sea = 0, seen = 0;
      for (let i = 0; i < 64; i++) { const p = { x: f.x + Math.cos(i / 10.2) * 2500, z: f.z + Math.sin(i / 10.2) * 2500 }; if (t.height(p.x, p.z) < -20) { sea++; if (!t.blocked(p, f, f.y + 14)) seen++; } }
      assert.ok(seen > sea * 0.6, `${m.id} ${f.name} sees ${seen} of ${sea} points`);
    }
  }
});

test('artillery fires at ships in reach, and turning throws it off', () => {
  /** @param {number} z @param {boolean} [turn] */
  const left = (z, turn) => {
    let hp = 0;
    for (let s = 1; s <= 8; s++) {
      const { w, ship } = island('battery', [{ ...FRIGATE, x: -1500, z }], s); w.command('blue', { type: 'speed', unit: ship.id, level: 3 }); ship.missiles = 0;
      for (let i = 1; i <= 12; i++) w.command('blue', { type: 'move', unit: ship.id, x: -1500 + i * 500, z: z + (turn ? (i % 2 ? 420 : 0) : 0), queue: i > 1 });
      run(w, 75); hp += Math.max(0, ship.hp) / ship.spec.hp / 8;
    }
    return hp;
  };
  const away = left(UNITS.battery.gun + 900), straight = left(1800), turning = left(1800, true);
  assert.equal(away, 1, 'fired beyond its reach'); assert.ok(straight < 0.9, `lost only ${1 - straight}`); assert.ok(turning > straight, `${turning} turning, ${straight} straight on`);
});

test('a ship is told when a battery opens fire on it, and from where', () => {
  const { w, fort } = island('battery', [{ ...FRIGATE, x: -1500, z: 1800 }]); assert.ok(run(w, 75, () => w.shells.some((s) => s.from === fort)), 'never fired');
  assert.ok(w.outbox.blue.some((e) => e.type === 'log' && e.level === 'warn' && /^F: under artillery fire, bearing \d{3}$/.test(e.text)), 'no warning');
});

test('artillery leaves submarines alone', () => {
  const { w, fort } = island('battery', [{ cls: 'attackSub', name: 'S', x: 1900, z: 0, h: 0, depth: 90 }]);
  assert.ok(!run(w, 60, () => fort.gun !== null || w.shells.length > 0));
});

for (const [cls, x, z] of /** @type {[FortClass, number, number][]} */ ([['samSite', 2600, 0], ['flak', -300, 850]])) test(`${cls} shoots down missiles meant for others`, () => {
  /** @param {FortClass} with_ */
  const hits = (with_) => {
    let n = 0;
    for (let s = 1; s <= 15; s++) {
      const { w, ship } = island(with_, [{ ...FRIGATE, x: x + 4500, z }], s, [{ cls: 'corvette', name: 'C', x, z, h: 1.57 }]), c = w.of('red')[0]; c.posture = 'hold'; w.damage = (u) => { if (u === c) n++; };
      for (let i = 0; i < 3; i++) { ship.cd.missile = 0; fireMissile(w, ship, c, null); run(w, 0.5); } run(w, 30);
    }
    return n / 45;
  };
  const without = hits('torpedoPost'), covered = hits(cls); assert.ok(without > 0.95 && covered < 0.5, `${without} hit without, ${covered} with`);
});

test('a torpedo battery launches from the shore and hits', () => {
  let hits = 0;
  for (let s = 1; s <= 6; s++) {
    const { w, fort, ship } = island('torpedoPost', [{ ...FRIGATE, x: 2000, z: -400 }], s); ship.missiles = 0; ship.duty.dodge = false; ship.posture = 'hold';
    w.command('blue', { type: 'move', unit: ship.id, x: 2000, z: 3000 });
    assert.ok(run(w, 40, () => w.weapons.some((o) => o.kind === 'torpedo')), 'never fired'); const t = w.weapons.find((o) => o.kind === 'torpedo');
    assert.ok(t && w.terrain.height(t.x, t.z) < 0, 'launched on dry land'); assert.equal(fort.torpedoes, UNITS.torpedoPost.torpedoes - 1);
    run(w, 90); if (ship.hp < ship.spec.hp) hits++;
  }
  assert.ok(hits >= 4, `${hits} of 6`);
});

test('missiles and guns destroy a fort, torpedoes ignore it', () => {
  const { w, fort, ship } = island('samSite', [{ ...FRIGATE, x: 2200, z: 0 }], 3, [{ cls: 'corvette', name: 'C', x: 900, z: 0, h: 1.57 }]); fort.sams = 0; const c = w.of('red')[0]; c.posture = 'hold';
  assert.ok(run(w, 20, () => [...w.contacts.blue.values()].some((o) => o.cls === 'samSite')), 'never found'); const seen = [...w.contacts.blue.values()].find((o) => o.domain === 'land'); assert.ok(seen);
  fireTorpedo(w, ship, [{ x: 1600, z: 0 }], 'direct', 'snake', seen.id); w.damage(c, 999); run(w, 60); assert.equal(fort.hp, fort.spec.hp, 'a torpedo climbed the hill');
  fireMissile(w, ship, seen, seen.id); run(w, 20); assert.ok(fort.hp < fort.spec.hp, 'missile missed');
  w.command('blue', { type: 'gun', unit: ship.id, x: seen.x, z: seen.z, contact: seen.id }); assert.ok(run(w, 90, () => !w.forts('red').length), 'guns did nothing');
});

test('a missile sent at a fort flies past ships, and the other way round', () => {
  for (const land of [true, false]) {
    const { w, fort, ship } = island('flak', [{ ...FRIGATE, x: 3200, z: 0 }], 3, [{ cls: 'corvette', name: 'C', x: 700, z: 0, h: 1.57 }]), c = w.of('red')[0]; c.posture = fort.posture = 'hold'; run(w, 5);
    const at = [...w.contacts.blue.values()].find((o) => o.unit === (land ? fort : c)); assert.ok(at);
    for (let i = 0; i < 2; i++) { fireMissile(w, ship, at, at.id); run(w, 2); } run(w, 20);
    assert.deepEqual([fort.hp < fort.spec.hp, c.hp < c.spec.hp], [land, !land]);
  }
});

test('a fort that was found once stays on the chart', () => {
  const { w, fort, ship } = island('battery', [{ ...FRIGATE, x: 4000, z: 0 }]); run(w, 10); fort.radar = false;
  const c = [...w.contacts.blue.values()][0]; assert.equal(c.cls, 'battery'); ship.x = 6800; ship.z = 6800; ship.radar = false; run(w, 400);
  assert.equal(w.contacts.blue.size, 1); assert.ok(!c.live && dist(c, c.unit) < 1);
});

test('the radar of a fort gives it away from afar, but only slowly', () => {
  // 6600 m is outside the frigate's radar, so it can only listen.
  const { w } = island('battery', [{ ...FRIGATE, x: -6600, z: 0, h: 0 }]); run(w, 10);
  const c = [...w.contacts.blue.values()][0]; assert.ok(c && c.err > 450, `known to ${c?.err} m after 10 s`); assert.equal(c.cls, null);
  run(w, 240); assert.ok(c.err < 130, `known to ${c.err} m after 250 s`); assert.equal(c.cls, 'battery');
});

test('forts take no orders, stay secret and do not keep a lost side alive', () => {
  const m = new Match(missions['clear-water'], { solo: true }), w = m.world, own = w.forts('blue')[0]; 
  /** @type {Snapshot[]} */
  const got = [];
  m.join((s) => { if (s.t === 'snap') got.push(s); });
  for (const cmd of /** @type {const} */ ([{ type: 'move', unit: own.id, x: 0, z: 0 }, { type: 'radar', unit: own.id, on: false }])) w.command('blue', cmd);
  assert.ok(!own.path.length && own.radar);
  for (let i = 0; i < 200; i++) m.advance(0.05);
  for (const s of got) { assert.deepEqual(s.forts.map((f) => f.name), [own.name]); assert.equal(s.units.length, 3); assert.equal(s.contacts.length, 0); assert.ok(!JSON.stringify(s).includes('Contact D')); }
  for (const u of w.of('blue')) w.damage(u, 999); m.advance(0.2); assert.equal(m.result.blue, 'lose');
});
