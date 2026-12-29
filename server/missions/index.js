import { clearWater } from './clear-water.js';
import { longWayHome } from './long-way-home.js';
import { looseLines } from './loose-lines.js';
import { shortSupply } from './short-supply.js';
import { skirmish } from './skirmish.js';
import { stoneTeeth } from './stone-teeth.js';
/** @import { Ending, FortClass, MapSpec, Side, ShipClass, Station, Vec2, Zone } from '../../shared/types.js' */
/** @import { World } from '../world.js' */

/**
 * @typedef {object} Spawn
 * @property {ShipClass} cls
 * @property {string} name
 * @property {number} x
 * @property {number} z
 * @property {number} h
 * @property {number} [depth]
 * @property {Partial<Record<Station, number>>} [crew]
 * @property {number} [hull]    Share of the hull it starts with, 1 when left out. Below 0.35 it only makes 60% of its speed.
 * @property {Partial<Record<'missiles' | 'sams' | 'torpedoes' | 'buoys' | 'lightTorpedoes', number>>} [stock]  What is on board, when that is not a full load. The light torpedoes are the helicopter's.
 * @property {boolean} [radar]  Whether the radar is on at the start. The player's is, unless the mission says otherwise.
 *
 * What the computer does with it while there is nobody to fight:
 * @property {Vec2[]} [patrol]  Sails from point to point, round and round.
 * @property {Vec2[]} [route]   A merchant: sails there once, fights nobody and is out of reach at the end.
 * @property {{ ahead: number, side: number }} [escort]  Weaves in front of the merchants, up to `side` metres to either hand, and hunts whatever fires at them.
 *
 * A fort needs level ground with a view of the sea: no more than 9 m between the highest and the lowest point within 42 m.
 * A torpedo battery also has to stand less than 450 m from deep water.
 * @typedef {{ cls: FortClass, name: string, x: number, z: number, h: number }} FortSpawn
 *
 * @typedef {object} Goal
 * @property {string} text
 * @property {(w: World) => 'open' | 'done' | 'failed'} check
 * @property {boolean} [optional]  Tracked, but the side can win or lose without it. Any other goal that fails loses the mission.
 * @property {boolean} [keep]      Holds until it fails, so whatever is still open at the end was done.
 * @property {Zone} [zone]         Drawn on the chart.
 * @property {number} [limit]      Seconds of game time it has to be done in, shown as a countdown.
 *
 * @typedef {object} Mission
 * @property {string} id
 * @property {string} title
 * @property {string} brief
 * @property {Record<'win' | 'lose', Ending>} ends
 * @property {MapSpec} map
 * @property {Record<Side, Spawn[]>} units
 * @property {Partial<Record<Side, FortSpawn[]>>} [forts]  Camps on the islands.
 * @property {Record<Side, Goal[]>} goals
 */

/** @type {Mission[]} Campaign order. */
export const campaign = [looseLines, clearWater, stoneTeeth, shortSupply, longWayHome];
/** @type {Record<string, Mission>} */
export const missions = Object.fromEntries([...campaign, skirmish].map((m) => [m.id, m]));
