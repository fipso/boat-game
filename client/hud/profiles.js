/** @import { ShipClass } from '../../shared/types.js' */

/** Side profiles, bow to the right, drawn on a 160 by 36 grid. They double as the damage gauge. @type {Record<ShipClass, string>} */
export const PROFILES = {
  destroyer: 'M4 33L2 24H36V19H40V16H44V19H50V13H53V10H62V13H65V18H70V11H73V8H82V11H85V13H88V8H90V3H90.6V0H91.4V3H92.4V8H95V11H104L108 16V19H113V17H117V21H121L122 18H128L129 20H139V21H129L130 23H136L158 17L150 33Z',
  frigate: 'M6 33L4 24H34V17H38V14H42V17H56V13H60V10H68V13H74L80 8L82 3H83V0H84V3H86L89 8L96 13H100L108 21H114V20H120L121 18H126L127 20H136V21H127L128 23H134L154 18L146 33Z',
  attackSub: 'M2 20H8L10 12H15L18 17C30 13 44 12 54 12H92L95 4H98V0H99V4H101V1H102V4H110L113 12H132C148 12 157 16 157 22C157 28 148 32 132 32H54C40 32 24 29 14 26L11 33H7L6 25H2Z',
  corvette: 'M14 33L12 25H36V21H46V25H52L56 17L70 21V24H76L80 16H84V11H86V5H87V1H88V5H89L91 11H96L104 18V22H110L111 20H116L117 21H124V22H117L118 24H126L146 18L138 33Z',
  dieselSub: 'M10 21H17L19 13H24L27 18C36 15 46 14 56 14H84L87 6H90V2H91V6H100L102 14H120C134 14 142 17 142 22C142 28 134 31 120 31H56C46 31 34 29 25 26L22 32H18L16 25H10Z',
  freighter: 'M5 33L3 21H7V8H9V5H15V8H18V4H20V1H21V4H28V8H30V21H35V12H48V9H61V21H63V6H65V9L74 14V9H88V12H101V21H103V6H105V9L113 14V11H126V14H135V21H141L142 9H143V20L157 16L150 33Z',
};

/** The helicopter from the side with its two torpedoes, filled as far as its fuel goes. @param {string} id unique per page */
export function helicopter(id) {
  const body = 'M9 4H15L25 17L55 14L60 10H64L66 8H78L80 10H85L89 14H94C99 16 104 21 108 25C109 28 106 30 101 30.500H62L52 27L25 22.500L16 21.500L13 14Z';
  return `<svg class="craft art" width="130" height="40" viewBox="0 0 130 40" aria-hidden="true"><defs><clipPath id="${id}"><rect x="0" y="0" width="108" height="40" data-fuel></rect></clipPath></defs>
    <path class="tank" d="${body}"/><path d="${body}" clip-path="url(#${id})"/><path d="M21 3.500H123V5H75.500V8H68.500V5H21Z"/>${[42, 72].map((x) => `<path class="slung" transform="translate(${x} 33)" d="M0 .5l3 1.500h17q5 0 5 1.500t-5 1.500h-17l-3 1.500z"/>`).join('')}</svg>`;
}

/** @param {ShipClass} cls @param {string} id unique per page */
export function profile(cls, id) {
  return `<svg class="profile" viewBox="0 0 160 36" aria-hidden="true"><defs><clipPath id="${id}"><rect x="0" y="0" width="160" height="36" data-hp></rect></clipPath></defs>
    <path class="lost" d="${PROFILES[cls]}"></path><path class="hull" d="${PROFILES[cls]}" clip-path="url(#${id})"></path></svg>`;
}
