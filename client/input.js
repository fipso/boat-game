import { SPEED_LEVELS, UNITS } from '../shared/config.js';
import { clamp, dist, headingTo } from '../shared/math.js';
import { bindTouch } from './touch.js';
/** @import { Game } from './game.js' */
/** @import { UnitView, Vec2 } from '../shared/types.js' */

/**
 * Mouse first. Left selects, pans and dives; right sails and attacks; the wheel zooms to the cursor.
 * Fingers and pens go to `touch.js`.
 * @param {HTMLElement} el @param {Game} game @param {{ help: () => void, pause: () => void, shut: () => boolean }} ui
 */
export function bindInput(el, game, ui) {
  const view = game.view;
  /** @type {{ kind: 'pan' | 'unit' | 'dive' | 'box' | 'aim' | 'move', x: number, y: number, ground: Vec2, unit?: UnitView, moved: boolean } | null} */
  let drag = null;
  const keys = new Set(), touch = bindTouch(el, game, ui), finger = (/** @type {PointerEvent} */ e) => e.pointerType === 'touch' || e.pointerType === 'pen';
  addEventListener('pointerdown', (e) => { game.touch = finger(e); }, true);

  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('pointerleave', () => { game.mouse.over = false; });
  el.addEventListener('pointerdown', (e) => {
    if (game.menu) return;
    if (finger(e)) { touch.down(e); return; }
    game.target = null; if (game.aimed) { game.disarm(); return; }
    el.setPointerCapture(e.pointerId);
    const x = e.clientX, y = e.clientY, ground = view.ground(x, y); Object.assign(game.mouse, { x, y, over: true }); view.grab = ground;
    if (e.button === 1) { e.preventDefault(); drag = { kind: 'pan', x, y, ground, moved: true }; return; }
    if (e.button === 2) {
      if (game.arm) { game.disarm(); return; }
      const c = game.contactAt(x, y);
      if (game.fish !== null) { game.session.order({ type: 'steer', weapon: game.fish, x: c?.x ?? ground.x, z: c?.z ?? ground.z }); return; }
      if (c) { game.attack(c); return; }
      if (!game.selected.length) return;
      const mate = game.unitAt(x, y); if (mate && !game.selected.includes(mate.id)) { game.followTo(mate); return; }
      drag = { kind: 'move', x, y, ground, moved: false }; game.moving = { to: ground, h: null, queue: e.shiftKey }; game.plan(); return;
    }
    if (e.button !== 0) return;
    if (game.arm) {
      if (game.arm === 'torpedo') { game.pinned = ground; drag = { kind: 'aim', x, y, ground, moved: false }; }
      else game.fire(x, y, e.shiftKey);
      return;
    }
    const fish = game.fishAt(x, y), unit = game.unitAt(x, y), helo = game.heloAt(x, y);
    // Picking up the helicopter means sending it somewhere else.
    if (helo?.ship !== undefined) { game.select([helo.ship]); if (game.arm !== 'helo') game.toggleArm('helo'); }
    else if (unit) { drag = { kind: 'unit', x, y, ground, unit, moved: false }; if (!e.shiftKey && !game.selected.includes(unit.id)) game.select([unit.id]); }
    else if (fish) { game.disarm(); game.selected = []; game.fish = fish.id; }
    else drag = { kind: e.shiftKey ? 'box' : 'pan', x, y, ground, moved: false };
  });

  el.addEventListener('pointermove', (e) => {
    if (finger(e)) { touch.move(e); return; }
    const x = e.clientX, y = e.clientY; Object.assign(game.mouse, { x, y, over: true });
    if (!drag) { const u = game.menu ? undefined : game.unitAt(x, y); el.style.cursor = game.arm ? 'crosshair' : !game.menu && game.heloAt(x, y) ? 'pointer' : u && UNITS[u.cls].sub ? 'ns-resize' : u || game.contactAt(x, y) ? 'pointer' : 'default'; return; }
    if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) > 5) {
      drag.moved = true;
      // Pulling a submarine means depth. Pulling a ship just moves the view.
      if (drag.kind === 'unit') drag.kind = drag.unit && UNITS[drag.unit.cls].sub ? 'dive' : 'pan';
    }
    if (!drag.moved) return;
    if (drag.kind === 'pan') { view.dragTo(drag.ground, x, y); el.style.cursor = 'grabbing'; }
    else if (drag.kind === 'dive' && drag.unit) { const u = game.units.find((o) => o.id === drag?.unit?.id); if (u) game.diveTo(u, y); el.style.cursor = 'ns-resize'; }
    else if (drag.kind === 'box') game.box = { x0: drag.x, y0: drag.y, x1: x, y1: y };
    else if (drag.kind === 'move' && game.moving) { const g = view.ground(x, y); game.moving.h = dist(g, game.moving.to) > view.cam.H * 0.02 ? headingTo(game.moving.to, g) : null; game.moving.queue = e.shiftKey; game.plan(); }
  });

  const finish = (/** @type {PointerEvent} */ e) => {
    if (finger(e)) { touch.up(e); return; }
    const d = drag; drag = null; view.grab = null; if (!d) return;
    if (d.kind === 'unit' && d.unit && !d.moved) game.select([d.unit.id], e.shiftKey);
    else if (d.kind === 'dive') game.commitDive();
    else if (d.kind === 'box' && game.box) {
      const b = game.box, inside = game.units.filter((u) => { const p = view.project(u.x, 0, u.z); return p.x > Math.min(b.x0, b.x1) && p.x < Math.max(b.x0, b.x1) && p.y > Math.min(b.y0, b.y1) && p.y < Math.max(b.y0, b.y1); });
      if (inside.length) game.select(inside.map((u) => u.id)); game.box = null;
    } else if (d.kind === 'aim') game.fire(e.clientX, e.clientY, e.shiftKey);
    else if (d.kind === 'move') game.commitMove();
  };
  el.addEventListener('pointerup', finish);
  el.addEventListener('pointercancel', (e) => { if (finger(e)) { touch.lose(); return; } drag = view.grab = null; game.diving = game.box = game.moving = game.pinned = null; });
  el.addEventListener('dblclick', (e) => { const u = game.unitAt(e.clientX, e.clientY); if (u && !game.arm && !game.touch) view.closeUp(u); });
  el.addEventListener('wheel', (e) => { e.preventDefault(); if (!game.menu) view.zoomAt(Math.exp(clamp(e.deltaY * (e.deltaMode === 1 ? 24 : 1), -240, 240) * 0.0016), e.clientX, e.clientY); }, { passive: false });

  addEventListener('keydown', (e) => {
    if (game.menu || e.ctrlKey || e.metaKey || e.altKey) return;
    keys.add(e.code); if (e.repeat && 'asdg'.includes(e.key.toLowerCase())) return; const k = e.key.toLowerCase(), n = Number(k);
    if (n >= 1 && n <= 3) { const u = game.units[n - 1]; if (u) { if (game.selected.length === 1 && game.selected[0] === u.id && !e.shiftKey) view.visit(u, Math.min(view.goal.H, 1200)); game.select([u.id], e.shiftKey); } }
    else if (k === '4') game.select(game.units.map((u) => u.id));
    else if (k === 'q') { if (game.arm === 'torpedo') game.cycleMode(); else game.toggleArm('torpedo'); }
    else if (k === 'w') game.toggleArm('missile'); else if (k === 'e') game.toggleArm('gun'); else if (k === 'r') game.toggleArm('buoy');
    else if (k === 'v') { if (e.shiftKey) game.recall(); else game.toggleArm('helo'); } else if (k === 'b') game.toggleTow();
    else if (k === 'f') { const u = game.lead; if (u) game.session.order({ type: 'ping', unit: u.id }); }
    else if (k === 't') game.cyclePattern();
    else if (k === 'a') game.delegate('attack'); else if (k === 's') game.delegate('sonar'); else if (k === 'd') game.delegate('dodge'); else if (k === 'g') game.delegate('follow');
    else if (k === 'x') for (const u of game.helms) game.session.order({ type: 'stop', unit: u.id });
    else if (k === '+' || k === '=' || k === '-') for (const u of game.helms) game.session.order({ type: 'speed', unit: u.id, level: clamp(u.level + (k === '-' ? -1 : 1), 0, SPEED_LEVELS.length - 1) });
    else if (k === 'c') { const u = game.lead; if (u) view.visit(u); }
    else if (k === ' ') { e.preventDefault(); ui.pause(); } else if (k === 'h') ui.help();
    else if (k === 'escape') { if (game.target !== null) game.target = null; else if (game.arm) game.disarm(); else { game.moving = null; drag = null; game.plans = []; } }
  });
  addEventListener('keyup', (e) => keys.delete(e.code)); addEventListener('blur', () => keys.clear());

  /** Arrow keys glide over the chart. @param {number} dt */
  return (dt) => {
    touch.tick();
    const v = view.goal.H * 0.9 * dt, dx = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0), dz = (keys.has('ArrowDown') ? 1 : 0) - (keys.has('ArrowUp') ? 1 : 0);
    if (dx || dz) view.lookAt(view.goal.x + dx * v, view.goal.z + dz * v);
  };
}
