import { UNITS } from '../shared/config.js';
import { dist, headingTo } from '../shared/math.js';
import { Fingers } from './fingers.js';
import { covered } from './hud/thumbs.js';
/** @import { Game } from './game.js' */
/** @import { Vec2 } from '../shared/types.js' */

/** How much further than the mouse a finger reaches for things on the chart, in pixels. */
const BLUNT = 12;

/**
 * Fingers on the chart. A tap acts, a drag moves the view, a press is the exact version of a tap: it shows
 * what will happen while the finger stays down. A second finger takes any of it back.
 * @param {HTMLElement} el @param {Game} game @param {{ pause: () => void, shut: () => boolean }} ui
 */
export function bindTouch(el, game, ui) {
  const view = game.view;
  /** What the finger that is down is doing. @type {'pan' | 'dive' | 'grip' | 'move' | 'aim' | null} */
  let job = null;
  /** @type {Vec2} */
  let ground = { x: 0, z: 0 };
  let sub = 0, zoom = { H: 0, gap: 1 }, off = { x: 0, y: 0 };

  /** What lies under a finger. Ships, enemies and torpedoes can be close together, so only the nearest one counts. @param {number} x @param {number} y */
  const under = (x, y) => {
    const all = { unit: game.unitAt(x, y, BLUNT), foe: game.contactAt(x, y, BLUNT), helo: game.heloAt(x, y, BLUNT), fish: game.fishAt(x, y, BLUNT) };
    /** @param {{ x: number, z: number, y?: number, depth?: number } | undefined} o */
    const far = (o) => { if (!o) return Infinity; const p = view.project(o.x, 0, o.z), q = view.project(o.x, o.y ?? -(o.depth ?? 0), o.z); return Math.min(Math.hypot(p.x - x, p.y - y), Math.hypot(q.x - x, q.y - y)); };
    const best = Math.min(...Object.values(all).map(far)), pick = (/** @type {any} */ o) => (o && far(o) === best ? o : undefined);
    return /** @type {typeof all} */ ({ unit: pick(all.unit), foe: pick(all.foe), helo: pick(all.helo), fish: pick(all.fish) });
  };
  const calm = () => { view.grab = null; game.diving = game.moving = null; game.plans = []; game.grip = null; game.mouse.over = false; job = null; };
  /** @param {Vec2} to */
  const sail = (to) => { game.moving = { to, h: null, queue: false }; game.plan(); game.commitMove(); };
  /** @param {Vec2} p */
  const steer = (p) => { if (game.fish !== null) game.session.order({ type: 'steer', weapon: game.fish, x: p.x, z: p.z }); };

  const fingers = new Fingers({
    tap(x, y, twice) {
      if (ui.shut()) return; const at = view.ground(x, y);
      if (game.target !== null) { const { foe } = under(x, y); if (!twice || foe?.id !== game.target) game.target = foe && foe.id !== game.target ? foe.id : null; return; }
      if (game.aimed) { const c = game.contactAt(x, y, BLUNT), u = game.shooter('torpedo'); game.grip = 'end'; game.dragGrip(c && u ? game.meet(u, c) : at); game.grip = null; return; }
      if (game.arm) { game.fire(x, y, false); return; }
      const { unit, foe, helo, fish } = under(x, y);
      if (unit) { if (twice) view.closeUp(unit); else game.select([unit.id]); }
      else if (game.fish !== null && !fish) steer(foe ?? at);
      else if (foe) game.target = foe.id;
      // Picking up the helicopter means sending it somewhere else.
      else if (helo?.ship !== undefined) { game.select([helo.ship]); if (game.arm !== 'helo') game.toggleArm('helo'); }
      else if (fish) { game.disarm(); game.selected = []; game.fish = fish.id; }
      else if (game.fortAt(x, y)) Object.assign(game.mouse, { x, y, over: true });
      else sail(at);
    },
    hold(x, y) {
      if (ui.shut()) return;
      navigator.vibrate?.(12); ground = view.ground(x, y); job = null;
      if (game.aimed) { job = 'grip'; off = { x: 0, y: 0 }; game.grip = 'end'; game.dragGrip(ground); return; }
      if (game.arm) { job = 'aim'; Object.assign(game.mouse, { x, y, over: true }); return; }
      const { unit, foe } = under(x, y);
      if (game.fish !== null) { steer(foe ?? ground); return; }
      if (foe) { game.target = foe.id; return; }
      if (unit) { if (!game.selected.includes(unit.id)) game.followTo(unit); return; }
      game.target = null; job = 'move'; game.moving = { to: ground, h: null, queue: false }; game.plan();
    },
    pull(x, y) {
      if (job === 'move' && game.moving) { const g = view.ground(x, y); game.moving.h = dist(g, game.moving.to) > (view.cam.H / view.height) * 24 ? headingTo(game.moving.to, g) : null; game.plan(); }
      else if (job === 'aim') Object.assign(game.mouse, { x, y });
      else if (job === 'grip') game.dragGrip(view.ground(x, y));
    },
    release(x, y) {
      if (job === 'move') game.commitMove(); else if (job === 'aim') game.fire(x, y, false);
      calm();
    },
    grab(x, y, dx, dy, left) {
      // What lies under a plate can't be seen, so a drag that came from there is never meant for it.
      const free = left || covered({ x, y }, game.plates);
      const grip = free ? null : game.gripAt(x, y); if (grip) { job = 'grip'; game.grip = grip.id; off = { x: grip.x - x, y: grip.y - y }; return; }
      // Pulling a submarine up or down means depth. Sideways it moves the view, as everywhere else.
      const u = free || game.arm || Math.abs(dy) < Math.abs(dx) ? undefined : game.unitAt(x, y, BLUNT);
      if (u && UNITS[u.cls].sub) { job = 'dive'; sub = u.id; if (!game.selected.includes(u.id)) game.select([u.id]); return; }
      job = 'pan'; ground = view.ground(x, y);
    },
    drag(x, y) {
      if (job === 'pan') view.dragTo(ground, x, y);
      else if (job === 'dive') { const u = game.units.find((o) => o.id === sub); if (u) game.diveTo(u, y); }
      else if (job === 'grip') game.dragGrip(view.ground(x + off.x, y + off.y));
    },
    drop() { if (job === 'dive') game.commitDive(); calm(); },
    cancel: calm,
    pinch(x, y, gap) { ground = view.ground(x, y); zoom = { H: view.cam.H, gap }; },
    spread(x, y, gap) { view.stretch(ground, (zoom.H * zoom.gap) / gap, x, y); },
    part() { view.grab = null; },
    both: ui.pause,
  });

  return {
    /** @param {PointerEvent} e */
    down(e) { e.preventDefault(); el.setPointerCapture(e.pointerId); game.mouse.over = false; fingers.press(e.pointerId, e.clientX, e.clientY, e.timeStamp); },
    /** @param {PointerEvent} e */
    move(e) { fingers.move(e.pointerId, e.clientX, e.clientY); },
    /** @param {PointerEvent} e */
    up(e) { fingers.lift(e.pointerId, e.timeStamp); },
    lose() { fingers.lose(); },
    tick() { fingers.tick(performance.now()); },
  };
}
