import { clearWater } from './clear-water.js';
import { skirmish } from './skirmish.js';
/** @import { MapSpec, Side, Station, UnitClass, Vec2 } from '../../shared/types.js' */
/** @import { World } from '../world.js' */

/**
 * @typedef {{ cls: UnitClass, name: string, x: number, z: number, h: number, depth?: number, patrol?: Vec2[], crew?: Partial<Record<Station, number>> }} Spawn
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
 * @property {Record<Side, Goal[]>} goals
 */

/** @type {Mission[]} Campaign order. */
export const campaign = [clearWater];
/** @type {Record<string, Mission>} */
export const missions = Object.fromEntries([...campaign, skirmish].map((m) => [m.id, m]));
