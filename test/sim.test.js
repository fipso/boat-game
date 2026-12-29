import assert from 'node:assert/strict';
import { test } from 'node:test';
import WebSocket from 'ws';
import { start } from '../server/index.js';
import { Match } from '../server/match.js';
import { missions } from '../server/missions/index.js';
import { fireMissile } from '../server/weapons.js';
import { World } from '../server/world.js';
import { DRAFT, UNITS } from '../shared/config.js';
import { planCourse } from '../shared/course.js';
import { dist, rng } from '../shared/math.js';
import { arena, run } from './arena.js';
/** @import { ServerMessage, Snapshot, TorpedoMode } from '../shared/types.js' */

test('every unit spawns in water it can float in', () => {
  for (const m of Object.values(missions)) {
    const w = new World(m);
    for (const u of [...w.of('blue'), ...w.of('red')]) assert.ok(w.terrain.height(u.x, u.z) < -DRAFT - u.depth, `${m.id} ${u.name} at ${w.terrain.height(u.x, u.z).toFixed(0)} m`);
  }
});

test('courses go around islands', () => {
  const w = new World(missions['clear-water']), rand = rng(9), span = w.terrain.size - 1500;
  let n = 0, blockedDirect = 0, dry = 0;
  while (n < 400) {
    const a = { x: (rand() - 0.5) * span, z: (rand() - 0.5) * span, h: rand() * 6.28 }, b = { x: (rand() - 0.5) * span, z: (rand() - 0.5) * span };
    if (w.terrain.height(a.x, a.z) > -40 || w.terrain.height(a.x + 300 * Math.cos(a.h), a.z + 300 * Math.sin(a.h)) > -20) continue;
    n++; if (w.terrain.blocked(a, b)) blockedDirect++;
    if (planCourse(w.nav, a, b, 200).path.some((p) => w.terrain.height(p.x, p.z) > -DRAFT)) dry++;
  }
  assert.ok(blockedDirect > 50, 'map has too few obstacles to prove anything');
  assert.ok(dry / n < 0.02, `${dry} of ${n} courses touch a shoal`);
});

test('a ship pointed at a beach backs off and still arrives', () => {
  const w = new World(missions['clear-water']), u = w.of('blue')[0], i = w.terrain.islands[0];
  w.units = [u]; let x = i.x - i.r * 2.5; while (w.terrain.height(x + 90, i.z) < -DRAFT) x += 5;
  u.x = x - 20; u.z = i.z; u.h = 0; u.v = 30;
  w.command('blue', { type: 'move', unit: u.id, x: i.x - 1300, z: i.z + 900 });
  assert.ok(run(w, 200, () => !u.path.length && u.v < 1), 'stuck');
});

test('a ship reaches the ordered point and heading', () => {
  const w = arena([{ cls: 'destroyer', name: 'A', x: 0, z: 0, h: 0 }], []), u = w.units[0];
  w.command('blue', { type: 'move', unit: u.id, x: 1200, z: 700, h: Math.PI });
  assert.ok(run(w, 150, () => !u.path.length && u.v < 1), 'never arrived');
  assert.ok(dist(u, { x: 1200, z: 700 }) < 60, `stopped ${dist(u, { x: 1200, z: 700 }).toFixed(0)} m away`);
  assert.ok(Math.cos(u.h - Math.PI) > 0.95, 'wrong final heading');
});

for (const mode of /** @type {TorpedoMode[]} */ (['direct', 'search'])) test(`${mode} torpedo hits`, () => {
  const w = arena([{ cls: 'attackSub', name: 'S', x: 0, z: 0, h: 0, depth: 60 }], [{ cls: 'corvette', name: 'E', x: 2300, z: mode === 'search' ? 420 : 40, h: 1.5 }]);
  w.command('blue', { type: 'torpedo', unit: 1, path: [{ x: 1400, z: 0 }], mode, pattern: 'snake' });
  w.units[1].posture = 'hold';
  assert.ok(run(w, 120, () => w.units.length === 1), 'target survived');
});

test('waiting torpedo sleeps on the seabed until a ship passes', () => {
  const w = arena([{ cls: 'attackSub', name: 'S', x: 0, z: 0, h: 0, depth: 60 }], [{ cls: 'corvette', name: 'E', x: 6200, z: 200, h: Math.PI }]);
  w.units[1].posture = 'hold';
  w.command('blue', { type: 'torpedo', unit: 1, path: [{ x: 1200, z: 0 }], mode: 'wait', pattern: 'circle' });
  run(w, 60);
  assert.equal(w.weapons[0].state, 'sleep');
  w.command('red', { type: 'speed', unit: 2, level: 3 });
  w.command('red', { type: 'move', unit: 2, x: 200, z: 200 });
  assert.ok(run(w, 200, () => w.units.length === 1), 'target survived');
});

test('depth orders stop above the seabed', () => {
  const w = arena([{ cls: 'attackSub', name: 'S', x: 0, z: 0, h: 0, depth: 20 }], []);
  w.command('blue', { type: 'depth', unit: 1, depth: 9999 }); run(w, 120);
  assert.ok(w.units[0].depth > 200 && w.units[0].depth <= 320);
});

test('snapshots never contain an undetected enemy or its true position', () => {
  const m = new Match(missions['clear-water'], { solo: true });
  /** @type {Snapshot[]} */
  const got = [];
  m.join((s) => { if (s.t === 'snap') got.push(s); });
  for (let i = 0; i < 400; i++) m.advance(0.05);
  const red = m.world.of('red');
  for (const s of got) {
    assert.ok(s.units.every((u) => m.world.units.some((o) => o.id === u.id && o.side === 'blue')));
    for (const c of s.contacts) if (c.err > 300) assert.ok(red.every((r) => dist(r, c) > 40), 'uncertain contact sits on the real ship');
  }
  assert.equal(got[1].contacts.length, 0, 'enemy visible at the start');
  assert.ok(!JSON.stringify(got[1]).includes('Contact A'));
});

test('clients cannot order the other side or send junk', () => {
  const w = new World(missions.skirmish), red = w.of('red')[0], blue = w.of('blue')[0];
  w.command('blue', { type: 'move', unit: red.id, x: 0, z: 0 }); assert.equal(red.path.length, 0);
  for (const bad of [null, {}, { type: 'move', unit: blue.id, x: NaN, z: 0 }, { type: 'depth', unit: blue.id, depth: 'x' }, { type: 'torpedo', unit: blue.id, path: [null], mode: 'direct', pattern: 'snake' }, { type: 'speed', unit: blue.id, level: 99 }])
    w.command('blue', /** @type {any} */ (bad));
  assert.equal(blue.path.length, 0); assert.equal(blue.level, 2);
});

test('a computer battle stays sane and draws blood', () => {
  let lost = 0;
  for (const seed of [1, 2, 3]) {
    const w = new World(missions['clear-water'], seed); w.auto.blue = true;
    for (const [i, u] of w.of('blue').entries()) u.ai = { patrol: [{ x: -1500, z: 1000 + i * 300 }, { x: 4600, z: -2200 + i * 300 }], leg: -1, next: 0, evade: 0, strike: 0, hide: 0 };
    run(w, 15 * 60);
    for (const o of [...w.units, ...w.weapons]) assert.ok(Number.isFinite(o.x + o.z + o.h), 'position is not a number');
    lost += 6 - w.of('blue').length - w.of('red').length;
  }
  assert.ok(lost >= 3, `only ${lost} vessels lost in three battles`);
});

test('two players share one online match', async () => {
  const host = start(0); await new Promise((r) => host.http.on('listening', r));
  const port = /** @type {import('node:net').AddressInfo} */ (host.http.address()).port;
  const join = () => new Promise((/** @type {(v: { ws: WebSocket, log: ServerMessage[] }) => void} */ ok) => {
    const ws = new WebSocket(`ws://localhost:${port}/ws?room=a`);
    /** @type {ServerMessage[]} */
    const log = [];
    ws.on('open', () => ws.send(JSON.stringify({ t: 'join' })));
    ws.on('message', (d) => { log.push(JSON.parse(String(d))); if (log.length === 1) ok({ ws, log }); });
  });
  const a = await join(), b = await join(), c = await join();
  assert.equal(a.log[0].t === 'welcome' && a.log[0].side, 'blue');
  assert.equal(b.log[0].t === 'welcome' && b.log[0].side, 'red');
  assert.equal(c.log[0].t, 'full');
  const first = /** @type {Snapshot} */ (await until(() => b.log.find((s) => s.t === 'snap')));
  const u = first.units[0];
  b.ws.send(JSON.stringify({ t: 'cmd', cmd: { type: 'move', unit: u.id, x: u.x - 1500, z: u.z } }));
  await until(() => b.log.some((s) => s.t === 'snap' && s.units[0].v > 2));
  const mine = a.log.filter((s) => s.t === 'snap').at(-1);
  assert.ok(mine && mine.t === 'snap' && mine.units.every((o) => o.id !== u.id));
  host.close();
});

test('a broken request does not take the server down', async () => {
  const host = start(0); await new Promise((r) => host.http.on('listening', r));
  const at = `localhost:${/** @type {import('node:net').AddressInfo} */ (host.http.address()).port}`;
  assert.equal((await fetch(`http://${at}/%`)).status, 400);
  const ws = new WebSocket(`ws://${at}/ws`); ws.on('error', () => {}); ws.on('open', () => ws.send('x'.repeat(40000)));
  assert.equal(await new Promise((r) => ws.on('close', r)), 1009);
  assert.equal((await fetch(`http://${at}/%`)).status, 400);
  host.close();
});

/** @template T @param {() => T} f @returns {Promise<NonNullable<T>>} */
async function until(f) { for (let i = 0; i < 100; i++) { const v = f(); if (v) return /** @type {NonNullable<T>} */ (v); await new Promise((r) => setTimeout(r, 50)); } throw new Error('timed out'); }

test('missiles get through once there are more of them than the defence can handle', () => {
  /** Share of a salvo that hits, over many tries. @param {number} n @param {number} sams @param {number} guns */
  const through = (n, sams, guns) => {
    let hits = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const w = arena([{ cls: 'destroyer', name: 'B', x: 0, z: 0, h: seed }], [{ cls: 'corvette', name: 'R', x: 4200, z: 0, h: 3 }], seed), b = w.of('blue')[0], r = w.of('red')[0];
      b.sams = sams; b.turrets.length = guns; w.damage = () => { hits++; };
      for (let i = 0; i < n; i++) { r.cd.missile = 0; r.missiles = 8; fireMissile(w, r, b, null); run(w, 0.4); }
      run(w, 25);
    }
    return hits / 40 / n;
  };
  const { sams, turrets } = UNITS.destroyer;
  assert.ok(through(2, sams, turrets.length) < 0.1, 'two missiles should not get through'); assert.ok(through(1, 0, 0) > 0.95, 'nothing else stops a missile');
  const one = through(4, 0, 1), all = through(4, 0, turrets.length); assert.ok(all < one * 0.6, `turrets share the work: ${one} with one, ${all} with all`);
  const few = through(3, sams, turrets.length), many = through(16, sams, turrets.length); assert.ok(many > few + 0.05, `${few} of a few, ${many} of many`);
});
