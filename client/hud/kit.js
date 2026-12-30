import { CREW, km } from '../../shared/config.js';
/** @import { Station, TorpedoMode } from '../../shared/types.js' */

/** Pieces that the console and the phone layout are both built from. */

/** @param {string} html @returns {HTMLElement} */
export function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return /** @type {HTMLElement} */ (t.content.firstElementChild); }
/** @template {Element} T @param {ParentNode} root @param {string} sel @returns {T} */
export const $ = (root, sel) => { const n = root.querySelector(sel); if (!n) throw new Error(`Missing ${sel}`); return /** @type {T} */ (n); };
/** @param {Element} n @param {string} s writes only on change, so the DOM stays quiet */
export const text = (n, s) => { if (n.textContent !== s) n.textContent = s; };
/** @param {Element} n @param {string} cls @param {boolean} on */
export const flag = (n, cls, on) => { if (n.classList.contains(cls) !== on) n.classList.toggle(cls, on); };

export const ICON = {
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
export const STATIONS = [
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
export const MODE = { direct: 'Direct', search: 'Search', wait: 'Wait' };
export const PATTERN = { snake: 'Snaking', circle: 'Circling', spiral: 'Spiralling' };

/** Rack of square cells, filled while loaded. @param {number} n @param {number} per @param {number} s */
export const rack = (n, per, s) => { const rows = Math.ceil(n / per), g = 3; return `<svg class="vls art" width="${per * (s + g)}" height="${rows * (s + g)}">${Array.from({ length: n }, (_, i) => `<rect x="${(i % per) * (s + g)}" y="${Math.floor(i / per) * (s + g)}" width="${s}" height="${s}"/>`).join('')}</svg>`; };
