import { clearWater } from './clear-water.js';
import { skirmish } from './skirmish.js';
/** @import { FortClass, MapSpec, Side, ShipClass, Station, Vec2 } from '../../shared/types.js' */
/** @import { World } from '../world.js' */

/**
 * @typedef {{ cls: ShipClass, name: string, x: number, z: number, h: number, depth?: number, patrol?: Vec2[], crew?: Partial<Record<Station, number>> }} Spawn
 *
 * A fort needs level ground with a view of the sea: no more than 9 m between the highest and the lowest point within 42 m.
 * A torpedo battery also has to stand less than 450 m from deep water.
 * @typedef {{ cls: FortClass, name: string, x: number, z: number, h: number }} FortSpawn
 *
 * @typedef {object} Goal
 * @property {string} text
 * @property {(w: World) => 'open' | 'done' | 'failed'} check
 * @property {boolean} [optional]  Tracked, but the side can win without it.
 *
 * @typedef {object} Mission
 * @property {string} id
 * @property {string} title
 * @property {string} brief
 * @property {MapSpec} map
 * @property {Record<Side, Spawn[]>} units
 * @property {Partial<Record<Side, FortSpawn[]>>} [forts]  Camps on the islands.
 * @property {Record<Side, Goal[]>} goals
 */

/** @type {Mission[]} Campaign order. */
export const campaign = [clearWater];
/** @type {Record<string, Mission>} */
export const missions = Object.fromEntries([...campaign, skirmish].map((m) => [m.id, m]));
