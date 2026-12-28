import { dist, TAU } from '../shared/math.js';
import { MAST, SIGHT_STEP } from '../shared/terrain.js';
/** @import { Vec2 } from '../shared/types.js' */
/** @import { Terrain } from '../shared/terrain.js' */

/**
 * @typedef {object} RadarView
 * @property {Vec2[][]} rims     Parts of the outer edge that radar reaches.
 * @property {Vec2[][]} shadows  Outlines of the sea behind islands that it can't see.
 */

const RAYS = 240, SPLITS = 5;

/**
 * What a radar sees over the islands around it. Uses the same steps and heights as the server's own check.
 * @param {Terrain} terrain @param {Vec2} from @param {number} range @returns {RadarView}
 */
export function radarView(terrain, from, range) {
  /** Distance at which the sea behind the first blocking land begins. Infinity if nothing is in the way. @param {number} a */
  const cast = (a) => {
    const cx = Math.cos(a), cz = Math.sin(a); let hit = false, last = 0, sea = 0;
    for (let d = SIGHT_STEP; d < range; d += SIGHT_STEP) {
      const y = terrain.height(from.x + cx * d, from.z + cz * d);
      // Two wet points in a row, so a pond doesn't count as sea.
      if (hit && y < 0) { if (sea) return { a, d: sea }; sea = d - SIGHT_STEP * (y / (y - last)); } else sea = 0;
      hit ||= y > MAST; last = y;
    }
    return { a, d: hit ? sea || range : Infinity };
  };
  // Looks closer where a shadow begins or jumps from one island to the next, so its edges are sharp.
  /** @type {{ a: number, d: number }[]} */
  let rays = []; let p = cast(0);
  for (let i = 1; i <= RAYS; i++) {
    const q = cast((i / RAYS) * TAU); rays.push(p);
    if (p.d !== q.d && !(Math.abs(p.d - q.d) < 300)) {
      let lo = p, hi = q; for (let k = 0; k < SPLITS; k++) { const m = cast((lo.a + hi.a) / 2); if (Math.abs(m.d - p.d) < 300 || m.d === p.d) lo = m; else hi = m; }
      rays.push(lo, hi);
    }
    p = q;
  }
  rays.push(p);
  // Starts at an edge, so no shadow is cut in two where the circle closes.
  const edge = rays.findIndex((r, i) => i > 0 && r.d < Infinity !== rays[i - 1].d < Infinity); if (edge > 0) rays = [...rays.slice(edge), ...rays.slice(0, edge)];

  const at = (/** @type {number} */ a, /** @type {number} */ d) => ({ x: from.x + Math.cos(a) * d, z: from.z + Math.sin(a) * d });
  /** @type {RadarView} */
  const view = { rims: [], shadows: [] };
  for (let i = 0; i < rays.length;) {
    const dark = rays[i].d < Infinity; let j = i; while (j < rays.length && rays[j].d < Infinity === dark) j++;
    const run = rays.slice(i, j), rim = run.map((r) => at(r.a, range));
    if (!dark) view.rims.push(rim); else if (run.some((r) => r.d < range)) view.shadows.push([...run.map((r) => at(r.a, r.d)), ...rim.reverse()]);
    i = j;
  }
  return view;
}

/** Keeps the last view of each ship until it has moved a little, because looking around takes a few milliseconds. */
export class RadarCache {
  /** @param {Terrain} terrain */
  constructor(terrain) { this.terrain = terrain; /** @type {Map<string, { from: Vec2, range: number, view: RadarView }>} */ this.views = new Map(); }
  /** @param {string} id @param {Vec2} from @param {number} range */
  get(id, from, range) {
    const old = this.views.get(id); if (old && old.range === range && dist(old.from, from) < 40) return old.view;
    const view = radarView(this.terrain, from, range); this.views.set(id, { from: { x: from.x, z: from.z }, range, view }); return view;
  }
}
