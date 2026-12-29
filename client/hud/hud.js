import { CREW, KNOT, km, MISSILE, PING, SPEED_LEVELS, TOW, UNITS } from '../../shared/config.js';
import { bearing, clamp } from '../../shared/math.js';
import { after, campaign, open, victories, win } from '../campaign.js';
import { SORTIE } from '../overlay.js';
import { layout } from './layout.js';
import { helicopter, profile } from './profiles.js';
import './hud.css';
/** @import { GameEvent, Objective, Posture, ShipClass, Station, TorpedoMode, UnitClass, UnitView, Welcome } from '../../shared/types.js' */
/** @import { Mission } from '../../server/missions/index.js' */
/** @import { Arm, Game } from '../game.js' */
/** @import { Module } from './layout.js' */
/** @import { Sound } from '../audio/sound.js' */

/** @param {string} html @returns {HTMLElement} */
function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return /** @type {HTMLElement} */ (t.content.firstElementChild); }
/** @template {Element} T @param {ParentNode} root @param {string} sel @returns {T} */
const $ = (root, sel) => { const n = root.querySelector(sel); if (!n) throw new Error(`Missing ${sel}`); return /** @type {T} */ (n); };
/** @param {Element} n @param {string} s writes only on change, so the DOM stays quiet */
const text = (n, s) => { if (n.textContent !== s) n.textContent = s; };
/** @param {Element} n @param {string} cls @param {boolean} on */
const flag = (n, cls, on) => { if (n.classList.contains(cls) !== on) n.classList.toggle(cls, on); };

const ICON = {
  direct: '<svg viewBox="0 0 18 12"><path d="M1 6h15M12 2l4 4-4 4"/></svg>',
  search: '<svg viewBox="0 0 18 12"><path d="M1 9c2-9 4-9 5.500-3s3.500 6 5-0 3-5 5.500-3"/></svg>',
  wait: '<svg viewBox="0 0 18 12"><circle cx="9" cy="6" r="2"/><path d="M4 2.500a6 6 0 0 0 0 7M14 2.500a6 6 0 0 1 0 7"/></svg>',
  open: '<svg viewBox="0 0 15 15"><path d="M7.500 1.500l6 6-6 6-6-6z"/></svg>', done: '<svg viewBox="0 0 15 15"><path d="M2 8l4 4 7-9"/></svg>', failed: '<svg viewBox="0 0 15 15"><path d="M3 3l9 9M12 3l-9 9"/></svg>',
  sound: '<svg viewBox="0 0 18 14"><path class="cone" d="M1 5h3l4-3.500v11L4 9H1z"/><path class="waves" d="M11 4.500a4 4 0 0 1 0 5M13.500 2.500a7 7 0 0 1 0 9"/><path class="cross" d="M11.500 4.500l5 5M16.500 4.500l-5 5"/></svg>',
  back: '<svg viewBox="0 0 16 16"><path d="M5.500 3L2 6.500 5.500 10M2.500 6.500H10a4 4 0 0 1 0 8H7"/></svg>',
  pause: '<svg viewBox="0 0 11 11"><path d="M1.500 0h3v11h-3zM6.500 0h3v11h-3z"/></svg>',
};
const many = (/** @type {number} */ n, /** @type {string} */ thing) => `${n} ${thing}${n > 1 ? 's' : ''}`;
/**
 * The stations of a crew, in the order of their keys on the console.
 * @type {{ id: Station, name: string, key: string, icon: string, job: (sub: boolean) => string, skill: (level: number, sub: boolean) => string }[]}
 */
const STATIONS = [
  { id: 'attack', name: 'Attack', key: 'A', icon: '<circle cx="8" cy="8" r="4.500"/><path d="M8 1v4M8 11v4M1 8h4M11 8h4"/>',
    job: (sub) => (sub ? 'Fires torpedoes at known contacts. Missiles stay with you, because they give the boat away.' : 'Fires guns, missiles and torpedoes at known contacts.'),
    skill: (n, sub) => { const s = CREW.attack[n - 1]; return `${sub ? '' : `${many(s.salvo, 'missile')} per ship, `}${many(s.fish, 'torpedo').replace('os', 'oes')} per submarine. Keeps ${Math.round(s.reserve * 100)}% of the stock for you.`; } },
  { id: 'sonar', name: 'Sonar', key: 'S', icon: '<circle class="dot" cx="8" cy="13" r="1.500"/><path d="M4.500 9.500a5 5 0 0 1 7 0M1.800 6.500a8.800 8.800 0 0 1 12.400 0"/>',
    job: () => 'Drops buoys around submarines. Pings only when a torpedo has already found you.',
    skill: (n) => { const s = CREW.sonar[n - 1]; return `${many(s.count, 'buoy')} per contact${s.ping ? `, keeps pinging for ${s.ping} s` : ''}.`; } },
  { id: 'dodge', name: 'Dodge', key: 'D', icon: '<path d="M4 14.500v-3.500c0-4 7-3 7-7.500M8 6l3-3.500 3 3.500"/>',
    job: () => 'Steers clear of torpedoes, then goes back to the old course.', skill: (n) => `Reacts at ${km(CREW.dodge[n - 1].range)} km.` },
  { id: 'follow', name: 'Follow', key: 'G', icon: '<path d="M8 1.500l2.500 5h-5zM3.500 9l2.500 5H1zM12.500 9l2.500 5h-5z"/>',
    job: () => 'Keeps formation with another vessel. Right click a vessel to choose which. Any helm order leaves it.', skill: () => '' },
];
/** @type {Record<TorpedoMode, string>} */
const MODE = { direct: 'Direct', search: 'Search', wait: 'Wait' };
const PATTERN = { snake: 'Snaking', circle: 'Circling', spiral: 'Spiralling' };

/** Rack of square cells, filled while loaded. @param {number} n @param {number} per @param {number} s */
const rack = (n, per, s) => { const rows = Math.ceil(n / per), g = 3; return `<svg class="vls art" width="${per * (s + g)}" height="${rows * (s + g)}">${Array.from({ length: n }, (_, i) => `<rect x="${(i % per) * (s + g)}" y="${Math.floor(i / per) * (s + g)}" width="${s}" height="${s}"/>`).join('')}</svg>`; };

/** The console, objectives, log and screens. Reads the game every tenth of a second and never holds state of its own. */
export class Hud {
  /** @param {HTMLElement} root @param {Game} game @param {Sound} sound */
  constructor(root, game, sound) {
    this.game = game; this.sound = sound; this.root = root; root.replaceChildren();
    /** @type {{ id: number, cls: UnitClass, name: string, el: HTMLElement }[]} */
    this.bays = [];
    this.fit = layout(['frigate']); this.cls = ''; this.wait = 0; this.goalKey = ''; this.turned = 0;

    this.console = el(`<div class="console"><div class="brief" role="tooltip"><div></div></div><div class="plate"><div class="bays"></div>
      <div class="cell helm"><div class="cap"><span data-name></span><span class="key" data-role></span></div>
        <div class="speed"><b data-kn>0</b><span>kn</span><span class="hdg num" data-hdg></span></div>
        <div class="telegraph" role="group" aria-label="Engine order"><i class="lever"></i>${SPEED_LEVELS.map((l, i) => `<button data-level="${i}">${l.name}</button>`).join('')}</div>
        <div class="noise" title="How far away you can be heard"><span>Noise</span>${Array.from({ length: 24 }, (_, i) => `<i style="height:${4 + i * 0.4}px"></i>`).join('')}</div></div>
      <div class="arms"></div></div></div>`);
    this.orders = el('<section class="orders glass"><h1></h1><ul></ul></section>');
    this.log = el('<div class="log up glass" role="log" aria-live="polite"></div>');
    this.clock = el(`<div class="clock"><b>00:00</b><div class="rate"><button data-rate="0" aria-label="Pause">${ICON.pause}</button><button data-rate="1">1×</button><button data-rate="2">2×</button><button data-rate="4">4×</button></div><button class="speaker" data-sound aria-label="Sound" aria-expanded="false">${ICON.sound}</button></div>`);
    this.mixer = el(`<div class="mixer" role="group" aria-label="Sound"><div>${[['music', 'Music'], ['effects', 'Effects']].map(([k, n]) => `<label><span>${n}</span><input type="range" min="0" max="100" step="1" data-mix="${k}"><output class="num"></output></label>`).join('')}<button class="switch" data-mute role="switch"><span>Sound <span class="key">M</span></span><i class="rocker"></i></button></div></div>`);
    this.pausedNote = el('<div class="paused glass">Paused. You can still give orders.<div><button data-restart>Start over</button><button data-missions>All missions</button></div></div>');
    this.tag = el('<div class="tag"><button data-wake="0">Wake now</button><button data-wake="60">Wake in 60 s</button></div>');
    this.help = el(`<div class="sheet card" role="dialog" aria-label="Controls"><div><h2>Controls</h2><div class="keys">${[
      ['Left click', 'Select a vessel. Shift adds more.'], ['Right click', 'Sail there. Hold and drag to set the final heading.'],
      ['Pull a submarine', 'Drag it down to dive, up to surface.'], ['Shift + right click', 'Add another waypoint.'],
      ['Right click an enemy', 'Attack with whatever fits.'], ['Drag the sea', 'Move the view. The wheel zooms to the cursor.'], ['Double click a vessel', 'Fly in close. The view sails along with it.'],
      ['Q', 'Torpedo. Press again for direct, search or wait.'], ['W, E, R', 'Missile, gun, sonar buoy. Scroll on the missiles to send several.'],
      ['Press and pull', 'While aiming a torpedo, bends its path.'], ['T', 'Change the search pattern.'],
      ['F', 'Active ping. Finds them, and they hear you.'], ['+ and −', 'Engine order. Slow is quiet.'],
      ['V, Shift + V', 'Send the helicopter to hunt a submarine, call it back.'], ['B', 'Towed sonar. Hears below the thermal layer, but slows the ship.'],
      ['A, S, D, G', 'Let the crew attack, listen, dodge or follow.'], ['Right click your own', 'The selected vessels follow it.'],
      ['1, 2, 3, 4', 'Pick a vessel, or all of them.'], ['Islands', 'Block radar and sound. Radar can\'t see the hatched sea.'], ['Point at an enemy', 'Zoomed out, shows where its radar is blind.'], ['Space, H, M', 'Pause, this list, sound on or off.'],
    ].map(([a, b]) => `<div><b>${a}</b><span>${b}</span></div>`).join('')}</div><div class="row"><button class="go">Close</button></div></div></div>`);
    this.title = el(`<div class="sheet title glass open"><div><h1>Boat<br>Game</h1><p class="lead"><b></b><span></span></p><div class="row"><button class="go" data-start>Set sail</button><button class="go alt" data-help>Controls</button></div></div></div>`);
    this.end = el('<div class="sheet card" role="dialog"><div><h2></h2><p data-a></p><p data-b></p><ul></ul><div class="row"><button class="go" data-next></button><button class="go" data-again>Play again</button><button class="go alt" data-missions>All missions</button></div></div></div>');
    root.append(this.orders, this.log, this.clock, this.pausedNote, this.mixer, this.tag, this.console, this.title, this.end, this.help);
    this.setVisible(false);

    this.console.addEventListener('click', (e) => {
      const b = /** @type {Element} */ (e.target).closest('button'); if (!b) return; const g = this.game, d = /** @type {HTMLElement} */ (b).dataset; b.blur();
      if (d.crew) { const u = g.units.find((o) => o.id === Number(d.of)); if (u) g.delegate(/** @type {Station} */ (d.crew), [u]); }
      else if (d.unit) { const id = Number(d.unit); if (g.selected.length === 1 && g.selected[0] === id && !e.shiftKey) { const u = g.units.find((o) => o.id === id); if (u) g.view.visit(u, Math.min(g.view.goal.H, 1200)); } g.select([id], e.shiftKey); }
      else if (d.level) for (const u of g.helms) g.session.order({ type: 'speed', unit: u.id, level: Number(d.level) });
      else if (d.mode) { const m = /** @type {TorpedoMode} */ (d.mode); if (g.arm === 'torpedo' && g.mode === m && m === 'search') g.cyclePattern(); g.mode = m; if (g.arm !== 'torpedo') g.toggleArm('torpedo'); }
      else if (d.fly) { const u = this.pilot(); if (u && d.fly === 'attack') g.delegate('helo', [u]); else if (u) g.session.order({ type: 'recall', unit: u.id }); }
      else if (d.tow !== undefined) g.toggleTow();
      else if (d.arm) { const u = g.lead; if (d.arm === 'gun' && u?.gunAt && g.arm !== 'gun') g.session.order({ type: 'ceasefire', unit: u.id }); else g.toggleArm(/** @type {Arm} */ (d.arm)); }
      else if (d.posture) for (const u of g.picked) g.session.order({ type: 'posture', unit: u.id, posture: /** @type {Posture} */ (d.posture) });
      else if (d.radar !== undefined) { const on = !g.lead?.radar; for (const u of g.picked) g.session.order({ type: 'radar', unit: u.id, on }); }
      else if (d.ping !== undefined && g.lead) g.session.order({ type: 'ping', unit: g.lead.id });
      this.refresh();
    });
    const TOLD = ['[data-crew]', '[data-arm=missile]', '[data-arm=helo]', '[data-fly=attack]', '[data-tow]'];
    for (const type of ['pointerover', 'focusin']) this.console.addEventListener(type, (e) => this.showBrief(/** @type {Element} */ (e.target).closest(TOLD.join())));
    for (const type of ['pointerleave', 'focusout']) this.console.addEventListener(type, () => this.showBrief(this.console.querySelector(TOLD.map((s) => `${s}:hover`).join())));
    // The wheel over the missiles sets how many one order sends. `wheelDeltaY` is 120 per notch in every browser, and touchpads and fine wheels send fractions of that.
    this.console.addEventListener('wheel', (e) => {
      e.preventDefault(); if (this.game.menu || !(/** @type {Element} */ (e.target).closest('[data-arm=missile]'))) { this.turned = 0; return; }
      const d = (/** @type {any} */ (e).wheelDeltaY ?? -e.deltaY) / 120; if (d * this.turned < 0) this.turned = 0;
      this.turned += d; const n = Math.trunc(this.turned); if (!n) return; this.turned -= n; this.game.changeSalvo(n); this.refresh();
    }, { passive: false });
    this.clock.addEventListener('click', (e) => { const b = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('button')); if (!b) return; b.blur(); if (b.dataset.sound !== undefined) { this.openMixer(!this.mixer.classList.contains('open')); return; } const r = Number(b.dataset.rate); if (r) { this.game.session.pause(false); this.game.session.speed(r); } else this.togglePause(); });
    this.tag.addEventListener('click', (e) => { const b = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('button')); if (b && this.game.fish !== null) this.game.session.order({ type: 'wake', weapon: this.game.fish, delay: Number(b.dataset.wake) }); });
    this.mixer.addEventListener('input', (e) => { const i = /** @type {HTMLInputElement} */ (e.target); sound.setLevel(/** @type {'music' | 'effects'} */ (i.dataset.mix), Number(i.value) / 100); this.showMix(); });
    // Letting go of the effects slider plays one, so you can hear what you chose.
    this.mixer.addEventListener('change', (e) => { const i = /** @type {HTMLInputElement} */ (e.target); i.blur(); if (i.dataset.mix === 'effects') sound.play('order', { gain: 0.5 }); });
    this.mixer.addEventListener('keydown', (e) => { if (e.key.startsWith('Arrow')) e.stopPropagation(); });
    $(this.mixer, '[data-mute]').addEventListener('click', () => { sound.toggleMute(); this.showMix(); });
    addEventListener('keydown', (e) => { if (e.key.toLowerCase() === 'm' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) { sound.toggleMute(); this.showMix(); } });
    addEventListener('pointerdown', (e) => { const t = /** @type {Element} */ (e.target); if (!t.closest('.mixer, .speaker')) this.openMixer(false); });
    // The console has its own sounds; every other button taps.
    root.addEventListener('click', (e) => { const b = /** @type {Element} */ (e.target).closest('button'); if (b && !b.closest('.console')) sound.play('tap', { gain: 0.6 }); });
    this.showMix();
    $(this.help, '.go').addEventListener('click', () => this.toggleHelp());
    $(this.title, '[data-help]').addEventListener('click', () => this.toggleHelp());
    root.addEventListener('click', (e) => {
      const d = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('button'))?.dataset, w = this.game.session.welcome; if (!d || !w) return;
      if (d.look !== undefined) { const z = this.game.session.latest?.objectives[Number(d.look)]?.zone; if (z) this.game.view.lookAt(z.x, z.z, Math.max(this.game.view.goal.H, 4500)); }
      else if (d.again !== undefined || d.restart !== undefined) { if (w.canPause) open(w.mission.id, true); else location.reload(); }
      else if (d.missions !== undefined) open(w.mission.id, false); else if (d.next) open(d.next, true);
    });
  }

  /** @param {boolean} on */
  setVisible(on) { for (const n of [this.orders, this.log, this.clock, this.console]) n.style.display = on ? '' : 'none'; }
  toggleHelp() { this.sound.play('panel', { gain: 0.8, rate: this.help.classList.toggle('open') ? 1 : 0.85 }); }
  /** @param {boolean} on */
  openMixer(on) { this.mixer.classList.toggle('open', on); $(this.clock, '.speaker').setAttribute('aria-expanded', String(on)); }
  showMix() {
    const l = this.sound.levels; flag($(this.clock, '.speaker'), 'off', l.muted); flag(this.mixer, 'off', l.muted); const m = $(this.mixer, '[data-mute]'); flag(m, 'on', !l.muted); m.setAttribute('aria-checked', String(!l.muted));
    for (const i of /** @type {NodeListOf<HTMLInputElement>} */ (this.mixer.querySelectorAll('input'))) { const v = Math.round(l[/** @type {'music' | 'effects'} */ (i.dataset.mix)] * 100); i.value = String(v); i.style.setProperty('--v', `${v}%`); if (i.nextElementSibling) text(i.nextElementSibling, String(v)); }
  }
  togglePause() { const s = this.game.session.latest; if (s && this.game.session.welcome?.canPause) this.game.session.pause(!s.paused); }
  /** Fits the console on narrow screens. */
  resize() { const w = $(this.console, '.plate').scrollWidth || 1180, s = Math.min(1, (innerWidth - 24) / w); document.documentElement.style.setProperty('--s', String(s)); this.game.panel = 138 * s; }

  /** A line on the title card. @param {string} words */
  warn(words) { const p = el('<p class="warn"></p>'); p.textContent = words; $(this.title, '.lead').after(p); }
  /** @param {Welcome['mission']} mission @param {() => void} start @param {boolean} now skips the title screen */
  open(mission, start, now) {
    const solo = this.game.session.welcome?.canPause, sail = () => { this.title.classList.remove('open'); this.setVisible(true); start(); this.refresh(); this.resize(); };
    let pick = mission.id; const show = (/** @type {{ title: string, brief: string }} */ m) => { text($(this.title, '.lead b'), m.title); text($(this.title, '.lead span'), m.brief); };
    show(mission); text($(this.orders, 'h1'), mission.title);
    $(this.title, '[data-start]').addEventListener('click', () => { if (pick === mission.id) sail(); else open(pick, true); });
    if (!solo) { $(this.clock, '.rate').remove(); $(this.end, '[data-missions]').remove(); return; }
    if (now) return sail();
    const list = chart(campaign, pick); this.title.append(list);
    list.addEventListener('click', (e) => {
      const b = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('button')), m = campaign.find((o) => o.id === b?.dataset.mission); if (!b || !m) return; pick = m.id; show(m);
      for (const o of list.querySelectorAll('button')) { flag(o, 'on', o === b); o.ariaPressed = String(o === b); }
    });
  }

  /** @param {GameEvent} e */
  handle(e) {
    if (e.type === 'log') {
      const p = el(`<p class="${e.level}"></p>`);
      if (e.x !== undefined) { const b = document.createElement('button'); b.textContent = e.text; b.onclick = () => this.game.view.lookAt(e.x, e.z); p.append(b); } else p.textContent = e.text;
      this.log.append(p); while (this.log.children.length > 7) this.log.firstElementChild?.remove();
      setTimeout(() => p.classList.add('old'), 9000); setTimeout(() => p.remove(), 10200);
    } else if (e.type === 'boom' && e.unit !== undefined) { const b = this.bays.find((o) => o.id === e.unit); if (b) { b.el.classList.remove('hit'); void b.el.offsetWidth; b.el.classList.add('hit'); } }
  }

  /** @param {number} dt */
  update(dt) { this.placeTag(); this.wait -= dt; if (this.wait > 0 || this.game.menu) return; this.wait = 0.1; this.refresh(); }

  placeTag() {
    const g = this.game, w = g.fish === null ? undefined : g.session.weapons.find((o) => o.id === g.fish), on = w?.state === 'sleep';
    this.tag.style.display = on ? 'flex' : 'none'; if (on && w) { const p = g.view.project(w.x, w.y, w.z); this.tag.style.left = `${p.x}px`; this.tag.style.top = `${p.y}px`; }
  }

  refresh() {
    const g = this.game, s = g.session.latest; if (!s) return;
    if (!this.bays.length) this.makeBays(s.units);
    for (const b of this.bays) this.bay(b, g.units.find((u) => u.id === b.id));
    const u = g.lead; if (u) { if (this.cls !== u.cls) this.makeArms(u.cls); this.helm(u); this.arms(u); }
    this.goals(s.objectives);
    const t = Math.floor(s.time); text($(this.clock, 'b'), `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`);
    for (const b of /** @type {NodeListOf<HTMLElement>} */ (this.clock.querySelectorAll('[data-rate]'))) flag(b, 'on', s.paused ? b.dataset.rate === '0' : Number(b.dataset.rate) === s.scale);
    this.pausedNote.style.display = s.paused && !this.end.classList.contains('open') ? 'block' : 'none';
    if (s.result && !this.end.classList.contains('open')) this.finish(s.result, s.time, s.units, s.objectives);
  }

  /** Tells what a crew station or the missiles do, on a plate above them. @param {Element | null} key */
  showBrief(key) {
    const box = /** @type {HTMLElement} */ ($(this.console, '.brief')), lead = this.game.lead;
    const tile = /** @type {HTMLElement | null} */ (key?.closest('.arms > *')); if (tile) box.style.left = `${Math.min(tile.offsetLeft, this.console.offsetWidth - 282)}px`;
    if (key instanceof HTMLElement && lead && (key.dataset.arm === 'helo' || key.dataset.fly || key.dataset.tow !== undefined)) {
      const n = lead.crew.helo.level, s = CREW.helo[n - 1], put = (/** @type {string} */ name, /** @type {string} */ k, /** @type {string} */ job, /** @type {string} */ note) => { box.classList.add('open'); $(box, 'div').innerHTML = `<div class="cap"><span>${name}</span><span class="key">${k}</span></div><p>${job}</p>${note ? `<p class="skill">${note}</p>` : ''}`; };
      if (key.dataset.tow !== undefined) put('Towed sonar', 'B', 'A sonar on a long cable. It hangs below the thermal layer and hears submarines much farther away than the hull does.', `<b>While it is out</b> no faster than ${TOW.knots} knots, and wider turns. Needs deep water.`);
      else if (key.dataset.fly) put('Attack', '', 'Lets the crew drop torpedoes by itself. When this is off, it only searches.', s ? `<b>Level ${n} of ${CREW.helo.length}</b> Attacks once it knows the submarine to within ${km(s.err)} km.` : '');
      else put('Helicopter', 'V', 'Click where it should search, or right click a submarine. It lowers a sonar below the thermal layer, pings, and drops its torpedoes on what it finds.', '<b>They hear it ping,</b> but that does not give away the ship. Rockets and guns can shoot it down.');
      return;
    }
    if (key instanceof HTMLElement && key.dataset.arm && lead) {
      const n = UNITS[lead.cls].volley; box.classList.add('open');
      $(box, 'div').innerHTML = `<div class="cap"><span>Missiles</span><span class="key">W</span></div><p>Scroll here to choose how many go with one click. Right click attacks use the same number.</p><p class="skill"><b>${n > 1 ? `${n} at once` : 'One at a time'}</b> The next ${n > 1 ? `${n} follow` : 'one follows'} after ${MISSILE.cooldown} s.</p>`; return;
    }
    const d = key instanceof HTMLElement ? key.dataset : null, u = this.game.units.find((o) => o.id === Number(d?.of)), s = STATIONS.find((o) => o.id === d?.crew);
    box.classList.toggle('open', !!u && !!s); if (!u || !s || !key) return;
    const { level } = u.crew[s.id], max = CREW[s.id].length, sub = UNITS[u.cls].sub;
    $(box, 'div').innerHTML = `<div class="cap"><span>${s.name}</span><span class="key">${s.key}</span></div><p>${level ? s.job(sub) : `${u.name} has no crew for this.`}</p>${level && max > 1 ? `<p class="skill"><b>Level ${level} of ${max}</b> ${s.skill(level, sub)}</p>` : ''}`;
    const bay = /** @type {HTMLElement} */ (key.closest('.bay')); box.style.left = `${bay.offsetLeft + 20}px`;
  }

  /** The vessel whose helicopter the console shows. */
  pilot() { return this.game.lead?.helo ? this.game.lead : undefined; }

  /** @param {UnitView[]} units */
  makeBays(units) {
    this.fit = layout(units.map((u) => /** @type {ShipClass} */ (u.cls))); /** @type {HTMLElement} */ ($(this.console, '.arms')).style.width = `${this.fit.width}px`;
    this.bays = units.map((u, i) => { const n = el(`<div class="bay"><button class="pick" data-unit="${u.id}"><span class="cap"><span>${u.name}</span><span class="key">${i + 1}</span></span>${profile(u.cls, `hp${u.id}`)}<dl><span class="num" data-kn></span><span data-info></span></dl></button><div class="crew" role="group" aria-label="Crew of ${u.name}">${STATIONS.map((s) => `<button data-crew="${s.id}" data-of="${u.id}" aria-label="${s.name}"><svg viewBox="0 0 16 16">${s.icon}</svg>${CREW[s.id].length > 1 ? `<span>${'<i></i>'.repeat(u.crew[s.id].level)}</span>` : ''}</button>`).join('')}</div></div>`); $(this.console, '.bays').append(n); return { id: u.id, cls: u.cls, name: u.name, el: n }; });
  }
  /** @param {{ id: number, cls: UnitClass, el: HTMLElement }} b @param {UnitView | undefined} u */
  bay(b, u) {
    flag(b.el, 'on', this.game.selected.includes(b.id)); flag(b.el, 'lost', !u); flag(b.el, 'hurt', !!u && u.hp < 0.995); /** @type {HTMLButtonElement} */ ($(b.el, '.pick')).disabled = !u;
    for (const k of /** @type {NodeListOf<HTMLButtonElement>} */ (b.el.querySelectorAll('[data-crew]'))) { const id = /** @type {Station} */ (k.dataset.crew), on = !!u?.crew[id].on; flag(k, 'on', on); flag(k, 'none', !u?.crew[id].level || (id === 'follow' && this.bays.length < 2)); flag(k, 'busy', id === 'dodge' && !!u?.dodging); if (k.ariaPressed !== String(on)) k.ariaPressed = String(on); k.disabled = !u; }
    $(b.el, '[data-hp]').setAttribute('width', String(Math.round((u?.hp ?? 0) * 160)));
    text($(b.el, '[data-kn]'), u ? `${Math.round(u.v / KNOT)} kn` : ''); text($(b.el, '[data-info]'), !u ? 'Lost' : u.dodging ? 'Dodging' : UNITS[u.cls].sub ? (u.depth < 2 ? 'Surfaced' : `−${Math.round(u.depth)} m`) : u.gunAt ? 'Firing' : u.hp < 0.995 ? `Hull ${Math.round(u.hp * 100)}%` : u.leader !== null ? `With ${this.bays.find((o) => o.id === u.leader)?.name}` : 'Hull intact');
  }

  /** @param {UnitView} u */
  helm(u) {
    const c = this.console, n = this.game.selected.length; text($(c, '[data-name]'), n > 1 ? `${n} vessels` : UNITS[u.cls].label); text($(c, '[data-role]'), n > 1 ? `led by ${u.name}` : UNITS[u.cls].role);
    text($(c, '[data-kn]:not(.num)'), String(Math.round(u.v / KNOT))); text($(c, '[data-hdg]'), `${String(bearing(u.h)).padStart(3, '0')}°`);
    const t = $(c, '.telegraph'); /** @type {HTMLElement} */ ($(t, '.lever')).style.transform = `translateX(calc(${u.level * 100}% + ${u.level * 4}px))`;
    t.querySelectorAll('button').forEach((b, i) => flag(b, 'on', i === u.level));
    c.querySelectorAll('.noise i').forEach((n2, i) => { flag(n2, 'lit', i < u.heard * 24); flag(n2, 'loud', i > 15); });
  }

  /** @param {UnitClass} cls */
  makeArms(cls) {
    this.cls = cls; const s = UNITS[cls], { slots, at, tight } = this.fit, n = s.tubes, step = n > 2 ? 32 : 34; let out = '', end = 0;
    const put = (/** @type {Module} */ id, /** @type {string} */ html) => { if (at[id] > end) out += `<div class="cover" style="width:${at[id] - end}px" aria-hidden="true"><i></i></div>`; out += html; end = at[id] + slots[id]; };
    if (n) {
      const cols = 2, tube = (/** @type {number} */ i) => { const x = 15 + (i % cols) * step, y = n > 2 ? 15 + Math.floor(i / cols) * step : 30; return `<circle class="bore" cx="${x}" cy="${y}" r="13"/><circle class="load" cx="${x}" cy="${y}" r="13" pathLength="100" stroke-dasharray="100 100" transform="rotate(-90 ${x} ${y})"/><circle class="round" cx="${x}" cy="${y}" r="7.500"/>`; };
      put('torpedo', `<div class="fishwrap" style="width:${slots.torpedo}px"><button class="arm" data-arm="torpedo"><span class="cap"><span>Torpedoes</span><span class="key">Q</span></span><svg class="tubes art" width="${cols * step}" height="62">${Array.from({ length: n }, (_, i) => tube(i)).join('')}</svg><span class="foot" data-foot></span></button>
        <div class="modes">${/** @type {TorpedoMode[]} */ (['direct', 'search', 'wait']).map((m) => `<button data-mode="${m}">${ICON[m]}${MODE[m]}</button>`).join('')}</div></div>`);
    }
    if (s.missiles) put('missile', `<button class="arm" data-arm="missile" style="width:${slots.missile}px"><span class="cap"><span>Missiles</span><span class="key">W</span></span>${rack(s.missiles, s.missiles > 8 ? 8 : s.missiles > 4 ? 4 : 2, s.missiles > 8 ? 9 : s.missiles > 4 ? 15 : 22)}<span class="foot"><span data-foot></span><span class="drum num" data-salvo></span></span></button>`);
    if (s.sub) put('stock', `<div class="cell stock" style="width:${slots.stock}px"><div class="cap"><span>Torpedo room</span></div><svg width="${Math.ceil(s.torpedoes / 6) * 60}" height="60">${Array.from({ length: s.torpedoes }, (_, i) => `<path transform="translate(${Math.floor(i / 6) * 60} ${(i % 6) * 10})" d="M0 1l4 2h40q6 0 6 1.500t-6 1.500h-40l-4 2z"/>`).join('')}</svg><p data-stock></p></div>`);
    if (s.gun) put('gun', `<button class="arm" data-arm="gun" style="width:${slots.gun}px"><span class="cap"><span>Gun</span><span class="key">E</span></span><svg class="art" width="${tight ? 66 : 84}" height="40" viewBox="0 0 84 40"><path fill="currentColor" d="M6 10L20 6H33L42 13V17H80V21.500H42V26L33 33H20L6 29Z"/><path d="M80 12v14" stroke="currentColor" stroke-width="1.500"/></svg><span class="foot" data-foot></span></button>`);
    if (s.buoys) put('buoy', `<button class="arm" data-arm="buoy" style="width:${slots.buoy}px"><span class="cap"><span>Buoys</span><span class="key">R</span></span>${rack(s.buoys, tight ? 3 : s.buoys > 4 ? 5 : 4, 11).replaceAll('<rect', '<rect rx="5.500"')}<span class="foot" data-foot></span></button>`);
    if (s.sams) put('guard', `<div class="cell guard" style="width:${slots.guard}px"><div class="cap"><span>Air defence</span><span class="key" data-sams></span></div><div class="cells">${rack(s.sams, Math.min(s.sams, 4), 10)}<svg class="turrets art" width="${s.turrets.length * 22 - 3}" height="20">${s.turrets.map((_, i) => `<path transform="translate(${i * 22})" d="M2 19v-3h2v-8a5 5 0 0 1 10 0h5v2.500h-5v5.500h2v3z"/>`).join('')}</svg></div><div class="telegraph posture" role="group" aria-label="Air defence"><i class="lever"></i><button data-posture="hold">Hold</button><button data-posture="defend">Defend</button></div></div>`);
    if (s.pad) put('helo', `<div class="wing" style="width:${slots.helo}px"><button class="arm" data-arm="helo"><span class="cap"><span>Helicopter</span><span class="key">V</span></span>${helicopter('fuel')}<span class="foot"><span data-foot></span><span class="num" data-slung></span></span></button><div class="hands"><button data-fly="attack"><svg viewBox="0 0 16 16">${STATIONS[0].icon}</svg>Attack</button><button data-fly="recall">${ICON.back}Recall</button></div></div>`);
    put('sense', `<div class="cell sense${s.tow ? ' pair' : ''}" style="width:${slots.sense}px"><div class="cap"><span>${s.radar ? 'Sensors' : 'Sonar'}</span></div>${s.radar ? '<button class="switch" data-radar aria-label="Radar">Radar<i class="rocker"></i></button>' : ''}${s.tow ? '<button class="switch" data-tow aria-label="Towed sonar"><span>Towed <span class="key">B</span></span><i class="rocker"></i></button>' : ''}<button class="ping" data-ping><svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="19" opacity=".3"/><circle cx="22" cy="22" r="13" opacity=".5"/><circle class="cool" cx="22" cy="22" r="19" pathLength="100" stroke-dasharray="0 100"/><circle class="core" cx="22" cy="22" r="6.500"/></svg><span>Ping<small data-ping-note>F</small></span></button></div>`);
    $(this.console, '.arms').innerHTML = out; this.resize();
  }

  /** @param {UnitView} u */
  arms(u) {
    const c = this.console, g = this.game, s = UNITS[u.cls];
    for (const b of /** @type {NodeListOf<HTMLButtonElement>} */ (c.querySelectorAll('.arm'))) {
      const arm = /** @type {Arm} */ (b.dataset.arm), left = arm === 'torpedo' ? u.torpedoes : arm === 'missile' ? u.missiles : arm === 'buoy' ? u.buoys : arm === 'helo' ? Number(g.flies(u)) : 1; flag(b, 'on', g.arm === arm); b.disabled = left <= 0;
      const foot = $(b, '[data-foot]');
      if (arm === 'torpedo') {
        b.querySelectorAll('.load').forEach((n, i) => n.setAttribute('stroke-dasharray', `${Math.round((u.tubes[i] ?? 0) * 100)} 100`)); b.querySelectorAll('.round').forEach((n, i) => { /** @type {SVGElement} */ (n).style.opacity = (u.tubes[i] ?? 0) >= 1 ? '1' : '0'; });
        text(foot, g.arm === 'torpedo' && g.mode === 'search' ? PATTERN[g.pattern] : s.sub ? `${u.tubes.filter((t) => t >= 1).length} loaded` : `${u.torpedoes} left`); const wrap = b.parentElement; if (wrap) { wrap.classList.add('fish'); flag(wrap, 'armed', g.arm === 'torpedo'); }
      } else if (arm === 'helo') { if (u.helo) this.wing(b, foot, u, u.helo); } else if (arm === 'gun') text(foot, u.gunAt ? 'Cease fire' : 'Ready');
      else {
        const next = arm === 'missile' ? g.salvo(u) : 0; b.querySelectorAll('rect').forEach((n, i) => { flag(n, 'empty', i >= left); flag(n, 'next', i < left && i >= left - next); });
        text(foot, left ? `${left} left` : 'Empty'); if (arm === 'missile') text($(b, '[data-salvo]'), String(next));
      }
    }
    for (const b of /** @type {NodeListOf<HTMLElement>} */ (c.querySelectorAll('[data-mode]'))) flag(b, 'on', b.dataset.mode === g.mode);
    if (s.sams) { c.querySelectorAll('.guard rect').forEach((n, i) => flag(n, 'empty', i >= u.sams)); text($(c, '[data-sams]'), u.sams === 1 ? '1 rocket' : `${u.sams || 'No'} rockets`); c.querySelectorAll('.turrets path').forEach((n, i) => flag(n, 'firing', u.turrets[i])); const at = ['hold', 'defend'].indexOf(u.posture); /** @type {HTMLElement} */ ($(c, '.posture .lever')).style.transform = `translateX(calc(${at * 100}% + ${at * 4}px))`; c.querySelectorAll('[data-posture]').forEach((b, i) => flag(b, 'on', i === at)); }
    if (s.sub) { c.querySelectorAll('.stock path').forEach((n, i) => flag(n, 'empty', i >= u.torpedoes)); text($(c, '[data-stock]'), u.torpedoes ? `${u.torpedoes} on board` : 'Empty'); }
    if (s.radar) flag($(c, '[data-radar]'), 'on', u.radar);
    if (u.tow) { const t = /** @type {HTMLElement} */ ($(c, '[data-tow]')), out = `${Math.round(u.tow.out * 100)}%`; flag(t, 'on', u.tow.on); if (t.style.getPropertyValue('--out') !== out) t.style.setProperty('--out', out); }
    const ping = /** @type {HTMLButtonElement} */ ($(c, '[data-ping]')); ping.disabled = u.pingIn > 0; $(ping, '.cool').setAttribute('stroke-dasharray', `${Math.round((u.pingIn / PING.cooldown) * 100)} 100`); text($(ping, '[data-ping-note]'), u.pingIn > 0 ? `${Math.ceil(u.pingIn)} s` : 'F');
  }

  /** The helicopter's tile: fuel fills the silhouette, torpedoes hang under it. @param {Element} b @param {Element} foot @param {UnitView} u @param {NonNullable<UnitView['helo']>} h */
  wing(b, foot, u, h) {
    const o = h.id === null ? undefined : this.game.session.weapons.find((w) => w.id === h.id), wrap = /** @type {HTMLElement} */ (b.parentElement), out = h.state === 'out';
    text(foot, h.state === 'lost' ? 'Lost' : h.state === 'deck' ? `Ready in ${Math.ceil(h.wait)} s` : out ? SORTIE[o?.state ?? 'go'] ?? '' : h.loaded ? 'Ready' : 'Unarmed'); text($(b, '[data-slung]'), h.state === 'lost' ? '' : `${h.stock} left`);
    flag(wrap, 'lost', h.state === 'lost'); flag(wrap, 'low', out && h.fuel < 0.25); $(b, '[data-fuel]').setAttribute('width', String(Math.round(10 + clamp(h.fuel, 0, 1) * 98))); b.querySelectorAll('.slung').forEach((n, i) => flag(n, 'empty', i >= h.loaded));
    const [attack, back] = /** @type {NodeListOf<HTMLButtonElement>} */ (wrap.querySelectorAll('.hands button')), on = u.crew.helo.on; flag(attack, 'on', on); if (attack.ariaPressed !== String(on)) attack.ariaPressed = String(on);
    attack.disabled = h.state === 'lost'; back.disabled = !out || o?.state === 'home' || o?.state === 'land';
  }

  /** @param {Objective[]} list */
  goals(list) {
    const k = JSON.stringify(list.map((o) => [o.text, o.state]));
    if (k !== this.goalKey) { this.goalKey = k; $(this.orders, 'ul').innerHTML = list.map((o, i) => `<li class="${o.state}">${ICON[o.state]}<span>${o.zone ? `<button data-look="${i}">${o.text}</button>` : o.text}${o.left === undefined ? '' : `<b class="num" data-left="${i}"></b>`}</span></li>`).join(''); }
    for (const b of /** @type {NodeListOf<HTMLElement>} */ (this.orders.querySelectorAll('[data-left]'))) { const n = list[Number(b.dataset.left)].left ?? 0; text(b, `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')} left`); flag(b, 'soon', n < 180); }
  }

  /** @param {'win' | 'lose'} result @param {number} time @param {UnitView[]} units @param {Objective[]} goals */
  finish(result, time, units, goals) {
    const m = this.game.session.welcome?.mission; if (!m) return;
    const n = units.length, all = this.bays.length, min = Math.max(1, Math.round(time / 60)), solo = this.game.session.welcome?.canPause, next = solo && result === 'win' ? after(m.id) : undefined;
    if (solo && result === 'win') win(m.id, time);
    text($(this.end, 'h2'), m.ends[result].title); text($(this.end, '[data-a]'), m.ends[result].text);
    const home = !n ? '' : all === 1 ? `${units[0].name} is coming home.` : n === all ? `${all === 2 ? 'Both' : `All ${all}`} vessels are coming home.` : `${n} of ${all} vessels ${n === 1 ? 'is' : 'are'} coming home.`;
    text($(this.end, '[data-b]'), result === 'win' ? `It took ${min} minute${min > 1 ? 's' : ''}. ${home}` : `You held out for ${min} minute${min > 1 ? 's' : ''}.`);
    $(this.end, 'ul').innerHTML = goals.map((o) => `<li class="${o.state}">${ICON[o.state]}<span>${o.text}</span></li>`).join('');
    const go = /** @type {HTMLElement} */ ($(this.end, '[data-next]')); if (next) { go.dataset.next = next.id; text(go, `Next: ${next.title}`); } else go.remove();
    const again = $(this.end, '[data-again]'); flag(again, 'alt', !!next); text(again, result === 'win' ? 'Play again' : 'Try again');
    this.end.classList.add('open');
  }
}

/** The campaign on the title screen. Every mission shows the vessels you get, all drawn to the same scale. @param {Mission[]} missions @param {string} pick */
function chart(missions, pick) {
  const won = victories();
  return el(`<div class="missions" role="group" aria-label="Missions"><div>${missions.map((m, i) => `<button data-mission="${m.id}" class="${m.id === pick ? 'on' : ''}" aria-pressed="${m.id === pick}"><span class="cap"><span>${m.title}</span><span class="key">${won[m.id] ? `Won in ${won[m.id]} min` : i + 1}</span></span>
    <span class="fleet">${m.units.blue.map((u, k) => `<span style="width:${Math.round(UNITS[u.cls].length * 0.56)}px" title="${UNITS[u.cls].label}">${profile(u.cls, `${m.id}${k}`)}</span>`).join('')}</span></button>`).join('')}</div></div>`);
}
