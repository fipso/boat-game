import * as THREE from 'three';
import { angleDiff, clamp, smoothstep } from '../../shared/math.js';
import { FOAM, SPRAY } from './fx.js';
import { airframe, HUB, rotor, slung, sonde } from './parts.js';
/** @import { WeaponView } from '../../shared/types.js' */
/** @import { Fx } from './fx.js' */

/**
 * @typedef {object} Craft
 * @property {THREE.Group} root
 * @property {THREE.Mesh} blades
 * @property {THREE.Mesh} disc      Blur of the turning blades.
 * @property {THREE.Mesh[]} fish
 * @property {THREE.Mesh} cable     From the winch to the sea.
 * @property {THREE.Group} deep     The rest of the cable and the sonar, in the underwater picture.
 * @property {number} h
 * @property {number} v
 * @property {number} roll
 * @property {number} pitch
 * @property {number} wash
 * @property {boolean} used
 */

/** Helicopters in the air. The one on deck belongs to its ship, see ships.js. */
export class Helos {
  /** @param {THREE.Material} hull @param {THREE.Material} wet @param {THREE.Scene} under @param {Fx} fx */
  constructor(hull, wet, under, fx) {
    this.hull = hull; this.wet = wet; this.under = under; this.fx = fx; this.group = new THREE.Group();
    this.geo = { body: airframe(), rotor: rotor(), port: slung(-1), star: slung(1), disc: new THREE.CircleGeometry(7.1, 40).rotateX(-Math.PI / 2), cable: new THREE.CylinderGeometry(1, 1, 1, 6).translate(0, -0.5, 0), sonde: sonde() };
    const line = new THREE.BufferAttribute(new Float32Array(this.geo.cable.attributes.position.count * 3).fill(0.75), 3); this.wire = this.geo.cable.clone(); this.wire.setAttribute('color', line);
    this.blur = new THREE.MeshBasicMaterial({ color: 0x1a242b, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }); this.steel = new THREE.MeshBasicMaterial({ color: 0x26333c });
    /** @type {Map<number, Craft>} */
    this.crafts = new Map();
  }

  /** @returns {Craft} */
  make() {
    const mesh = (/** @type {THREE.BufferGeometry} */ g, m = this.hull) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = m === this.hull; return o; };
    const root = new THREE.Group(), blades = mesh(this.geo.rotor), disc = mesh(this.geo.disc, this.blur), fish = [mesh(this.geo.star), mesh(this.geo.port)], cable = mesh(this.geo.cable, this.steel), deep = new THREE.Group();
    root.rotation.order = 'YXZ'; blades.position.set(...HUB); disc.position.set(HUB[0], HUB[1] + 0.06, HUB[2]); disc.renderOrder = 5; root.add(mesh(this.geo.body), blades, disc, ...fish);
    deep.add(mesh(this.wire, this.wet), mesh(this.geo.sonde, this.wet)); this.group.add(root, cable); this.under.add(deep);
    return { root, blades, disc, fish, cable, deep, h: 0, v: 0, roll: 0, pitch: 0, wash: 0, used: true };
  }

  /** @param {WeaponView[]} weapons @param {number} dt game seconds @param {number} H metres on the screen */
  sync(weapons, dt, H) {
    for (const c of this.crafts.values()) c.used = false;
    const size = clamp(H / 520, 1, 3.2), t = this.fx.time;
    for (const w of weapons) {
      if (w.kind !== 'helo' || w.err) continue;
      let c = this.crafts.get(w.id); if (!c) { c = this.make(); c.h = w.h; c.v = w.v ?? 0; this.crafts.set(w.id, c); }
      c.used = true; const v = w.v ?? 0, hang = w.dome ?? 0;
      if (dt > 0) {
        // It leans into its turns, puts its nose down to gain speed and lifts it to brake.
        const k = 1 - Math.exp(-dt * 3); c.roll += (clamp((angleDiff(c.h, w.h) / dt) * v * 0.004, -0.5, 0.5) - c.roll) * k; c.pitch += (clamp(-(v - c.v) / dt * 0.011 - v * 0.0011, -0.36, 0.3) - c.pitch) * k; c.h = w.h; c.v = v;
      }
      const sway = Math.sin(t * 1.1 + w.id) * 0.02; c.root.position.set(w.x, w.y + (w.y > 12 ? Math.sin(t * 0.8 + w.id) * 0.4 : 0), w.z); c.root.rotation.set(c.roll + sway, -w.h, c.pitch); c.root.scale.setScalar(size);
      c.blades.rotation.y = t * 31; c.fish.forEach((m, i) => { m.visible = (w.fish ?? 0) > i; });
      const thick = Math.max(0.05, H * 0.00045); c.cable.visible = c.deep.visible = hang > 0;
      if (hang > 0) {
        c.cable.position.set(w.x, w.y + 1, w.z); c.cable.scale.set(thick, w.y + 1, thick);
        c.deep.position.set(w.x, 0, w.z); c.deep.children[0].scale.set(thick * 1.5, hang, thick * 1.5); c.deep.children[1].position.y = -hang; c.deep.children[1].scale.setScalar(clamp(H / 260, 1.6, 7));
      }
      // The rotor beats the sea white when it hovers low.
      const low = hang > 0 || w.state === 'dip' ? 1 - smoothstep(20, 40, w.y) : 0; c.wash += dt * low;
      if (c.wash > 0.09) {
        c.wash = 0; const a = Math.random() * 6.283, r = 5 + Math.random() * 11, x = w.x + Math.cos(a) * r, z = w.z + Math.sin(a) * r;
        this.fx.mark(FOAM, x, z, 1.6, 2.5, 8 + Math.random() * 5, 0.42 * low);
        this.fx.puff(SPRAY, x, 0.4, z, [Math.cos(a) * 13, 4 + Math.random() * 3, Math.sin(a) * 13], 0.8, 0.8, 2.4, [1, 1, 1, 0.4 * low]);
      }
    }
    for (const [id, c] of this.crafts) if (!c.used) { this.group.remove(c.root, c.cable); this.under.remove(c.deep); this.crafts.delete(id); }
  }
}
