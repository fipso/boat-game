import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Fingers, HOLD } from '../client/fingers.js';
import { Game } from '../client/game.js';
import { aside, covered, frame, has, places, threat } from '../client/hud/thumbs.js';
import { Session } from '../client/net.js';
import { bindTouch } from '../client/touch.js';
import { Match } from '../server/match.js';
import { missions } from '../server/missions/index.js';
import { clamp, dist } from '../shared/math.js';
import { createTerrain } from '../shared/terrain.js';
/** @import { ClientMessage, Command, ServerMessage, ShipClass, Vec2, WeaponView } from '../shared/types.js' */
/** @import { Gestures } from '../client/fingers.js' */

/** Fingers that write down what they mean. */
function hand() {
  /** @type {string[]} */
  const said = [], names = /** @type {const} */ (['tap', 'hold', 'pull', 'release', 'grab', 'drag', 'drop', 'cancel', 'pinch', 'spread', 'part', 'both']);
  const on = /** @type {Gestures} */ (/** @type {unknown} */ (Object.fromEntries(names.map((n) => [n, (/** @type {any[]} */ ...a) => said.push(n === 'tap' ? (a[2] ? 'tap twice' : 'tap') : n === 'grab' && a[4] ? 'grab freely' : n)]))));
  return { f: new Fingers(on), heard: () => said.splice(0) };
}

test('a tap, a press and a drag are told apart', () => {
  const { f, heard } = hand();
  f.press(1, 100, 100, 0); f.move(1, 104, 103); f.tick(100); f.lift(1, 120); assert.deepEqual(heard(), ['tap'], 'a finger never stands quite still');
  f.press(1, 100, 100, 1000); f.tick(1000 + HOLD); f.move(1, 160, 100); f.lift(1, 1900); assert.deepEqual(heard(), ['hold', 'pull', 'release']);
  f.press(1, 100, 100, 3000); f.move(1, 130, 100); f.tick(3900); f.move(1, 140, 100); f.lift(1, 4000); assert.deepEqual(heard(), ['grab', 'drag', 'drag', 'drop'], 'a drag never turns into a press');
  f.press(1, 100, 100, 5000); f.lift(1, 5000 + HOLD + 50); assert.deepEqual(heard(), ['hold', 'release'], 'a slow frame may miss the moment');
});

test('two taps in one place are a double tap, a third one starts over', () => {
  const { f, heard } = hand(), tap = (/** @type {number} */ x, /** @type {number} */ t) => { f.press(1, x, 50, t); f.lift(1, t + 60); };
  tap(100, 0); tap(106, 200); tap(103, 400); assert.deepEqual(heard(), ['tap', 'tap twice', 'tap']);
  tap(400, 1500); tap(100, 1700); assert.deepEqual(heard(), ['tap', 'tap'], 'two places');
  tap(100, 3000); tap(100, 4000); assert.deepEqual(heard(), ['tap', 'tap'], 'too slow');
});

test('a second finger takes back what the first was doing', () => {
  const { f, heard } = hand();
  f.press(1, 100, 100, 0); f.tick(HOLD); heard(); f.press(2, 200, 100, 500); assert.deepEqual(heard(), ['cancel', 'pinch']);
  f.move(2, 260, 100); f.lift(2, 700); f.move(1, 130, 100); f.lift(1, 900); assert.deepEqual(heard(), ['spread', 'part', 'grab freely', 'drag', 'drop'], 'the finger that is left moves the view and gives no order');
  f.press(1, 100, 100, 2000); f.press(2, 200, 100, 2040); f.move(2, 203, 101); f.lift(1, 2150); f.lift(2, 2170); assert.deepEqual(heard(), ['pinch', 'part', 'both']);
  f.press(1, 100, 100, 4000); f.move(1, 150, 100); heard(); f.press(2, 200, 100, 4100); f.press(3, 300, 100, 4200); f.lift(1, 4300); f.lift(3, 4300); f.lift(2, 4400); assert.deepEqual(heard(), ['cancel', 'pinch', 'part'], 'three fingers mean nothing');
  f.press(1, 100, 100, 6000); f.tick(6400); heard(); f.lose(); assert.deepEqual(heard(), ['cancel']); f.lift(1, 6500); assert.deepEqual(heard(), []);
});

// ---- the buttons

const FLEETS = Object.values(missions).flatMap((m) => [m.units.blue, m.units.red]).map((side) => side.map((u) => u.cls));

test('every weapon of a fleet has one place, and ping and crew are always at the bottom', () => {
  for (const fleet of FLEETS) {
    const all = places(fleet), spots = new Set(all.map((p) => `${p.col},${p.row}`)), low = Math.max(...all.map((p) => p.row));
    assert.equal(spots.size, all.length, `two buttons share a place: ${fleet}`); assert.ok(low <= 4, `${low + 1} rows do not fit on a phone: ${fleet}`);
    assert.deepEqual(all.filter((p) => p.row === low).map((p) => p.key), ['ping', 'crew']);
    for (const cls of fleet) for (const key of /** @type {const} */ (['torpedo', 'missile', 'gun', 'buoy', 'helo', 'tow'])) if (has(cls, key)) assert.ok(all.some((p) => p.key === key), `${cls} has no button for its ${key}`);
  }
});

test('markers move out from under the plates, and stay where they were otherwise', () => {
  const mid = { x: 422, y: 195 }, plates = [{ x0: 12, y0: 206, x1: 150, y1: 260 }, { x0: 12, y0: 266, x1: 150, y1: 380 }, { x0: 158, y0: 156, x1: 222, y1: 380 }];
  for (const p of [{ x: 20, y: 370 }, { x: 80, y: 263 }, { x: 190, y: 300 }, { x: 149, y: 210 }]) { const q = aside(p, mid, plates); assert.ok(!covered(q, plates), `${p.x},${p.y} is still covered at ${q.x},${q.y}`); assert.ok(Math.abs((q.x - mid.x) * (p.y - mid.y) - (q.y - mid.y) * (p.x - mid.x)) < 1e-6 * 1e5, 'it left the line it points along'); }
  assert.deepEqual(aside({ x: 600, y: 20 }, mid, plates), { x: 600, y: 20 });
});

test('the alarm tells what arrives first, and shows it together with its victim', () => {
  const units = bridge().game.units.slice(0, 1), u = units[0], w = (/** @type {number} */ id, /** @type {'torpedo' | 'missile'} */ kind, /** @type {number} */ x, own = false) => /** @type {WeaponView} */ ({ id, kind, own, x: u.x + x, z: u.z, h: 0, y: 0, state: 'run' });
  assert.equal(threat(units, []), null); assert.equal(threat(units, [w(1, 'torpedo', 900, true)]), null, 'your own are no threat');
  const t = threat(units, [w(1, 'torpedo', 900), w(2, 'missile', 1500), w(3, 'missile', 1600)]); assert.ok(t);
  assert.equal(t.kind, 'missile'); assert.equal(t.count, 2); assert.equal(t.at.id, 2); assert.equal(t.bearing, 90);
  const f = frame(t.at, t.unit, 400); assert.ok(f.H * 0.9 > dist(t.at, t.unit), 'both have to fit');
});

// ---- orders

/** The game with a real server behind it, on a flat 844 x 390 screen that looks straight down. @param {{ solo?: boolean, id?: keyof typeof missions }} [o] */
function bridge({ solo = true, id = 'clear-water' } = {}) {
  /** @type {(m: ServerMessage) => void} */
  let hear = () => {}; const match = new Match(missions[id], { solo });
  /** @type {ReturnType<Match['join']>} */
  let me = null;
  const session = new Session(/** @type {any} */ ({ listen: (/** @type {typeof hear} */ f) => { hear = f; }, send: (/** @type {ClientMessage | { t: 'join' }} */ m) => { if (m.t === 'join') me = match.join((s) => hear(s)); else if (me) match.receive(me, m); } }));
  const terrain = createTerrain(missions[id].map), view = {
    width: 844, height: 390, cam: { x: 0, z: 0, H: 1200 }, goal: { x: 0, z: 0, H: 1200 }, /** @type {Vec2 | null} */ grab: null,
    get k() { return this.height / this.cam.H; },
    project(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) { return { x: 422 + (x - this.cam.x) * this.k, y: 195 + (z - this.cam.z - y * 0.5) * this.k }; },
    ground(/** @type {number} */ x, /** @type {number} */ y) { return { x: this.cam.x + (x - 422) / this.k, z: this.cam.z + (y - 195) / this.k }; },
    dragTo(/** @type {Vec2} */ p, /** @type {number} */ x, /** @type {number} */ y) { const g = this.ground(x, y); this.cam.x += p.x - g.x; this.cam.z += p.z - g.z; },
    stretch(/** @type {Vec2} */ p, /** @type {number} */ H, /** @type {number} */ x, /** @type {number} */ y) { this.cam.H = clamp(H, 70, 20000); this.dragTo(p, x, y); },
    closeUp() { closer++; },
  };
  let closer = 0, pauses = 0, now = 0;
  const game = new Game(session, /** @type {any} */ (view), terrain), run = (/** @type {number} */ s) => { for (let i = 0; i < s * 20; i++) { match.advance(0.05); session.advance(0.05); } };
  run(1); game.menu = false; game.touch = true; const u = game.units[0]; game.select([u.id]); view.cam.x = u.x + 300; view.cam.z = u.z;
  /** @type {Command[]} */
  const said = []; session.onOrder = (c) => said.push(c);
  const touch = bindTouch(/** @type {any} */ ({ setPointerCapture() {} }), game, { pause: () => { pauses++; }, shut: () => false }), e = (/** @type {number} */ x, /** @type {number} */ y, id = 1) => /** @type {any} */ ({ pointerId: id, clientX: x, clientY: y, timeStamp: now, preventDefault() {} });
  return {
    game, view, match, session, run, touch, e, orders: () => said.splice(0), closer: () => closer, pauses: () => pauses, wait: (/** @type {number} */ ms) => { now += ms; },
    at: (/** @type {Vec2} */ p) => view.project(p.x, 0, p.z),
    tap(/** @type {number} */ x, /** @type {number} */ y) { now += 1000; touch.down(e(x, y)); now += 60; touch.up(e(x, y)); },
    drag(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ X, /** @type {number} */ Y) { now += 1000; touch.down(e(x, y)); for (let i = 1; i <= 8; i++) { now += 16; touch.move(e(x + ((X - x) * i) / 8, y + ((Y - y) * i) / 8)); } touch.up(e(X, Y)); },
    /** Puts an enemy next to the first vessel that the client knows exactly. @param {string} id @param {number} x @param {number} z @param {object} [o] */
    foe(id, x, z, o = {}) { session.contacts.push(/** @type {any} */ ({ id, x: u.x + x, z: u.z + z, h: 0, v: 0, err: 10, ratio: 1, axis: 0, cls: 'corvette', domain: 'surface', depth: 0, live: true, age: 0, hp: 1, ...o })); return { x: u.x + x, z: u.z + z }; },
  };
}

test('a tap on the sea sails there right away', () => {
  const b = bridge(), p = b.view.ground(700, 200); b.tap(700, 200);
  const [o, ...more] = b.orders(); assert.equal(more.length, 0); assert.ok(o.type === 'move' && Math.hypot(o.x - p.x, o.z - p.z) < 1 && o.h === null && !o.queue);
  b.run(20); assert.ok(b.game.units[0].v > 1, 'the ship does not move');
});

test('dragging moves the view and pinching keeps the sea under the fingers, neither gives an order', () => {
  const b = bridge(), x = b.view.cam.x; b.drag(500, 100, 300, 100); assert.ok(b.view.cam.x > x + 500);
  const { touch, e } = b, mid = b.view.ground(450, 150); b.wait(1000); touch.down(e(400, 150)); touch.down(e(500, 150, 2)); touch.move(e(350, 150)); touch.move(e(550, 150, 2)); assert.ok(Math.abs(b.view.cam.H - 600) < 1); assert.ok(dist(mid, b.view.ground(450, 150)) < 1e-6);
  touch.up(e(350, 150)); touch.up(e(550, 150, 2)); assert.deepEqual(b.orders(), []);
  b.wait(1000); touch.down(e(400, 150)); touch.down(e(500, 150, 2)); b.wait(80); touch.up(e(400, 150)); touch.up(e(500, 150, 2)); assert.equal(b.pauses(), 1); assert.deepEqual(b.orders(), []);
});

test('pulling a submarine down dives', () => {
  const b = bridge(), sub = b.game.units[2]; b.view.cam.x = sub.x; b.view.cam.z = sub.z; const p = b.view.project(sub.x, -sub.depth, sub.z); b.drag(p.x, p.y, p.x + 4, p.y + 90);
  const [o] = b.orders(); assert.ok(o.type === 'depth' && o.unit === sub.id && o.depth > sub.depth + 20, JSON.stringify(o)); assert.deepEqual(b.game.selected, [sub.id]);
});

test('tapping an enemy offers what reaches it, and gives no order', () => {
  const b = bridge(), p = b.at(b.foe('X', 700, 0)); b.tap(p.x, p.y); const c = b.game.foe; assert.ok(c); assert.deepEqual(b.orders(), []);
  assert.deepEqual(b.game.answers(c).map((a) => a.id), ['missile', 'torpedo', 'gun', 'crew']); assert.ok(b.game.answers(c).every((a) => !a.why));
  b.tap(300, 60); assert.equal(b.game.foe, undefined); assert.deepEqual(b.orders(), [], 'a tap beside the wheel only closes it');
  b.foe('F', 6500, 0); const far = b.session.contacts.find((o) => o.id === 'F'); assert.ok(far); const gun = b.game.answers(far).find((a) => a.id === 'gun'); assert.match(gun?.why ?? '', /^\d+ km short$/); if (gun) b.game.reply(gun, far); assert.deepEqual(b.orders(), [], 'what does not reach does nothing');
  b.foe('S', 800, 300, { cls: null, domain: 'sub', err: 200 }); const sub = b.session.contacts.find((o) => o.id === 'S'); assert.ok(sub); b.game.select([1, 2]); assert.deepEqual(b.game.answers(sub).map((a) => a.id), ['torpedo', 'helo', 'buoy', 'crew']);
});

test('the wheel stays on the screen for an enemy at the edge', () => {
  const b = bridge(); b.game.room = { l: 222, t: 44, r: 12, b: 10 };
  for (const [x, y] of [[230, 380], [840, 10], [-300, 200], [500, 200]]) { const g = b.view.ground(x, y), u = b.game.units[0]; b.session.contacts.length = 0; b.foe('X', g.x - u.x, g.z - u.z); b.game.target = 'X'; const h = b.game.hub(); assert.ok(h && h.x - h.r - 40 >= 222 && h.x + h.r + 40 <= 832 && h.y - h.r - 28 >= 44 && h.y + h.r + 28 <= 380, JSON.stringify(h)); }
});

test('of two things close together a finger picks the nearer one', () => {
  const b = bridge(), u = b.game.units[0], fish = /** @type {WeaponView} */ ({ id: 77, kind: 'torpedo', own: true, x: u.x + 80, z: u.z, h: 0, y: -8, state: 'run' }); b.session.weapons.push(fish);
  const s = b.at(u), w = b.at(fish); assert.ok(w.x - s.x < 32, 'too far apart to prove anything'); b.tap(w.x + 6, w.y); assert.equal(b.game.fish, 77);
  b.tap(700, 80); const [o] = b.orders(); assert.ok(o.type === 'steer' && o.weapon === 77, 'the next tap on the sea steers it'); b.tap(s.x - 6, s.y); assert.equal(b.game.fish, null); assert.deepEqual(b.game.selected, [u.id]);
});

test('missiles go out as many as were asked for', () => {
  const b = bridge(); b.foe('X', 900, 0); const c = b.session.contacts.find((o) => o.id === 'X'); assert.ok(c); b.game.target = 'X'; b.game.changeSalvo(3); b.game.reply(b.game.answers(c)[0], c);
  const [o] = b.orders(); assert.ok(o.type === 'missile' && o.count === 4 && o.contact === 'X'); assert.equal(b.game.target, null);
});

test('a torpedo is aimed with two handles and leaves only when told to', () => {
  const b = bridge(), g = b.game; b.foe('X', 900, 0); const c = b.session.contacts.find((o) => o.id === 'X'), t = c && g.answers(c).find((a) => a.id === 'torpedo'); assert.ok(c && t); g.reply(t, c); b.run(0.2);
  assert.equal(b.match.scale, 0.25, 'time does not slow down'); let h = g.grips(); assert.ok(h);
  const from = b.at(h.bend); b.drag(from.x + 5, from.y - 4, from.x + 25, from.y + 66); h = g.grips(); assert.ok(h); const to = b.at(h.bend); assert.ok(Math.hypot(to.x - from.x - 20, to.y - from.y - 70) < 1, `the handle is not under the finger: ${to.x - from.x}, ${to.y - from.y}`);
  const plan = g.torpedoPlan(); assert.ok(plan && plan.path.some((p) => dist(p, h?.bend ?? p) < 60), 'the course does not run through its handle');
  b.tap(600, 100); const end = b.view.ground(600, 100); assert.ok(g.aimed && dist(g.aimed.end, end) < 1); assert.deepEqual(b.orders(), []);
  g.launch(); const [o, ...more] = b.orders(); assert.ok(o.type === 'torpedo' && dist(o.path[o.path.length - 1], end) < 1 && !more.length); assert.equal(g.arm, null); assert.equal(b.match.scale, 1); b.run(1); assert.ok(b.match.world.weapons.some((w) => w.kind === 'torpedo' && w.side === 'blue'));
});

test('giving up on a torpedo brings the old speed back, and online the clock is never touched', () => {
  const b = bridge(); b.session.speed(4); b.run(0.5); b.game.toggleArm('torpedo'); b.run(0.5); assert.equal(b.match.scale, 0.25); b.game.disarm(); assert.equal(b.match.scale, 4); assert.deepEqual(b.orders(), []);
  const o = bridge({ solo: false, id: 'skirmish' }); o.game.toggleArm('torpedo'); assert.ok(o.game.aimed); assert.equal(o.match.scale, 1); o.session.speed(0.25); assert.equal(o.match.scale, 1);
});

test('only a finger lays a torpedo out, the mouse aims as it always did', () => {
  const b = bridge(); b.game.touch = false; b.game.toggleArm('torpedo'); assert.equal(b.game.aimed, null); assert.equal(b.match.scale, 1);
  b.game.toggleArm('torpedo'); b.game.toggleArm('missile'); b.game.fire(700, 200, false); assert.equal(b.game.arm, 'missile', 'missiles stay armed for the mouse');
  b.game.touch = true; b.game.fire(700, 200, false); assert.equal(b.game.arm, null, 'the next tap on the sea would fire another one');
});

test('on a phone the crews start by dodging and keeping together', () => {
  const b = bridge(); b.game.muster(b.game.units); b.run(1); const [a, ...rest] = b.game.units;
  assert.ok(b.game.units.every((u) => u.crew.dodge.on)); assert.ok(rest.every((u) => u.leader === a.id)); assert.equal(a.leader, null);
});
