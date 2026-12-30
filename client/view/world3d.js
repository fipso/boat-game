import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FIX_ERROR, isFort, UNITS } from '../../shared/config.js';
import { angleDiff, clamp, lerp, smoothstep } from '../../shared/math.js';
import { Forts } from './forts.js';
import { FIRE, FOAM, Fx, GLOW, RING, SHADE, SMOKE } from './fx.js';
import { HASH, SUN } from './glsl.js';
import { Helos } from './helos.js';
import { createIslands } from './islands.js';
import { buoyGeometry, missileGeometry, torpedoGeometry } from './models.js';
import { chute } from './parts.js';
import { hullMaterial } from './plating.js';
import { model } from './ships.js';
import { Wake } from './wakes.js';
import { bakeHeights, createCaustics, createWater } from './water.js';
/** @import { ContactView, FortView, GameEvent, ShipClass, UnitView, Vec2, WeaponView } from '../../shared/types.js' */
/** @import { Terrain } from '../../shared/terrain.js' */
/** @import { Model, Mount } from './ships.js' */

/**
 * @typedef {object} Vessel
 * @property {ShipClass} cls
 * @property {THREE.Group} root
 * @property {Model} model
 * @property {THREE.Mesh | null} small  Rails, people and fittings, drawn only close up.
 * @property {{ mesh: THREE.Mesh, on: Mount, aim: number, aimTo: number, busy: number }[]} mounts  Guns, turrets and radars. Aims are relative to the hull except `aimTo`, `busy` counts down to rest.
 * @property {THREE.Mesh | null} under
 * @property {Wake} wake
 * @property {number} h
 * @property {number} roll
 * @property {number} smoke
 * @property {number} sinking       Seconds since it was lost, 0 while afloat.
 * @property {number} depth
 * @property {boolean} used
 */

const FOV = 26;
/** Metres that fit the screen height at the closest zoom, and metres per pixel below which small fittings are drawn. */
export const MIN_VIEW = 45, SMALL = 0.36;
/** From the first height down to the second the camera starts to sail along with a vessel of yours. */
const RIDE = [900, 450];

/** Everything drawn in 3D: camera, sea, vessels, effects and the film look. */
export class World3D {
  /** @param {HTMLCanvasElement} canvas @param {Terrain} terrain */
  constructor(canvas, terrain) {
    this.terrain = terrain;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.autoClear = false;
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 1, 1e5); this.camera.up.set(0, 0, -1);
    this.scene = new THREE.Scene(); this.under = new THREE.Scene();
    this.width = 1; this.height = 1; this.dpr = 1;

    /** Where the camera looks and how many world metres fit the screen height. */
    this.cam = { x: 0, z: 0, H: 900 };
    this.goal = { x: 0, z: 0, H: 900 };
    /** @type {{ sx: number, sy: number, x: number, z: number } | null} */
    this.anchor = null;
    /** Sea under the cursor while the view is being dragged. @type {Vec2 | null} */
    this.grab = null;
    /** Vessel the camera sails with. @type {{ key: string, x: number, z: number, depth: number, lean: number } | null} */
    this.riding = null;
    this.shake = 0; this.alarm = 0;

    const sun = new THREE.DirectionalLight(0xfff4e2, 2.9); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.6;
    this.sun = sun; this.scene.add(sun, sun.target, new THREE.HemisphereLight(0xe3f4ff, 0x3f9fb8, 1.75));

    const heights = bakeHeights(terrain);
    this.water = createWater(heights, terrain.size); this.scene.add(this.water.mesh);
    this.caustics = createCaustics(); this.water.uniforms.tCaustic.value = this.caustics.texture;
    this.shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ color: 0x04283f, opacity: 0.42, depthWrite: false }));
    this.shadowPlane.receiveShadow = true; this.shadowPlane.position.y = 0.25; this.shadowPlane.renderOrder = 1; this.shadowPlane.frustumCulled = false; this.scene.add(this.shadowPlane);
    this.islands = createIslands(terrain, heights); this.scene.add(this.islands.group);
    this.fx = new Fx(); this.scene.add(this.fx.group);

    this.hullMaterial = hullMaterial();
    this.forts = new Forts(this.hullMaterial, terrain, this.fx, this.islands.flatten); this.scene.add(this.forts.group);
    this.underMaterial = new THREE.ShaderMaterial({
      vertexShader: 'varying vec3 vC,vW,vN; attribute vec3 color; void main(){ vC=color; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vN=mat3(modelMatrix)*normal; gl_Position=projectionMatrix*viewMatrix*w; }',
      fragmentShader: `varying vec3 vC,vW,vN; void main(){ float d=max(-vW.y,0.), l=.58+.8*max(dot(normalize(vN),normalize(vec3(${SUN.join(',')}))),0.); vec3 c=pow(vC,vec3(.4545))*l; c=mix(vec3(.012,.165,.29),c*vec3(.72,.95,1.),exp(-d/52.)); float a=exp(-d/200.); gl_FragColor=vec4(c*a,a); }`,
    });
    this.underTarget = new THREE.WebGLRenderTarget(4, 4, { samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.water.uniforms.tUnder.value = this.underTarget.texture; this.underEmpty = false;

    /** @type {Map<string, Vessel>} */
    this.vessels = new Map();
    /** @type {Map<number, { mesh: THREE.Mesh, wake: Wake | null, last: Vec2 & { y: number }, off: Vec2, used: boolean, wet: boolean }>} */
    this.ordnance = new Map();
    this.geo = { torpedo: torpedoGeometry(), missile: missileGeometry(), buoy: buoyGeometry(), chute: chute() };
    this.helos = new Helos(this.hullMaterial, this.underMaterial, this.under, this.fx); this.scene.add(this.helos.group);
    /** @type {{ x: number, y: number, z: number, tx: number, ty: number, tz: number, t: number, T: number, arc: number, len: number, wide: number, color: THREE.Color }[]} */
    this.streaks = [];
    this.streakMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ toneMapped: false }), 400);
    this.streakMesh.setColorAt(0, new THREE.Color(1, 1, 1)); this.streakMesh.frustumCulled = false; this.streakMesh.renderOrder = 7; this.scene.add(this.streakMesh);

    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.34, 0.5, 1.02); this.composer.addPass(this.bloom);
    this.film = new ShaderPass(new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, uT: { value: 0 }, uGrain: { value: 0.15 }, uCell: { value: 1 }, uAlarm: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: /* glsl */ `
        precision highp float; precision highp int; varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uT,uGrain,uCell,uAlarm; uniform vec2 uRes; ${HASH}
        void main(){
          vec3 c=texture2D(tDiffuse,vUv).rgb; c=c/(1.+max(max(c.r,max(c.g,c.b))-1.,0.)); // only highlights are compressed
          c=mix(c*12.92,1.055*pow(max(c,0.),vec3(1./2.4))-.055,step(.0031308,c));
          vec2 v=vUv-.5; float g=uGrain+uAlarm*.5; c*=1.-dot(v,v)*.30*(.5+g);
          vec2 q=floor(gl_FragCoord.xy/uCell); float f=floor(uT*20.), n=h21(q+f*vec2(37.,91.))+h21(q.yx+f*vec2(53.,17.))-1., l=dot(c,vec3(.3,.6,.1));
          c=mix(c,vec3(l),g*.16)+n*g*.17*(1.-.45*l);
          gl_FragColor=vec4(c,1.);
        }`,
    }));
    this.composer.addPass(this.film);
    this.ray = new THREE.Raycaster(); this.v = new THREE.Vector3(); this.clock = 0;
  }

  /** @param {number} w @param {number} h @param {number} dpr */
  resize(w, h, dpr) {
    this.width = w; this.height = h; this.dpr = dpr;
    this.renderer.setPixelRatio(dpr); this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(dpr); this.composer.setSize(w, h);
    const u = dpr > 1.3 ? dpr / 2 : dpr; this.underTarget.setSize(Math.round(w * u), Math.round(h * u)); this.underEmpty = false; // seen through ripples, so half is plenty on dense screens
    this.bloom.setSize((w * dpr) / 2, (h * dpr) / 2);
    this.water.uniforms.uRes.value.set(w * dpr, h * dpr);
    this.camera.aspect = w / h; this.placeCamera();
  }

  // ---- camera

  get maxView() { return this.terrain.size * 1.26; }

  /** @param {number} factor @param {number} sx @param {number} sy */
  zoomAt(factor, sx, sy) {
    this.goal.H = clamp(this.goal.H * factor, MIN_VIEW, this.maxView);
    const g = this.ground(sx, sy); this.anchor = { sx, sy, x: g.x, z: g.z };
  }
  /** How far the camera leans back from straight down: flat over the chart, lowest next to a ship. @param {number} H */
  tilt(H) { const l = Math.log10(H); return lerp(0.56, 0.001, smoothstep(3.25, 4.05, l)) + 0.2 * (1 - smoothstep(1.75, 2.6, l)); }
  /** Point on the sea that covers something below it, which is where a deep submarine appears. @param {Vec2} at @param {number} depth @param {number} H @returns {Vec2} */
  above(at, depth, H) { return { x: at.x, z: at.z + Math.max(0, depth) * Math.tan(this.tilt(H)) }; }
  /** Centres a vessel. @param {UnitView} u @param {number} [H] */
  visit(u, H = this.goal.H) { const p = this.above(u, u.depth, H); this.lookAt(p.x, p.z, H); }
  /** Flies in until a vessel fills the screen. @param {UnitView} u */
  closeUp(u) { this.visit(u, clamp((UNITS[u.cls].length * 1.25) / Math.min(this.camera.aspect, 1.9), MIN_VIEW, 400)); }
  /** @param {number} x @param {number} z @param {number} [H] */
  lookAt(x, z, H) { this.anchor = null; this.goal.x = x; this.goal.z = z; if (H) this.goal.H = H; }
  /** Moves the sea with the cursor. @param {Vec2} from ground point grabbed @param {number} sx @param {number} sy */
  dragTo(from, sx, sy) { this.grab = from; const g = this.ground(sx, sy); this.anchor = null; this.cam.x = this.goal.x = this.cam.x + from.x - g.x; this.cam.z = this.goal.z = this.cam.z + from.z - g.z; this.placeCamera(); }

  /** Two fingers hold a place on the sea. It stays between them while they zoom. @param {Vec2} from @param {number} H @param {number} sx @param {number} sy */
  stretch(from, H, sx, sy) { this.cam.H = this.goal.H = clamp(H, MIN_VIEW, this.maxView); this.placeCamera(); this.dragTo(from, sx, sy); }

  /**
   * Close up, a ship at speed would leave the screen in seconds. So the camera sails with whichever
   * vessel of yours is nearest to the middle, and zooming or dragging works relative to it.
   */
  ride() {
    const g = this.goal, k = 1 - smoothstep(RIDE[1], RIDE[0], this.cam.H), was = this.riding, lean = Math.tan(this.tilt(this.cam.H)); this.riding = null; if (!k) return;
    let best = Infinity;
    for (const [key, v] of this.vessels) {
      if (key[0] !== 'u') continue;
      // The one it has is judged by where it was when the camera last moved, and gets a head start so two ships side by side don't take turns.
      const mine = was?.key === key, p = mine ? this.above(was, was.depth, this.cam.H) : this.above(v.root.position, v.depth, this.cam.H), d = Math.hypot(p.x - g.x, p.z - g.z) - (mine ? 40 : 0);
      if (d < best && d < g.H * 0.8 + UNITS[v.cls].length * 0.5) { best = d; this.riding = { key, x: v.root.position.x, z: v.root.position.z, depth: v.depth, lean }; }
    }
    const now = this.riding; if (!now || now.key !== was?.key) return;
    // A deep submarine also moves on the screen when it dives, and when zooming tilts the camera.
    const dx = (now.x - was.x) * k, dz = (now.z - was.z + now.depth * now.lean - was.depth * (this.anchor ? was.lean : now.lean)) * k;
    if (dx || dz) for (const o of new Set([this.cam, g, this.anchor, this.grab])) if (o) { o.x += dx; o.z += dz; }
  }

  /** @param {number} dt */
  moveCamera(dt) {
    this.ride();
    const c = this.cam, g = this.goal, k = 1 - Math.exp(-dt * 11), m = this.terrain.size / 2;
    c.H = Math.exp(lerp(Math.log(c.H), Math.log(g.H), k));
    if (this.anchor) {
      this.placeCamera(); const now = this.ground(this.anchor.sx, this.anchor.sy);
      c.x += this.anchor.x - now.x; c.z += this.anchor.z - now.z; g.x = c.x; g.z = c.z;
      if (Math.abs(c.H / g.H - 1) < 0.002) this.anchor = null;
    } else { c.x = lerp(c.x, g.x, k * 0.7); c.z = lerp(c.z, g.z, k * 0.7); }
    // Zoomed all the way out the whole map settles in the middle, a little high to clear the console.
    const far = smoothstep(0.5, 1, c.H / this.maxView), lim = m * (1 - far), low = c.H * 0.055 * far;
    c.x = clamp(c.x, -lim, lim); c.z = clamp(c.z, low - lim, low + lim); g.x = clamp(g.x, -lim, lim); g.z = clamp(g.z, low - lim, low + lim);
    this.placeCamera();
  }
  placeCamera() {
    const { x, z, H } = this.cam, tilt = this.tilt(H), d = H / 2 / Math.tan((FOV * Math.PI) / 360);
    const s = this.shake * H * 0.004, jx = (Math.random() - 0.5) * s, jz = (Math.random() - 0.5) * s;
    this.camera.position.set(x + jx, Math.cos(tilt) * d, z + Math.sin(tilt) * d + jz); this.camera.lookAt(x + jx, 0, z + jz);
    this.camera.near = d * 0.35; this.camera.far = d * 1.9 + 400; this.camera.updateProjectionMatrix(); this.camera.updateMatrixWorld();
  }
  /** Box around the sea on screen, grown by `m` metres on every side. @param {number} m */
  seen(m) {
    const p = [this.ground(0, 0), this.ground(this.width, 0), this.ground(0, this.height), this.ground(this.width, this.height)], xs = p.map((o) => o.x), zs = p.map((o) => o.z);
    return { x0: Math.min(...xs) - m, x1: Math.max(...xs) + m, z0: Math.min(...zs) - m, z1: Math.max(...zs) + m };
  }
  /** World to screen pixels. A point behind the camera lands far off the screen on the side where it is, not mirrored. @param {number} x @param {number} y @param {number} z */
  project(x, y, z) {
    this.v.set(x, y, z).applyMatrix4(this.camera.matrixWorldInverse); this.v.z = Math.min(this.v.z, -1); this.v.applyMatrix4(this.camera.projectionMatrix);
    return { x: (this.v.x * 0.5 + 0.5) * this.width, y: (-this.v.y * 0.5 + 0.5) * this.height };
  }
  /** How far in front of the camera a place on the sea lies. The view leans north, so this turns negative far to the south. @param {number} z */
  ahead(z) { return this.reach + (this.cam.z - z) * Math.sin(this.tilt(this.cam.H)); }
  /** Distance from the camera to the middle of the screen. */
  get reach() { return this.cam.H / 2 / Math.tan((FOV * Math.PI) / 360); }
  /** Screen pixels to sea level. @param {number} sx @param {number} sy @returns {Vec2} */
  ground(sx, sy) {
    this.v.set((sx / this.width) * 2 - 1, 1 - (sy / this.height) * 2, 0.5).unproject(this.camera).sub(this.camera.position);
    const t = -this.camera.position.y / this.v.y; return { x: this.camera.position.x + this.v.x * t, z: this.camera.position.z + this.v.z * t };
  }

  // ---- vessels

  /** @param {string} key @param {ShipClass} cls */
  vessel(key, cls) {
    let v = this.vessels.get(key);
    if (v && v.cls !== cls) { this.removeVessel(key); v = undefined; }
    if (v) return v;
    const m = model(cls), root = new THREE.Group(), body = new THREE.Mesh(m.body, this.hullMaterial);
    body.castShadow = body.receiveShadow = true; root.add(body); root.rotation.order = 'YXZ';
    const small = m.small ? new THREE.Mesh(m.small, this.hullMaterial) : null; if (small) { small.castShadow = small.receiveShadow = true; root.add(small); }
    const mounts = m.mounts.map((on) => { const mesh = new THREE.Mesh(on.geo, this.hullMaterial); mesh.position.set(...on.at); mesh.castShadow = mesh.receiveShadow = true; root.add(mesh); return { mesh, on, aim: on.rest, aimTo: 0, busy: 0 }; });
    let under = null;
    if (m.sub) { under = new THREE.Mesh(m.body, this.underMaterial); under.rotation.order = 'YXZ'; this.under.add(under); }
    const wake = new Wake(cls); this.scene.add(root, wake.mesh);
    /** @type {Vessel} */
    const made = { cls, model: m, root, small, mounts, under, wake, h: 0, roll: 0, smoke: 0, sinking: 0, depth: 0, used: true };
    this.vessels.set(key, made);
    return made;
  }
  /** @param {string} key */
  removeVessel(key) {
    const v = this.vessels.get(key); if (!v) return;
    this.scene.remove(v.root, v.wake.mesh); if (v.under) this.under.remove(v.under); v.wake.dispose(); this.vessels.delete(key);
  }

  /** @param {Vessel} v @param {number} x @param {number} z @param {number} h @param {number} speed @param {number} depth @param {number | null} hp @param {number} dt */
  pose(v, x, z, h, speed, depth, hp, dt) {
    const s = UNITS[v.cls], turn = dt > 0 ? angleDiff(v.h, h) / dt : 0, t = this.fx.time; v.h = h; v.used = true; v.depth = depth;
    v.roll += (clamp(turn * speed * 0.02, -0.13, 0.13) - v.roll) * Math.min(1, dt * 1.5);
    const calm = s.sub ? Math.max(0, 1 - depth / 20) * 0.4 : 1, y = s.sub ? -depth - v.model.sits : Math.sin(t * 0.9 + x * 0.01) * 0.25;
    for (const o of [v.root, v.under]) if (o) { o.position.set(x, y, z); o.rotation.set(v.roll * calm + Math.sin(t * 0.7 + z * 0.01) * 0.012 * calm, -h, Math.sin(t * 0.8 + x * 0.013) * 0.007 * calm + clamp(speed * 0.0002, 0, 0.012) * calm); }
    v.root.visible = depth < 14; if (v.under) v.under.visible = depth > 0.5;
    if (v.small) v.small.visible = this.cam.H < SMALL * this.height * this.dpr;
    for (const m of v.mounts) {
      if (m.on.kind === 'helo') continue;
      if (m.on.kind === 'radar') { m.mesh.rotation.y = -t * 1.3; continue; }
      const fast = m.on.kind === 'turret' ? 6 : 1.6; m.busy -= dt;
      m.aim += clamp(angleDiff(m.aim, m.busy > 0 ? m.aimTo - h : m.on.rest), -fast * dt, fast * dt); m.mesh.rotation.y = -m.aim;
    }
    v.wake.update(x, z, h, speed, t, s.sub ? Math.max(0, 1 - depth / 26) : 1);
    if (hp !== null && hp < 0.62 && depth < 5) {
      v.smoke += dt * (hp < 0.35 ? 11 : 6);
      while (v.smoke > 1) {
        v.smoke--; const a = (Math.random() - 0.5) * s.length * 0.3, g = 0.2 + Math.random() * 0.16;
        this.fx.puff(SMOKE, x + Math.cos(h) * a, 14, z + Math.sin(h) * a, [3, 13, 2], 5 + Math.random() * 3, 3, 17, [g, g, g + 0.02, 0.6]);
        if (hp < 0.35 && Math.random() < 0.6) this.fx.puff(FIRE, x + Math.cos(h) * a, 12, z + Math.sin(h) * a, [0, 9, 0], 0.7, 3.4, 6.5);
      }
    }
  }

  /**
   * @param {UnitView[]} units @param {FortView[]} forts @param {ContactView[]} contacts @param {WeaponView[]} weapons @param {number} time game time @param {number} dt game seconds since last frame
   */
  sync(units, forts, contacts, weapons, time, dt) {
    this.fx.update(time, this.cam.H * 0.0032);
    for (const v of this.vessels.values()) v.used = v.sinking > 0;
    const park = (/** @type {Vessel} */ v, /** @type {boolean} */ on) => { for (const m of v.mounts) if (m.on.kind === 'helo') m.mesh.visible = on; return v; };
    for (const u of units) this.pose(park(this.vessel(`u${u.id}`, u.cls), u.helo?.state === 'ready' || u.helo?.state === 'deck'), u.x, u.z, u.h, u.v, u.depth, u.hp, dt);
    for (const c of contacts) if (c.cls && !isFort(c.cls) && c.err <= FIX_ERROR + 15) this.pose(park(this.vessel(c.id, c.cls), !c.away), c.x, c.z, c.h, c.v, c.depth, c.hp, dt);
    for (const [key, v] of this.vessels) {
      if (v.sinking > 0) {
        v.sinking += dt; const s = v.sinking, o = v.root; o.position.y = -(s ** 1.7) * 0.32; o.rotation.z = Math.min(0.32, s * 0.02); o.rotation.x = v.roll + s * 0.024;
        v.wake.uniforms.uT.value = time;
        if (v.under) { v.under.position.y -= dt * 9; v.under.rotation.z -= dt * 0.02; }
        if (Math.random() < dt * 5) { const a = (Math.random() - 0.5) * 70; this.fx.mark(FOAM, o.position.x + a, o.position.z + (Math.random() - 0.5) * 30, 12, 8, 26, 0.7); }
        if (s > 24) this.removeVessel(key);
      } else if (!v.used) this.removeVessel(key);
    }
    this.forts.sync(forts, contacts, dt); this.syncOrdnance(weapons, dt); this.helos.sync(weapons, dt, this.cam.H); this.syncStreaks(dt);
  }

  /** The vessel an event came from. Contacts have ids of their own, so those go by place. @param {number} x @param {number} z @param {number} [unit] @returns {Vessel | undefined} */
  vesselAt(x, z, unit) {
    let best = unit !== undefined ? this.vessels.get(`u${unit}`) : undefined, bd = 60; if (best) return best;
    for (const v of this.vessels.values()) { const d = Math.hypot(v.root.position.x - x, v.root.position.z - z); if (d < bd && !v.sinking) { bd = d; best = v; } }
    return best;
  }
  /** Turns the mount nearest to the target towards it and says where its muzzle is. @param {Vessel | undefined} v @param {'gun' | 'turret'} kind @param {Vec2 & { y?: number }} from @param {Vec2} to @param {any} [near] @returns {{ x: number, y: number, z: number, a: number }} */
  train(v, kind, from, to, near = to) {
    const h = v?.h ?? 0, c = Math.cos(h), s = Math.sin(h), at = v?.root.position ?? from;
    const spots = (v?.mounts ?? []).filter((m) => m.on.kind === kind).map((m) => ({ m, x: at.x + c * m.on.at[0] - s * m.on.at[2], z: at.z + s * m.on.at[0] + c * m.on.at[2] })).sort((a, b) => Math.hypot(a.x - near.x, a.z - near.z) - Math.hypot(b.x - near.x, b.z - near.z)), best = spots[0];
    const a = Math.atan2(to.z - (best?.z ?? from.z), to.x - (best?.x ?? from.x)); if (!best) return { x: from.x, y: from.y ?? 12, z: from.z, a };
    best.m.aimTo = a; best.m.busy = kind === 'gun' ? 9 : 3; const { reach, lift, at: on } = best.m.on;
    return { x: best.x + Math.cos(a) * reach, y: on[1] + lift, z: best.z + Math.sin(a) * reach, a };
  }
  /**
   * Where a weapon leaves a vessel. The rules launch a volley from ahead of and behind the middle in turn (`at`), which picks the cell here.
   * @param {Vessel | undefined} v @param {'missile' | 'sam' | 'buoy'} kind @param {Vec2 & { y?: number }} at @returns {{ x: number, y: number, z: number }}
   */
  port(v, kind, at) {
    const p = v?.model.from[kind]; if (!v || !p) return { x: at.x, y: at.y ?? 9, z: at.z };
    const o = v.root.position, c = Math.cos(v.h), s = Math.sin(v.h), ahead = c * (at.x - o.x) + s * (at.z - o.z), k = kind === 'missile' && Math.abs(ahead) > 5 ? Math.sign(ahead) : 0, x = p[0] + k, z = p[2] + k;
    return { x: o.x + c * x - s * z, y: p[1], z: o.z + s * x + c * z };
  }

  /** @param {WeaponView[]} weapons @param {number} dt */
  syncOrdnance(weapons, dt) {
    for (const o of this.ordnance.values()) o.used = false;
    const drop = (/** @type {number} */ id) => { const o = this.ordnance.get(id); if (!o) return; o.mesh.removeFromParent(); if (o.wake) { this.scene.remove(o.wake.mesh); o.wake.dispose(); } this.ordnance.delete(id); };
    for (const w of weapons) {
      if (w.kind === 'helo') continue;
      if (w.kind === 'decoy') { if (Math.random() < dt * 9) this.fx.mark(FOAM, w.x + (Math.random() - 0.5) * 16, w.z + (Math.random() - 0.5) * 16, 3, 2, 9, 0.7); continue; }
      // A torpedo from a helicopter falls through the air first, and is then drawn like any other.
      const wet = w.kind === 'torpedo' && w.y <= 0, falls = w.kind === 'torpedo' && !wet; if (this.ordnance.get(w.id)?.wet === !wet) drop(w.id);
      let o = this.ordnance.get(w.id);
      if (!o) {
        const mesh = new THREE.Mesh(wet || falls ? this.geo.torpedo : w.kind === 'buoy' ? this.geo.buoy : this.geo.missile, wet ? this.underMaterial : this.hullMaterial);
        mesh.castShadow = !wet; mesh.rotation.order = 'YXZ'; const wake = wet ? new Wake('torpedo') : null; if (wake) this.scene.add(wake.mesh);
        if (falls) mesh.add(new THREE.Mesh(this.geo.chute, this.hullMaterial));
        (wet ? this.under : this.scene).add(mesh);
        // A missile rises from its own cell and slides onto the course the rules gave it.
        const from = w.kind === 'missile' || w.kind === 'sam' ? this.port(this.vesselAt(w.x, w.z), w.kind, w) : w, off = { x: from.x - w.x, z: from.z - w.z };
        o = { mesh, wake, last: { x: w.x + off.x, y: w.y, z: w.z + off.z }, off, used: true, wet }; this.ordnance.set(w.id, o);
      }
      o.used = true; const m = o.mesh, size = clamp(this.cam.H / 700, 1, 3); o.off.x *= Math.exp(-dt * 1.6); o.off.z *= Math.exp(-dt * 1.6); const wx = w.x + o.off.x, wz = w.z + o.off.z;
      m.position.set(wx, w.kind === 'buoy' ? Math.sin(this.fx.time * 1.6 + w.x) * 0.5 : w.y, wz); m.rotation.y = -w.h; m.scale.setScalar(w.kind === 'sam' ? size * 0.75 : w.light ? size * 0.48 : size); if (falls) m.rotation.z = -0.55;
      if (w.kind === 'buoy') m.visible = w.state !== 'air';
      if (o.wake) o.wake.update(w.x, w.z, w.h, w.state === 'sleep' ? 0 : 74, this.fx.time, w.state === 'sleep' ? 0 : clamp(1.15 - -w.y / 260, 0.2, 1));
      if (w.kind === 'missile' || w.kind === 'sam') {
        const L = o.last, d = Math.hypot(wx - L.x, w.y - L.y, wz - L.z), n = d < 5 ? 0 : Math.min(140, Math.ceil(d / 5)), s = w.kind === 'sam' ? 0.7 : 1;
        if (d > 0.5) m.rotation.z = Math.asin(clamp((w.y - L.y) / d, -1, 1));
        for (let i = 1; i <= n; i++) {
          const k = i / n, x = lerp(L.x, wx, k), y = lerp(L.y, w.y, k), z = lerp(L.z, wz, k);
          this.fx.puff(SMOKE, x, y, z, [(Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3], 5 + Math.random() * 3.5, 6.5 * s, (13 + Math.random() * 7) * s, [0.97, 0.98, 1, 0.8]);
          if (i % 2) this.fx.mark(SHADE, x + y * 0.66, z + y * 0.55, 4.5, 9 * s, 17 * s, 0.3);
        }
        this.fx.puff(FIRE, wx - Math.cos(w.h) * 8 * size, w.y, wz - Math.sin(w.h) * 8 * size, [0, 0, 0], 0.1, 3 * size, 1.5 * size);
        if (n) o.last = { x: wx, y: w.y, z: wz };
      }
    }
    for (const [id, o] of this.ordnance) if (!o.used) drop(id);
  }

  /** @param {number} dt */
  syncStreaks(dt) {
    const m = new THREE.Matrix4(), a = new THREE.Vector3(), b = new THREE.Vector3(), q = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), min = this.cam.H * 0.0022, near = clamp(this.cam.H / 420, 0.16, 1); // drawn oversized from afar, true to size next to the ship
    this.streaks = this.streaks.filter((s) => (s.t += dt) < s.T);
    let n = 0;
    for (const s of this.streaks) {
      if (s.t < 0 || n >= 400) continue;
      const at = (/** @type {number} */ k, /** @type {THREE.Vector3} */ o) => o.set(lerp(s.x, s.tx, k), lerp(s.y, s.ty, k) + s.arc * 4 * k * (1 - k), lerp(s.z, s.tz, k));
      at(s.t / s.T, a); at(Math.min(1, s.t / s.T + 0.01), b); b.sub(a).normalize(); q.setFromUnitVectors(X, b);
      // Capped by its distance, because a shell arcs right past the lens when zoomed in.
      const w = Math.min(Math.max(s.wide * near, min), a.distanceTo(this.camera.position) * 0.003); m.compose(a, q, new THREE.Vector3(Math.min(Math.max(s.len * Math.max(near, 0.4), w * 5), w * 28), w, w)); this.streakMesh.setMatrixAt(n, m); this.streakMesh.setColorAt(n, s.color); n++;
    }
    this.streakMesh.count = n; this.streakMesh.instanceMatrix.needsUpdate = true; if (this.streakMesh.instanceColor) this.streakMesh.instanceColor.needsUpdate = true;
  }

  // ---- events

  /** @param {number} x @param {number} z @param {number} power */
  thump(x, z, power) { const d = Math.hypot(x - this.cam.x, z - this.cam.z); this.shake = Math.max(this.shake, power * clamp(1 - d / (this.cam.H * 1.2), 0, 1)); }

  /** @param {GameEvent} event */
  handle(event) {
    const e = this.forts.handle(event), fx = this.fx, land = (/** @type {number} */ x, /** @type {number} */ z) => Math.max(0, this.terrain.height(x, z));
    if (e.type === 'boom') {
      if (e.kind === 'torpedo') { fx.underwater(e.x, e.z, -e.y); if (e.y > -20) { fx.blast(e.x, 6, e.z, 1.1); fx.column(e.x, e.z, 1.7); } this.thump(e.x, e.z, 2.2); }
      else if (e.kind === 'missile') { fx.blast(e.x, (e.y ?? 8) + 1, e.z, 1.5); this.thump(e.x, e.z, 1.6); }
      else if (e.kind === 'shell') { fx.blast(e.x, (e.y ?? 8) + 1, e.z, 0.55); this.thump(e.x, e.z, 0.5); }
      else if (e.kind === 'air') { fx.blast(e.x, e.y, e.z, 0.95 * (e.size ?? 1)); if ((e.size ?? 1) > 0.8) for (let i = 0; i < 5; i++) { const a = Math.random() * 6.28, r = 20 + Math.random() * 50; fx.mark(FOAM, e.x + Math.cos(a) * r, e.z + Math.sin(a) * r, 5, 1.5, 6, 0.9, 0.7 + Math.random()); } }
      else fx.column(e.x, e.z, 0.8);
    } else if (e.type === 'splash') { if (e.land) for (let i = 0; i < 12; i++) fx.puff(SMOKE, e.x, land(e.x, e.z) + 4, e.z, [(Math.random() - 0.5) * 30, 18 * Math.random(), (Math.random() - 0.5) * 30], 2.5, 3, 12, [0.74, 0.68, 0.56, 0.8]); else fx.column(e.x, e.z, e.size ?? 1); }
    else if (e.type === 'launch') {
      if (e.kind === 'torpedo') { if ((e.depth ?? 0) < 20) fx.mark(FOAM, e.x, e.z, 5, 4, 15, 0.8); return; }
      const deep = (e.depth ?? 0) > 2, p = this.port(this.vesselAt(e.x, e.z, e.unit), e.kind === 'sam' ? 'sam' : 'missile', { x: e.x, y: e.y, z: e.z }), { x, z } = p;
      if (deep) fx.column(x, z, 0.9); fx.puff(FIRE, x, p.y + 5, z, [0, 10, 0], 0.4, 5, 11);
      for (let i = 0; i < 22; i++) fx.puff(SMOKE, x, p.y + i * 4, z, [(Math.random() - 0.5) * 34, Math.random() * 12, (Math.random() - 0.5) * 34], 5 + Math.random() * 4, 5, 15 + Math.random() * 9, [0.97, 0.98, 1, 0.75]);
    } else if (e.type === 'shell') {
      const v = this.vesselAt(e.x, e.z, e.unit), buoy = e.kind === 'buoy', m = buoy ? { ...this.port(v, 'buoy', { x: e.x, z: e.z }), a: 0 } : this.train(v, 'gun', { x: e.x, y: e.y, z: e.z }, { x: e.tx, z: e.tz }), c = Math.cos(m.a), s = Math.sin(m.a);
      if (!buoy && !e.heavy) { fx.puff(FIRE, m.x, m.y, m.z, [c * 20, 0, s * 20], 0.16, 3, 7); for (let i = 0; i < 4; i++) fx.puff(SMOKE, m.x + c, m.y, m.z + s, [c * 40 + Math.random() * 9, 4, s * 40 + Math.random() * 9], 1.5, 2, 7, [0.86, 0.87, 0.88, 0.6]); }
      this.streaks.push({ x: m.x, y: m.y, z: m.z, tx: e.tx, ty: buoy ? 0 : land(e.tx, e.tz), tz: e.tz, t: 0, T: e.T, arc: Math.hypot(e.tx - e.x, e.tz - e.z) * 0.13, len: buoy ? 7 : 17, wide: buoy || e.heavy ? 2.6 : 1.5, color: buoy ? new THREE.Color(1, 0.96, 0.9) : new THREE.Color(1.9, 1.35, 0.7) });
      if (e.kind === 'buoy') setTimeout(() => fx.column(e.tx, e.tz, 0.35), e.T * 1000);
    } else if (e.type === 'turret') {
      const d = Math.hypot(e.tx - e.x, e.tz - e.z), T = d / 900, m = this.train(this.vesselAt(e.x, e.z, e.unit), 'turret', { x: e.x, y: e.y, z: e.z }, { x: e.tx, z: e.tz }, e);
      for (let i = 0; i < 6; i++) { const s = () => (Math.random() - 0.5) * 16; this.streaks.push({ x: m.x, y: m.y, z: m.z, tx: e.tx + s(), ty: e.ty + s() * 0.4, tz: e.tz + s(), t: -i * 0.042, T, arc: 0, len: 15, wide: 0.7, color: new THREE.Color(2.4, 1.7, 0.75) }); }
      fx.puff(FIRE, m.x, m.y, m.z, [0, 0, 0], 0.12, 1.2, 2.6);
    } else if (e.type === 'decoy') { for (let i = 0; i < 14; i++) fx.mark(FOAM, e.x + (Math.random() - 0.5) * 70, e.z + (Math.random() - 0.5) * 70, 6, 2, 11, 0.9, Math.random()); }
    else if (e.type === 'ping') { if (!e.ears) for (let i = 0; i < 3; i++) fx.mark(RING, e.x, e.z, 2.6, 10, 520, 0.5, i * 0.28); }
    else if (e.type === 'sunk' && isFort(e.cls)) this.thump(e.x, e.z, 3);
    else if (e.type === 'sunk') {
      let best = null, bd = 220;
      for (const o of this.vessels.values()) { const d = Math.hypot(o.root.position.x - e.x, o.root.position.z - e.z); if (o.cls === e.cls && !o.sinking && d < bd) { bd = d; best = o; } }
      if (best) best.sinking = 0.01;
      if (e.depth < 20) { fx.blast(e.x, 10, e.z, 2.1); setTimeout(() => fx.blast(e.x + 20, 8, e.z + 12, 1.4), 900); setTimeout(() => fx.blast(e.x - 26, 6, e.z - 8, 1.1), 2100); } else { fx.underwater(e.x, e.z, e.depth * 0.6); fx.mark(GLOW, e.x, e.z, 1.6, 30, 130, 1, 0.7); }
      this.thump(e.x, e.z, 3);
    }
  }

  /** @param {number} dt real seconds */
  render(dt) {
    this.clock += dt; this.shake *= Math.exp(-dt * 4.5); this.alarm *= Math.exp(-dt * 1.4);
    this.moveCamera(dt);
    const { x, z, H } = this.cam, lh = Math.log10(H), u = this.water.uniforms, wide = H * Math.max(2.6, this.camera.aspect * 1.7);
    this.water.mesh.position.set(x, 0, z); this.water.mesh.scale.set(wide, 1, H * 2.6); this.shadowPlane.position.set(x, 0.25, z); this.shadowPlane.scale.set(wide, 1, H * 2.6);
    u.uT.value = this.clock; u.uH.value = H; u.uPx.value = H / (this.height * this.dpr);
    const chart = smoothstep(3.75, 4.15, lh);
    this.islands.update(H, u.uPx.value, this.clock, chart, this.seen(40)); this.forts.group.visible = H < 9000;
    // Shadows fade out before they stop. The light keeps its flag, because dropping it would rebuild every shader mid-scroll.
    const r = this.renderer, shade = 1 - smoothstep(2700, 3400, H); this.sun.shadow.intensity = shade; r.shadowMap.autoUpdate = shade > 0; this.shadowPlane.visible = shade > 0;
    if (shade > 0) this.aimSun(x, z, H * lerp(1.2, 0.95, smoothstep(100, 500, H)));
    if (H < 5000) this.caustics.render(r, this.clock);
    const wet = H < 14000 && this.under.children.some((o) => o.visible);
    if (wet || !this.underEmpty) { r.setRenderTarget(this.underTarget); r.setClearColor(0, 0); r.clear(); if (wet) r.render(this.under, this.camera); r.setRenderTarget(null); this.underEmpty = !wet; }
    const f = this.film.uniforms; f.uT.value = this.clock; f.uAlarm.value = this.alarm; f.uCell.value = Math.max(1, Math.round(this.dpr)); 
    this.composer.render(dt); this.fx.flushed();
  }
  /** Fits the shadow map to the view, in whole texels so shadows don't crawl while the map moves. @param {number} x @param {number} z @param {number} e */
  aimSun(x, z, e) {
    const c = this.sun.shadow.camera, d = this.v.set(...SUN).normalize(), l = Math.hypot(d.x, d.z);
    if (Math.abs(c.top - e) > e * 0.02) { c.left = -e * 1.2; c.right = e * 1.2; c.top = e; c.bottom = -e; this.focusShadow(e); c.updateProjectionMatrix(); }
    const ax = d.z / l, az = -d.x / l, bx = -d.x / l, bz = -d.z / l, sa = (c.right - c.left) / 2048, sb = (c.top - c.bottom) / 2048 / d.y;
    const a = Math.round((x * ax + z * az) / sa) * sa, b = Math.round((x * bx + z * bz) / sb) * sb, tx = a * ax + b * bx, tz = a * az + b * bz;
    this.sun.target.position.set(tx, 0, tz); this.sun.position.set(tx + d.x * 1600, d.y * 1600, tz + d.z * 1600);
  }
  /** Keeps the shadow offsets at about a texel, so close up even a rail throws a shadow. @param {number} e half height of the lit area */
  focusShadow(e) {
    const s = this.sun.shadow, c = s.camera, texel = (e * 2.4) / s.mapSize.x, deep = e + 90;
    c.near = Math.max(200, 1600 - deep); c.far = Math.min(3200, 1600 + deep); s.normalBias = texel * 0.6; s.bias = (-1.4 * texel) / (c.far - c.near);
  }
  /** @param {number} g 0..1 */
  set grain(g) { this.film.uniforms.uGrain.value = g; }
}
