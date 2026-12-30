import { CREW, KNOT, km, PING, SPEED_LEVELS, TORPEDO, UNITS } from '../../shared/config.js';
import { bearing, clamp, dist, headingTo } from '../../shared/math.js';
import { Drum } from './drum.js';
import { $, el, flag, ICON, MODE, PATTERN, rack, STATIONS, text } from './kit.js';
import { helicopter, profile } from './profiles.js';
import { around, boxed, frame, has, places, threat } from './thumbs.js';
import './pad.css';
/** @import { ContactView, ShipClass, Station, TorpedoMode, UnitView } from '../../shared/types.js' */
/** @import { Answer } from '../game.js' */
/** @import { Hud } from './hud.js' */
/** @import { Key } from './thumbs.js' */

/** What is written on the buttons. @type {Record<Key, string>} */
const NAME = { torpedo: 'Torpedo', missile: 'Missile', gun: 'Gun', buoy: 'Buoy', helo: 'Helicopter', tow: 'Towed', ping: 'Ping', crew: 'Crew' };
const DRAW = {
  gun: '<svg class="art" width="50" height="24" viewBox="0 0 84 40"><path fill="currentColor" d="M6 10L20 6H33L42 13V17H80V21.500H42V26L33 33H20L6 29Z"/><path d="M80 12v14" stroke="currentColor" stroke-width="2"/></svg>',
  tow: '<svg class="art line" width="50" height="24" viewBox="0 0 50 24"><path d="M2 5h9l4 4H5z" fill="currentColor"/><path d="M14 7c10 1 8 11 19 11h3"/><path d="M36 18h11" stroke-width="5" stroke-linecap="round"/></svg>',
  ping: '<svg class="art" width="28" height="28" viewBox="0 0 28 28"><circle class="orbit" cx="14" cy="14" r="8"/><circle class="orbit" cx="14" cy="14" r="12"/><circle class="cool" cx="14" cy="14" r="12" pathLength="100" stroke-dasharray="0 100"/><circle cx="14" cy="14" r="4" fill="currentColor"/></svg>',
};
const station = (/** @type {number} */ i, size = 20) => `<svg class="art line" width="${size}" height="${size}" viewBox="0 0 16 16">${STATIONS[i].icon}</svg>`;
/** What to do next while something is armed. */
const HINT = { torpedo: '', missile: 'Tap a target. Pull the missile button up to send several.', gun: 'Tap a target.', buoy: 'Tap where to drop it.', helo: 'Tap where it should search.' };
/** Pixels to pull for one more missile. */
const NOTCH = 17;
/** Pixels a finger may slip on a button and still press it. Further than that it drags the view, and sooner while another finger is down, which makes it a pinch. */
const REACH = 24, PINCH = 12;
/** How far down the page rests on an iPhone, so there is something to scroll both ways. */
const REST = 500;
/** iPads and Android give a page the whole screen when it asks. iPhones only do that for videos. */
const doc = /** @type {Document & { webkitFullscreenEnabled?: boolean }} */ (document), WHOLE = !!(doc.fullscreenEnabled || doc.webkitFullscreenEnabled), IPHONE = !WHOLE && 'standalone' in navigator;
/** Opened from the home screen, without a browser around it. */
const alone = () => matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || /** @type {{ standalone?: boolean }} */ (navigator).standalone === true;

/**
 * The game under two thumbs. Ships and engine are on the left, weapons on the right, and the sea stays free in
 * between. The wheel around an enemy and the torpedo's launch plate also work next to the desktop console, for
 * laptops with a touch screen.
 */
export class Pad {
  /** @param {Hud} hud */
  constructor(hud) {
    this.hud = hud; this.game = hud.game; this.on = false; this.upright = false; this.mode = ''; this.cls = ''; this.dealt = ''; this.shape = ''; this.forced = new URLSearchParams(location.search).has('touch');
    /** The campaign was stopped because the phone is upright. */
    this.waiting = false;
    /** When a button was last pulled or held, so the click that follows does not count as a tap. */
    this.pulled = -1e9;
    /** Every finger on the glass, wherever it is. @type {Set<number>} */
    this.touches = new Set();
    /** Fingers that came down on a plate, the button they would press, and whether a drag goes through to the view. @type {Map<number, { b: HTMLElement | null, x: number, y: number, through: boolean }>} */
    this.down = new Map();
    /** The missile button being pulled. @type {{ id: number, x: number, y: number, n: number, moved: boolean, pulled: boolean } | null} */
    this.pull = null;
    /** On an iPhone: where the page is scrolled to, where it was before the finger, and how often scrolling did not put the address bar away. */
    this.scrolled = 0; this.start = 0; this.vain = 0;
    /** Runs while a card or the speed is being held. */
    this.timer = 0;
    /** When the open drum closes again. */
    this.until = 0;
    /** The game speed that was asked for, until the server confirms it. @type {{ n: number, until: number } | null} */
    this.geared = null;
    /** @type {{ id: number, el: HTMLElement }[]} */
    this.cards = [];
    /** @type {{ key: Key, el: HTMLButtonElement }[]} */
    this.keys = [];
    /** What the wheel offers right now. @type {Answer[]} */
    this.answers = [];
    this.drum = new Drum(SPEED_LEVELS.map((l) => l.name), (level) => { this.until = performance.now() + 800; for (const u of this.game.helms) this.game.session.order({ type: 'speed', unit: u.id, level }); });
    /** Vessel the drum reads. @type {number | null} */
    this.helm = null;
    /** What the last touch landed on, for `?perf`. */
    this.hit = '';

    this.el = el(`<div class="thumbs"><div class="ships"></div>
      <button class="knots" data-helm aria-label="Engine order"><span class="pace"><b data-kn>0</b> kn</span><span class="slot"></span><span class="din"><i></i></span></button>
      <div class="engine"><div class="pace"><b data-kn>0</b> kn</div><div class="din"><i></i></div></div>
      <div class="grid"></div><div class="crewbox"></div>
      <div class="side"><button class="alarm" data-alarm><span></span><svg viewBox="0 0 8 14"><path d="M1 1l6 6-6 6"/></svg></button><div class="file"><b></b><span></span></div></div></div>`);
    this.hand = el(`<div class="thumbs hand"><div class="wheel" role="group" aria-label="Weapons"></div>
      <div class="launch"><div class="aims">${/** @type {TorpedoMode[]} */ (['direct', 'search', 'wait']).map((m) => `<button data-mode="${m}">${ICON[m]}<span>${MODE[m]}</span></button>`).join('')}</div><button class="fire" data-fire><b>Launch</b><span></span></button></div>
      <button class="cancel" data-cancel>Cancel</button><p class="hint glass"></p></div>`);
    this.turn = el(`<div class="turn glass"><div><svg viewBox="0 0 90 70"><rect class="was" x="8" y="4" width="32" height="58" rx="5"/><rect x="24" y="30" width="58" height="32" rx="5"/><path d="M52 8c14 0 20 6 20 16M66 18l6 7 6-7"/></svg><h2>Turn your phone sideways</h2><p>The sea needs the room. ${WHOLE ? 'If the picture does not turn, tap here.' : 'If the picture does not turn, switch off the rotation lock.'}</p></div></div>`);
    $(this.el, '.engine .din').before(this.drum.el);
    /** Measures what the browser reports about the edges. Not on the plates, which are hidden before a mission starts. */
    this.probe = el('<i class="probe"></i>'); hud.root.append(this.el, this.hand, this.turn, this.probe);

    for (const box of [this.el, this.hand]) box.addEventListener('click', (e) => this.press(e));
    hud.orders.addEventListener('click', (e) => { if (this.on && !(/** @type {Element} */ (e.target).closest('button'))) hud.orders.classList.toggle('open'); });
    this.drum.bind($(this.el, '.engine')); this.bindTaps(); this.bindCards(); this.bindHelm();
    this.bindPull(this.el.querySelector('.grid') ?? this.el, '[data-arm=missile]', (from, x, y) => from.y - y, () => {});
    this.bindPull($(this.hand, '.wheel'), '[data-answer=missile]', (_, x, y) => { const h = this.game.hub(); return h ? Math.hypot(x - h.x, y - h.y) - h.r - 14 : 0; }, (x, y) => { const h = this.game.hub(), a = this.answers.find((o) => o.id === 'missile'); if (h && a && Math.hypot(x - h.x, y - h.y) > h.r * 0.5) this.answer(a); });
    hud.root.addEventListener('contextmenu', (e) => { if (this.game.touch) e.preventDefault(); });

    this.media = matchMedia('(pointer: coarse)'); this.media.addEventListener('change', () => hud.resize());
    // Phones only give the whole screen to a page that was just touched.
    this.tries = 0; addEventListener('click', (e) => { if (/** @type {Element} */ (e.target).closest('[data-start]')) this.fill(); }); addEventListener('pointerup', () => { if (!this.game.menu && this.tries < 3) this.fill(); });
    this.turn.addEventListener('click', () => this.fill()); document.addEventListener('fullscreenchange', () => this.fit());
    const full = el(`<button class="full" data-full aria-label="Full screen"><svg viewBox="0 0 16 16"><path d="M1.500 5.500v-4h4M10.500 1.500h4v4M14.500 10.500v4h-4M5.500 14.500h-4v-4"/></svg></button>`); full.addEventListener('click', (e) => { e.stopPropagation(); this.fill(); }); hud.clock.append(full);
    // One button for the speed of the game instead of three, and the sound moves to where the game is paused.
    this.gear = el('<button class="gear touch" data-gear aria-label="Game speed">1×</button>'); $(hud.clock, '.rate').append(this.gear);
    const noise = el('<button class="touch" data-noise>Sound</button>'); $(hud.pausedNote, 'div').append(noise); noise.addEventListener('click', () => hud.openMixer(!hud.mixer.classList.contains('open')));
    // On an iPhone the page can't do it. Swiping it up puts the bar away, so there has to be something to swipe.
    this.tall = IPHONE && !alone(); this.barred = false; this.nudges = 0; this.nudging = false; if (this.tall) { document.documentElement.classList.add('tall'); $(hud.title, '.row').after(el('<p class="bar touch">The address bar goes away when you drag the map. For the whole screen, tap Share, then Add to Home Screen.</p>')); this.bindScroll(); }
  }

  // ---- iPhones: the address bar and the notch

  /**
   * An iPhone puts its address bar away when a finger scrolls the page, and nothing else does it. So as long as the bar
   * is there, dragging the sea up or down scrolls the page and the view follows it. Once the bar is gone, drags belong
   * to the game alone.
   */
  bindScroll() {
    let rest = 0; history.scrollRestoration = 'manual';
    addEventListener('scroll', () => {
      const dy = scrollY - this.scrolled, v = this.game.view; this.scrolled = scrollY; clearTimeout(rest); rest = window.setTimeout(() => { if (this.barred && scrollY - this.start > 60 && !this.game.menu) this.vain++; this.settle(); }, 500);
      if (dy && !this.game.menu) { const x = v.width / 2, y = v.height / 2; v.dragTo(v.ground(x, y), x, y - dy); v.grab = null; }
    }, { passive: true });
  }
  /** Puts the page back to where it can be scrolled both ways. */
  settle() { if (!this.tall || !this.barred || this.touches.size) return; scrollTo(0, REST); this.scrolled = this.start = scrollY; }
  /** Lets a finger on the sea scroll the page, but only for a drag that would move the view. */
  slack() { const g = this.game; flag(document.documentElement, 'swipe', !!this.tall && (g.menu || this.upright || (this.barred && this.vain < 3 && !g.arm && !g.aimed && g.target === null && g.fish === null))); }
  /** What the browser says the notch takes on the left and on the right, in pixels. */
  notch() { const n = this.probe; return Math.max(...['left', 'right'].map((s) => { n.style.width = `env(safe-area-inset-${s})`; return n.offsetWidth; })); }
  /**
   * Chrome only lets a page under the notch when its viewport tag asks for it. It looks once the page has loaded and
   * whenever the tag changes, and sometimes misses the first time.
   */
  nudge() {
    const m = /** @type {HTMLMetaElement | null} */ (document.querySelector('meta[name=viewport]')); if (!m || this.nudging || this.nudges > 1) return; this.nudging = true; this.nudges++;
    const all = m.content, ask = () => window.setTimeout(() => { m.content = all.replace(',viewport-fit=cover', ''); window.setTimeout(() => { m.content = all; }, 150); window.setTimeout(() => { this.nudging = false; this.fit(); }, 1200); }, 400);
    if (document.readyState === 'complete') ask(); else addEventListener('load', ask);
  }

  /** Takes the whole screen, sideways, where the browser allows it. */
  fill() {
    if (!this.on || this.forced || !WHOLE || document.fullscreenElement || alone()) return; this.tries++;
    const root = /** @type {HTMLElement & { webkitRequestFullscreen?: () => void }} */ (document.documentElement); if (!root.requestFullscreen) { root.webkitRequestFullscreen?.(); return; }
    root.requestFullscreen({ navigationUI: 'hide' }).then(() => { this.tries = 3; return /** @type {{ lock?: (o: string) => Promise<void> }} */ (/** @type {unknown} */ (screen.orientation)).lock?.('landscape'); }).catch(() => {});
  }

  // ---- size and shape

  /** Chooses between the two layouts, for a screen that was turned or resized. */
  fit() {
    const g = this.game, root = this.hud.root, w = root.clientWidth, h = root.clientHeight, on = this.forced || this.media.matches, upright = on && w < 620 && h > w; this.on = on; g.fine = on ? 0.5 : 1; flag(root, 'pad', on); flag(root, 'upright', upright); flag(document.documentElement, 'phone', on); flag(root, 'windowed', on && WHOLE && !this.forced && !document.fullscreenElement && !alone()); this.barred = !!this.tall && Math.min(screen.width, screen.height) - h > 24; flag(root, 'barred', this.barred);
    if (this.tall) { const box = boxed(w, screen, this.notch()); flag(document.documentElement, 'boxed', box); if (box) this.nudge(); if (!this.barred) this.vain = 0; this.settle(); }
    if (upright !== this.upright) {
      // Nobody can see the fight behind the notice, so the campaign waits.
      const s = g.session; this.upright = upright;
      if (s.welcome?.canPause && !g.menu) { if (upright) { this.waiting = !s.latest?.paused; s.pause(true); } else if (this.waiting) { this.waiting = false; s.pause(false); } }
    }
    this.slack(); this.shape = ''; this.measure();
  }

  /** What a screenshot of `?perf` from a phone should tell. */
  report() {
    if (!this.on) return ''; const r = this.hud.root, c = getComputedStyle(r), v = window.visualViewport;
    return `\npage ${r.clientWidth} x ${r.clientHeight}   window ${innerWidth} x ${innerHeight}   screen ${screen.width} x ${screen.height} @${devicePixelRatio}${v && v.scale !== 1 ? `   zoomed ${v.scale.toFixed(2)}` : ''}\nedges ${c.getPropertyValue('--l') && [...'lrtb'].map((k) => { this.probe.style.width = `var(--${k})`; return Math.round(this.probe.offsetWidth); }).join(' ')}   notch ${this.notch()}${document.documentElement.classList.contains('boxed') ? ', boxed' : ''}   scrolled ${Math.round(scrollY)}${this.barred ? `, bar still there after ${this.vain}` : ''}\ntouched ${this.hit || 'nothing yet'}`;
  }

  /** Tells the chart what the plates cover, so names and markers stay clear of them. */
  measure() {
    const g = this.game, W = this.hud.root.clientWidth, H = this.hud.root.clientHeight, shape = [this.on, g.menu, g.arm, !!g.aimed, g.target !== null, this.el.className, this.hud.orders.className, $(this.el, '.alarm').className, this.cls, W, H].join(); if (shape === this.shape) return; this.shape = shape;
    const box = (/** @type {Element} */ n) => { const r = n.getBoundingClientRect(); return { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom }; }, big = (/** @type {{ x0: number, x1: number }} */ r) => r.x1 > r.x0;
    this.hud.root.style.setProperty('--tick', `${this.hud.clock.offsetWidth}px`);
    const low = [$(this.el, '.ships'), $(this.el, '.knots'), $(this.el, '.engine')].map(box).filter(big), last = this.cards[this.cards.length - 1]?.el.getBoundingClientRect().bottom || H;
    g.plates = this.on && !g.menu ? [...low, ...[$(this.el, '.grid'), $(this.el, '.crewbox'), $(this.hand, '.launch'), this.hud.orders, this.hud.clock, $(this.el, '.alarm')].map(box).filter(big)] : [];
    g.room = this.on ? { l: Math.max(0, ...low.map((r) => r.x1)), t: this.hud.clock.getBoundingClientRect().bottom + 2, r: W - $(this.el, '.side').getBoundingClientRect().right, b: H - last } : { l: 0, t: 52, r: 0, b: g.panel };
  }

  // ---- what is on the plates

  /** One card per vessel. Ten times a second the rest is kept up to date. @param {UnitView[]} units */
  deal(units) {
    this.dealt = units.map((u) => u.id).join(); 
    this.cards = units.map((u) => ({ id: u.id, el: el(`<button class="ship" data-unit="${u.id}"><span class="cap"><span>${u.name}</span><span class="note num"></span></span>${profile(u.cls, `pad${u.id}`)}<span class="duty">${STATIONS.map((s) => `<i data-duty="${s.id}"></i>`).join('')}</span></button>`) }));
    $(this.el, '.ships').replaceChildren(...this.cards.map((c) => c.el));
  }
  /** Buttons for what a vessel has. @param {ShipClass} cls */
  dress(cls) {
    this.cls = cls; const s = UNITS[cls];
    this.keys = places(cls).map(({ key, col, row, wide }) => ({ key, el: /** @type {HTMLButtonElement} */ (el(`<button class="k" style="grid-area:${row + 1}/${wide ? '1/auto/-1' : col + 1}" ${key === 'tow' ? 'data-tow' : key === 'ping' ? 'data-ping' : key === 'crew' ? 'data-more' : `data-arm="${key}"`}><span class="pic"></span><span class="lbl">${NAME[key]}</span></button>`)) }));
    $(this.el, '.grid').replaceChildren(...this.keys.map((k) => k.el));
    for (const { key, el: b } of this.keys) {
      $(b, '.pic').innerHTML = key === 'torpedo' ? tubes(s.tubes) : key === 'missile' ? `${missiles(s.missiles)}<b class="drum num"></b>` : key === 'buoy' ? rack(s.buoys, s.buoys > 4 ? 5 : 4, 7).replaceAll('<rect', '<rect rx="3.500"') : key === 'helo' ? helicopter('padfuel') : key === 'crew' ? station(0) : DRAW[key];
    }
    $(this.el, '.crewbox').innerHTML = `<div class="cap"><span></span><span class="key"></span></div><div class="jobs">${STATIONS.map((o, i) => `<button data-job="${o.id}">${station(i, 22)}<span>${o.name}</span><em>${CREW[o.id].length > 1 ? '<i></i>'.repeat(3) : ''}</em></button>`).join('')}</div>
      ${s.radar || s.sams ? `<div class="plant">${s.radar ? '<button class="switch" data-radar>Radar<i class="rocker"></i></button>' : ''}${s.sams ? '<div class="pair" role="group" aria-label="Air defence"><button data-posture="hold">Hold fire</button><button data-posture="defend">Air defence</button></div>' : ''}</div>` : ''}
      ${s.pad ? '<div class="plant"><button class="switch" data-fly="attack">Helicopter attacks<i class="rocker"></i></button><button class="plain" data-fly="recall">Recall</button></div>' : ''}`;
  }

  refresh() {
    const g = this.game, units = g.session.latest?.units ?? [], u = g.lead; if (!this.dealt && units.length) this.deal(units);
    const mode = g.aimed ? 'aiming' : g.foe ? 'choosing' : ''; if (mode !== this.mode) { this.mode = mode; for (const m of ['aiming', 'choosing']) for (const n of [this.el, this.hand]) flag(n, m, m === mode); if (mode) { flag(this.el, 'more', false); this.dial(false); } }
    if (this.on) {
      if (u && u.cls !== this.cls) this.dress(/** @type {ShipClass} */ (u.cls));
      for (const c of this.cards) this.card(c, g.units.find((o) => o.id === c.id)); if (u) { this.engine(u); this.weapons(u); this.crew(u); } this.alarm(); this.slack();
      const n = this.pace(); text(this.gear, n < 1 ? '¼×' : `${n}×`); flag(this.gear, 'on', n > 1);
    }
    if (g.foe) this.offer(g.foe); if (g.aimed) this.ready();
    const hint = !g.touch ? '' : g.aimed ? 'Drag the handles or tap the sea.' : g.arm ? HINT[g.arm] : g.fish !== null ? 'Tap where the torpedo should go.' : ''; text($(this.hand, '.hint'), hint);
    this.measure();
  }

  /** @param {{ id: number, el: HTMLElement }} c @param {UnitView | undefined} u */
  card(c, u) {
    flag(c.el, 'on', this.game.selected.includes(c.id)); flag(c.el, 'lost', !u); flag(c.el, 'hurt', !!u && u.hp < 0.995); /** @type {HTMLButtonElement} */ (c.el).disabled = !u;
    text($(c.el, '.note'), this.hud.state(u) || `${Math.round((u?.v ?? 0) / KNOT)} kn`); $(c.el, '[data-hp]').setAttribute('width', String(Math.round((u?.hp ?? 0) * 160)));
    for (const i of /** @type {NodeListOf<HTMLElement>} */ (c.el.querySelectorAll('[data-duty]'))) flag(i, 'on', !!u?.crew[/** @type {Station} */ (i.dataset.duty)].on);
  }
  /** @param {UnitView} u */
  engine(u) {
    if (u.id !== this.helm) { this.helm = u.id; this.drum.swap(u.level); } else this.drum.show(u.level, performance.now()); text($(this.el, '.slot'), this.drum.names[this.drum.to]);
    for (const n of this.el.querySelectorAll('[data-kn]')) text(n, String(Math.round(u.v / KNOT)));
    for (const din of this.el.querySelectorAll('.din')) { /** @type {HTMLElement} */ (din.firstElementChild).style.width = `${Math.round(u.heard * 100)}%`; flag(din, 'loud', u.heard > 0.64); }
  }
  /** Opens the drum for the engine order. It closes by itself once an order is given, or when nobody turns it. @param {boolean} on */
  dial(on) { flag(this.el, 'rolling', on); this.until = performance.now() + 4000; }
  /** How fast the game runs, or will in a moment. */
  pace() { const now = this.game.session.latest?.scale ?? 1; if (this.geared && (now === this.geared.n || performance.now() > this.geared.until)) this.geared = null; return this.geared?.n ?? now; }
  /** The next speed: normal, double, four times, and back to normal. */
  shift() { const g = this.game, n = this.pace(), next = n < 1 || n >= 4 ? 1 : n * 2; this.geared = { n: next, until: performance.now() + 1500 }; g.rate = null; g.session.pause(false); g.session.speed(next); this.hud.refresh(); }
  /** @param {UnitView} u */
  weapons(u) {
    const g = this.game;
    for (const { key, el: b } of this.keys) {
      const lbl = $(b, '.lbl'), count = (/** @type {number} */ left, /** @type {number} */ next) => b.querySelectorAll('rect').forEach((n, i, all) => { const lit = Math.ceil((left / total(u, key)) * all.length); flag(n, 'empty', i >= lit); flag(n, 'next', i < lit && i >= lit - next); });
      flag(b, 'on', key === 'crew' ? this.el.classList.contains('more') : key === 'tow' ? !!u.tow?.on : g.arm === key);
      if (key === 'torpedo') { text(lbl, `Torpedo ${u.torpedoes}`); b.disabled = !u.torpedoes; loads(b, u); }
      else if (key === 'missile') { const n = g.salvo(u); count(u.missiles, n); text($(b, '.drum'), n > 1 ? `×${n}` : ''); text(lbl, `Missile ${u.missiles}`); b.disabled = !u.missiles; }
      else if (key === 'buoy') { count(u.buoys, 0); text(lbl, `Buoy ${u.buoys}`); b.disabled = !u.buoys; }
      else if (key === 'gun') { text(lbl, u.gunAt ? 'Cease' : 'Gun'); flag(b, 'busy', !!u.gunAt); }
      else if (key === 'helo' && u.helo) { const h = u.helo; text(lbl, h.state === 'lost' ? 'Lost' : h.state === 'deck' ? `${Math.ceil(h.wait)} s` : h.state === 'out' ? 'Flying' : 'Ready'); b.disabled = !g.flies(u); $(b, '[data-fuel]').setAttribute('width', String(Math.round(10 + clamp(h.fuel, 0, 1) * 98))); b.querySelectorAll('.slung').forEach((n, i) => flag(n, 'empty', i >= h.loaded)); }
      else if (key === 'tow' && u.tow) text(lbl, u.tow.on ? (u.tow.out < 1 ? 'Lowering' : 'Listening') : u.tow.out > 0 ? 'Raising' : 'Towed');
      else if (key === 'ping') { b.disabled = u.pingIn > 0; $(b, '.cool').setAttribute('stroke-dasharray', `${Math.round((u.pingIn / PING.cooldown) * 100)} 100`); text(lbl, u.pingIn > 0 ? `${Math.ceil(u.pingIn)} s` : 'Ping'); }
    }
  }
  /** @param {UnitView} u */
  crew(u) {
    const box = $(this.el, '.crewbox'), n = this.game.selected.length; text($(box, '.cap span'), n > 1 ? `Crews of ${n} vessels` : `Crew of ${u.name}`); text($(box, '.key'), n > 1 ? '' : UNITS[u.cls].label);
    for (const b of /** @type {NodeListOf<HTMLButtonElement>} */ (box.querySelectorAll('[data-job]'))) { const id = /** @type {Station} */ (b.dataset.job), c = u.crew[id]; flag(b, 'on', c.on); b.disabled = !c.level || (id === 'follow' && this.cards.length < 2); b.querySelectorAll('em i').forEach((i, k) => flag(i, 'lit', k < c.level)); }
    box.querySelectorAll('[data-radar]').forEach((b) => flag(b, 'on', u.radar)); for (const b of /** @type {NodeListOf<HTMLElement>} */ (box.querySelectorAll('[data-posture]'))) flag(b, 'on', b.dataset.posture === u.posture);
    const fly = /** @type {HTMLButtonElement | null} */ (box.querySelector('[data-fly=attack]')), back = /** @type {HTMLButtonElement | null} */ (box.querySelector('[data-fly=recall]')); if (fly && back) { flag(fly, 'on', u.crew.helo.on); fly.disabled = u.helo?.state === 'lost'; back.disabled = u.helo?.state !== 'out'; }
  }
  /** What is coming, and from where. */
  alarm() {
    const g = this.game, t = threat(g.units, g.session.weapons), b = $(this.el, '.alarm'); flag(b, 'open', !!t); if (!t) return;
    const one = t.kind === 'torpedo' ? 'Torpedo' : 'Missile', all = t.kind === 'torpedo' ? 'torpedoes' : 'missiles'; text($(b, 'span'), `${t.count > 1 ? `${t.count} ${all}` : one}, ${String(t.bearing).padStart(3, '0')}°`);
  }

  // ---- the wheel around an enemy

  /** @param {ContactView} c */
  offer(c) {
    const g = this.game, list = g.answers(c), box = $(this.hand, '.wheel'); this.answers = list;
    const key = list.map((a) => a.id).join(); if (box.getAttribute('data-has') !== key) {
      const spots = around(list.length), r = g.hub()?.r ?? 0; box.setAttribute('data-has', key);
      box.innerHTML = list.map((a, i) => `<button class="k" data-answer="${a.id}" style="left:${Math.cos(spots[i]) * r}px;top:${Math.sin(spots[i]) * r}px"><span class="pic">${a.id === 'torpedo' ? tubes(UNITS[a.unit.cls].tubes) : a.id === 'missile' ? `${missiles(UNITS[a.unit.cls].missiles)}<b class="drum num"></b>` : a.id === 'buoy' ? rack(4, 4, 7).replaceAll('<rect', '<rect rx="3.500"') : a.id === 'helo' ? helicopter('wheelfuel') : a.id === 'crew' ? station(0) : DRAW.gun}</span><span class="lbl"></span></button>`).join('');
    }
    list.forEach((a, i) => {
      const b = /** @type {HTMLButtonElement} */ (box.children[i]), name = a.id === 'crew' ? 'Crew' : NAME[a.id]; flag(b, 'off', !!a.why); b.setAttribute('aria-disabled', String(!!a.why)); text($(b, '.lbl'), a.why || name); b.setAttribute('aria-label', a.why ? `${name}, ${a.why}` : name);
      if (a.id === 'crew') flag(b, 'on', a.unit.crew.attack.on); if (a.id === 'torpedo') loads(b, a.unit);
      if (a.id === 'missile') { const n = g.salvo(a.unit); text($(b, '.drum'), a.why ? '' : `×${n}`); b.querySelectorAll('rect').forEach((r, k, all) => { const lit = Math.ceil((a.unit.missiles / total(a.unit, 'missile')) * all.length); flag(r, 'empty', k >= lit); flag(r, 'next', k < lit && k >= lit - n); }); }
    });
    const u = g.lead, known = c.cls ? UNITS[c.cls].label : c.domain === 'sub' ? 'Submarine' : c.domain === 'surface' ? 'Surface ship' : c.domain === 'land' ? 'Shore position' : 'Unknown';
    text($(this.el, '.file b'), known); const where = u ? `${km(dist(u, c))} km, bearing ${String(bearing(headingTo(u, c))).padStart(3, '0')}°` : '', how = !c.live ? `Lost ${Math.round(c.age)} s ago` : c.domain === 'land' ? '' : g.isFixed(c) ? `${Math.round(c.v / KNOT)} kn, heading ${String(bearing(c.h)).padStart(3, '0')}°` : `Known to ±${km(c.err)} km`;
    text($(this.el, '.file span'), [where, how].filter(Boolean).join('\n'));
  }
  /** Keeps the wheel on its enemy and the drum rolling. Runs every frame. @param {number} dt */
  place(dt) { if (this.on) { const now = performance.now(); this.drum.tick(dt); if (this.drum.held) this.until = Math.max(this.until, now + 1200); else if (now > this.until && this.el.classList.contains('rolling')) this.dial(false); } const h = this.game.hub(); if (!h) return; /** @type {HTMLElement} */ ($(this.hand, '.wheel')).style.transform = `translate(${h.x}px, ${h.y}px)`; }
  /** @param {Answer} a */
  answer(a) { const c = this.game.foe; if (c) this.game.reply(a, c); this.hud.refresh(); }
  /** The launch plate. */
  ready() {
    const g = this.game, u = g.shooter('torpedo'); if (!u) return; const n = u.tubes.filter((t) => t >= 1).length, b = /** @type {HTMLButtonElement} */ ($(this.hand, '[data-fire]'));
    b.disabled = !n; text($(b, 'span'), n ? `${n} ready` : u.torpedoes ? `Loading, ${Math.max(1, Math.ceil((1 - Math.max(...u.tubes)) * TORPEDO.reload))} s` : 'None left');
    for (const m of /** @type {NodeListOf<HTMLElement>} */ (this.hand.querySelectorAll('[data-mode]'))) { const on = m.dataset.mode === g.mode; flag(m, 'on', on); text($(m, 'span'), on && g.mode === 'search' ? PATTERN[g.pattern] : MODE[/** @type {TorpedoMode} */ (m.dataset.mode)]); }
  }

  // ---- fingers on the plates

  /** Puts away what lies open over the sea, and says whether there was anything. A tap that does this gives no order. */
  shut() { const open = this.el.classList.contains('more') || this.el.classList.contains('rolling') || this.hud.orders.classList.contains('open'); flag(this.el, 'more', false); flag(this.el, 'rolling', false); flag(this.hud.orders, 'open', false); return open; }

  /** @param {MouseEvent} e */
  press(e) {
    const b = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('button')), g = this.game; if (!b || performance.now() - this.pulled < 500) return; const d = b.dataset;
    if (d.more === undefined && !b.closest('.crewbox, .ships')) this.shut();
    if (d.more !== undefined) { this.dial(false); this.el.classList.toggle('more'); } else if (d.helm !== undefined) this.dial(true);
    else if (d.job) g.delegate(/** @type {Station} */ (d.job));
    else if (d.alarm !== undefined) { const t = threat(g.units, g.session.weapons); if (t) { const f = frame(t.at, t.unit, g.view.goal.H); g.view.lookAt(f.x, f.z, f.H); } }
    else if (d.answer) { const a = this.answers.find((o) => o.id === d.answer); if (a) this.answer(a); return; }
    else if (d.fire !== undefined) g.launch(); else if (d.cancel !== undefined) g.disarm();
    else { this.hud.press(e); return; }
    b.blur(); this.hud.refresh();
  }

  /** Pulling a button of missiles sends more of them. @param {Element} box @param {string} sel @param {(from: { x: number, y: number }, x: number, y: number) => number} far how far it is pulled @param {(x: number, y: number) => void} done */
  bindPull(box, sel, far, done) {
    const at = (/** @type {Event} */ e) => /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest(sel)), mine = (/** @type {PointerEvent} */ e) => (this.pull?.id === e.pointerId ? this.pull : null);
    // With another finger on the glass it is a pinch that happens to touch the button.
    box.addEventListener('pointerdown', (ev) => { const e = /** @type {PointerEvent} */ (ev), b = at(e), u = this.game.picked.find((o) => o.missiles); if (!b || !u || b.classList.contains('off') || this.touches.size > 1) return; this.pull = { id: e.pointerId, x: e.clientX, y: e.clientY, n: this.game.salvo(u), moved: false, pulled: false }; b.setPointerCapture(e.pointerId); });
    box.addEventListener('pointermove', (ev) => {
      const e = /** @type {PointerEvent} */ (ev), from = mine(e), u = this.game.picked.find((o) => o.missiles); if (!from || !u) return; from.moved ||= Math.hypot(e.clientX - from.x, e.clientY - from.y) > 12; if (!from.moved) return;
      const n = from.n + Math.trunc(far(from, e.clientX, e.clientY) / NOTCH), by = clamp(n, 1, u.missiles) - this.game.salvo(u); if (by) { from.pulled = true; this.game.changeSalvo(by); navigator.vibrate?.(6); this.hud.refresh(); }
    });
    box.addEventListener('pointerup', (ev) => { const e = /** @type {PointerEvent} */ (ev), f = mine(e); if (!f) return; this.pull = null; if (f.pulled) { this.pulled = performance.now(); done(e.clientX, e.clientY); } });
    box.addEventListener('pointercancel', (ev) => { if (mine(/** @type {PointerEvent} */ (ev))) this.pull = null; });
  }
  /**
   * Presses buttons from the touch itself. A browser only sends its own click for one clean tap: not while another
   * finger rests on the glass, and not when the finger slips a little. A finger that drags on from a button gives it up
   * and moves the view, so the plates are never in the way of a pinch.
   */
  bindTaps() {
    const down = this.down, root = this.hud.root; let tapped = -1e9;
    const near = (/** @type {HTMLElement} */ b, /** @type {PointerEvent} */ e) => { const r = b.getBoundingClientRect(); return Math.hypot(Math.max(r.left - e.clientX, 0, e.clientX - r.right), Math.max(r.top - e.clientY, 0, e.clientY - r.bottom)); };
    /** Sheets and the sliders scroll or drag, there the browser's click is right. @returns {HTMLElement | null} @param {PointerEvent} e */
    const under = (e) => {
      const t = /** @type {Element} */ (e.target); if (t.closest('.sheet, .mixer label')) return null;
      // Between two buttons, or between a button and the edge of the screen, the nearer one is meant.
      const box = t.closest('.grid, .ships, .clock'), all = box ? [.../** @type {NodeListOf<HTMLElement>} */ (box.querySelectorAll('button'))].filter((b) => b.offsetWidth) : []; if (box && !t.closest('button')) { const b = all.sort((p, q) => near(p, e) - near(q, e))[0]; return b && near(b, e) < REACH ? b : null; }
      return t.closest('button, .orders, .turn');
    };
    const up = (/** @type {PointerEvent} */ e) => { this.touches.delete(e.pointerId); };
    addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') return; this.touches.add(e.pointerId); if (this.touches.size > 1) this.pull = null; }, true); addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true);
    root.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return; const b = under(e), t = /** @type {Element} */ (e.target), through = this.on && !this.game.menu && !t.closest('.sheet, .mixer, .engine, .turn');
      this.hit = `${b ? (b.textContent || b.ariaLabel || '').trim().slice(0, 14) : t.id || t.getAttribute('class')} at ${Math.round(e.clientX)}, ${Math.round(e.clientY)}`; if (!b && !through) return; down.set(e.pointerId, { b, x: e.clientX, y: e.clientY, through }); if (b) flag(b, 'down', true);
    });
    root.addEventListener('pointermove', (e) => { const d = down.get(e.pointerId); if (d?.through && this.pull?.id !== e.pointerId && Math.hypot(e.clientX - d.x, e.clientY - d.y) > (this.touches.size > 1 ? PINCH : REACH)) this.pass(e); });
    const lift = (/** @type {PointerEvent} */ e, /** @type {boolean} */ press) => { const b = this.drop(e.pointerId); if (!b || !press) return; tapped = performance.now(); if (near(b, e) < REACH && b.isConnected) b.click(); };
    root.addEventListener('pointerup', (e) => lift(e, true)); root.addEventListener('pointercancel', (e) => lift(e, false));
    // The browser's click for the same touch comes right after.
    root.addEventListener('click', (e) => { if (e.isTrusted && performance.now() - tapped < 600 && !/** @type {Element} */ (e.target).closest('.sheet, .mixer label')) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  }
  /** Forgets a finger on a plate, and gives back the button it was on. @param {number} id */
  drop(id) { const d = this.down.get(id); if (!d) return null; this.down.delete(id); clearTimeout(this.timer); if (d.b) flag(d.b, 'down', false); return d.b; }
  /** Hands a finger from a plate over to the sea, as if it had come down there. The sea keeps it from then on. @param {PointerEvent} e */
  pass(e) {
    const d = this.down.get(e.pointerId), sea = document.getElementById('sea'); if (!d || !sea) return; this.drop(e.pointerId);
    const as = (/** @type {string} */ type, /** @type {number} */ clientX, /** @type {number} */ clientY) => sea.dispatchEvent(new PointerEvent(type, { pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: e.isPrimary, clientX, clientY, buttons: 1, bubbles: true, cancelable: true }));
    as('pointerdown', d.x, d.y); as('pointermove', e.clientX, e.clientY);
  }
  /** Holding a card adds its vessel to the selection, or takes it out. */
  bindCards() {
    const box = $(this.el, '.ships');
    box.addEventListener('pointerdown', (e) => {
      const b = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('[data-unit]')); if (!b) return; const id = Number(b.dataset.unit), g = this.game; clearTimeout(this.timer);
      this.timer = window.setTimeout(() => { this.pulled = performance.now() + 1e4; navigator.vibrate?.(12); const on = g.selected.includes(id); if (!on) g.select([id], true); else if (g.selected.length > 1) g.select(g.selected.filter((o) => o !== id)); this.hud.refresh(); }, 380);
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) box.addEventListener(type, () => { clearTimeout(this.timer); if (this.pulled > performance.now()) this.pulled = performance.now(); });
  }
  /** Holding the speed opens the drum under the finger, which rolls it right away. */
  bindHelm() {
    const plate = $(this.el, '.engine');
    $(this.el, '.knots').addEventListener('pointerdown', (ev) => {
      const { pointerId: id, clientY: y } = /** @type {PointerEvent} */ (ev); clearTimeout(this.timer); if (this.touches.size > 1) return;
      this.timer = window.setTimeout(() => { if (!this.down.has(id)) return; this.drop(id); this.dial(true); plate.setPointerCapture(id); this.drum.press(id, y, performance.now()); navigator.vibrate?.(12); }, 220);
    });
  }
}

/** Tubes with their reload rings. @param {number} n */
const tubes = (n) => { const step = n > 2 ? 14 : 24, r = n > 2 ? 5.5 : 9; return `<svg class="tubes art${n > 2 ? ' small' : ''}" width="${n * step}" height="24" viewBox="0 0 ${n * step} 24">${Array.from({ length: n }, (_, i) => { const x = step * (i + 0.5); return `<circle class="bore" cx="${x}" cy="12" r="${r}"/><circle class="load" cx="${x}" cy="12" r="${r}" pathLength="100" stroke-dasharray="100 100" transform="rotate(-90 ${x} 12)"/><circle class="round" cx="${x}" cy="12" r="${r * 0.5}"/>`; }).join('')}</svg>`; };
/** @param {Element} b @param {UnitView} u */
const loads = (b, u) => { b.querySelectorAll('.load').forEach((n, i) => n.setAttribute('stroke-dasharray', `${Math.round((u.tubes[i] ?? 0) * 100)} 100`)); b.querySelectorAll('.round').forEach((n, i) => { /** @type {SVGElement} */ (n).style.opacity = (u.tubes[i] ?? 0) >= 1 ? '1' : '0'; }); };
/** @param {number} n */
const missiles = (n) => rack(n, n > 8 ? 8 : 4, n > 8 ? 4 : 8);
/** What was on board at the start of an ordinary mission. @param {UnitView} u @param {Key} key */
const total = (u, key) => (key === 'missile' ? UNITS[u.cls].missiles : UNITS[u.cls].buoys) || 1;
