import * as THREE from 'three';
import { clamp, lerp, noise, rng, smoothstep, TAU } from '../../shared/math.js';
import { createDrift } from './drift.js';
import { boulder, leafMap, palm, tree } from './foliage.js';
import { BED, CLOUDS, NOISE, SUN, WIND } from './glsl.js';
import { noiseMap } from './noise.js';
/** @import { Terrain } from '../../shared/terrain.js' */
/** @import { Shape } from './foliage.js' */

const CELL = 10, TILE = 800, N = TILE / CELL;
/** Close up, a tile's plants are drawn in square patches of this many per side, and only the ones near the view. */
const SPLIT = 4, PATCH = TILE / SPLIT;
/** View heights where each level of detail ends; past the last one plants are only colour on the ground. */
const LEVELS = [760, 2000, 7500], SHRUBS = 2600;
/** Grid cells per land quad at each level. The coast is cut per pixel, so it stays sharp on a coarse grid. */
const STRIDE = [1, 1, 2, 4];

/**
 * The ground as it looks. Coasts are exactly the server's, since ships run aground on them;
 * inland it gains ridges and gullies that only matter to the eye.
 * @param {Terrain} terrain @param {number} x @param {number} z
 */
function ground(terrain, x, z) {
  const h = terrain.height(x, z); if (h < 5) return h;
  const a = 1 - Math.abs(noise(x / 235 + 5, z / 235) * 2 - 1), b = 1 - Math.abs(noise(x / 88, z / 88 + 8) * 2 - 1), c = noise(x / 34, z / 34 + 30);
  return h + smoothstep(5, 50, h) * ((a * a - 0.4) * 44 + (b * b - 0.35) * 20 + (c - 0.5) * 8);
}
/** Two octaves of noise, bent and turned against each other so no grid shows. @param {number} x @param {number} z @param {number} size @param {number} seed */
const patches = (x, z, size, seed) => { const a = noise(x / size + seed, z / size) * size * 0.9, u = (x * 0.8 + z * 0.6 + a) / size, v = (z * 0.8 - x * 0.6 - a) / size; return noise(u + 60, v + seed) * 0.58 + noise(u * 2.9 - v * 0.9 + 7, v * 2.9 + u * 0.9 + seed) * 0.42; };
/** Forest cover 0..1. @param {number} x @param {number} z @param {number} h @param {number} slope */
const cover = (x, z, h, slope) => smoothstep(0.38, 0.5, patches(x, z, 170, 3)) * smoothstep(6.5, 10, h) * (1 - smoothstep(0.75, 1.2, slope));
/** Bare granite 0..1: headlands along the shore and anything steep. @param {number} x @param {number} z @param {number} h @param {number} slope */
const granite = (x, z, h, slope) => Math.max(smoothstep(0.60, 0.69, patches(x, z, 210, 21)) * smoothstep(30, 10, h), smoothstep(0.8, 1.25, slope));

/** Light on land: sun, its shadow, cool sky. `l` is for the chart. */
const LIGHT = /* glsl */ `
  vec3 lit(vec3 c,vec3 n,float ao,float shadow){ float s=max(dot(n,uSun),0.)*shadow; c*=vec3(.47,.52,.58)*(.55+.45*n.y)*ao+vec3(.86,.80,.70)*s*(1.22-.3*s)*(.35+.65*ao); return c/max(1.,max(c.r,max(c.g,c.b))*1.03); } // stays below the glow threshold, so bright slopes keep their colour`;
const SHADOW_IN = '#include <common>\n#include <bsdfs>\n#include <lights_pars_begin>\n#include <shadowmap_pars_fragment>\n#include <shadowmask_pars_fragment>';

/** @param {Record<string, THREE.IUniform>} own @param {string} vertexShader @param {string} fragmentShader @param {THREE.ShaderMaterialParameters} [more] */
const litMaterial = (own, vertexShader, fragmentShader, more) => new THREE.ShaderMaterial({ uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...own }, vertexShader, fragmentShader, lights: true, shadowSide: THREE.DoubleSide, ...more });

/** Plants and stones: position and size, then turn, height, hue and shade. */
const PLACE = /* glsl */ `
  attribute vec4 iPos,iVar,aInfo; uniform float uT; varying float vGust; ${NOISE} ${WIND}
  vec3 turned(vec3 v){ float c=cos(iVar.x), s=sin(iVar.x); return vec3(c*v.x+s*v.z,v.y,c*v.z-s*v.x); }
  /** The whole plant leans with each gust and swings back, and its outer leaves shiver. */
  vec3 placed(vec3 q){
    vec3 w=turned(q*vec3(1.,iVar.y,1.)); vGust=uSway>0.?gust(iPos.xz,uT):0.;
    if(uSway>0.){
      float a=iVar.x*3.+iPos.x*.21, up=q.y*q.y*uSway, out1=length(q.xz);
      w.xz+=up*(WIND*(vGust*1.1+(.22+.36*vGust)*sin(uT*1.9+a))+vec2(-WIND.y,WIND.x)*(.12+.2*vGust)*sin(uT*1.35+a*1.7));
      w+=vec3(.5,.9,-.4)*sin(uT*(4.2+aInfo.x)+dot(q,vec3(7.,5.,9.))+a)*out1*(.018+.045*vGust);
    }
    return w*iPos.w+iPos.xyz;
  }`;

/**
 * Islands: ground, forest, palms, shrubs and boulders. Everything is cut into tiles, so the
 * graphics card only sees what the camera sees.
 * @param {Terrain} terrain @param {THREE.Texture} heights
 */
export function createIslands(terrain, heights) {
  const group = new THREE.Group(), sun = new THREE.Vector3(...SUN).normalize();
  const shared = { tNoise: noiseMap, tLeaf: leafMap, tHeight: { value: heights }, uSize: { value: terrain.size }, uSun: { value: sun }, uChart: { value: 0 }, uPx: { value: 1 }, uT: { value: 0 } };

  const land = litMaterial(shared, /* glsl */ `
    #include <common>
    #include <shadowmap_pars_vertex>
    attribute vec2 aMix; varying vec3 vP,vN; varying vec2 vMix;
    void main(){ vP=position; vN=normal; vMix=aMix; vec4 worldPosition=vec4(position,1.), mvPosition=viewMatrix*worldPosition; vec3 transformedNormal=mat3(viewMatrix)*normal;
      #include <shadowmap_vertex>
      gl_Position=projectionMatrix*mvPosition; }`, /* glsl */ `
    ${SHADOW_IN}
    varying vec3 vP,vN; varying vec2 vMix; uniform float uChart,uPx,uT; uniform vec3 uSun; ${NOISE} ${BED} ${CLOUDS} ${WIND} ${LIGHT}
    void main(){
      vec2 p=vP.xz; float hb=bed(p);
      // The beach ends where the water is this second: waves run up the sand and slide back.
      float tide=(.35+.42*sin(uT*.62+nd(p/70.).x*11.)+.5*(nd(p/11.).x-.5))*(1.-uChart); if(hb<tide) discard;
      const mat2 R=mat2(.8,.6,-.6,.8), B=mat2(.8,-.6,.6,.8);
      vec3 n1=nd(p/27.), n2=nd(R*p/9.), n3=nd(p/3.3), n4=nd(R*p/1.2);
      float wide=nd(p/150.+4.).x, rock=smoothstep(.34,.62,vMix.y+(n2.x-.5)*.55+(n3.x-.5)*.25);

      // Finer relief than the mesh carries; stone is rougher than soil.
      vec2 g=n1.yz/27.*mix(1.6,4.5,rock)+B*n2.yz/9.*mix(.8,3.,rock)+n3.yz/3.3*mix(.22,.9,rock)+B*n4.yz/1.2*mix(.05,.16,rock);
      float green=smoothstep(4.8,8.4,hb+(n2.x-.5)*5.+(n3.x-.5)*2.); g*=mix(.45,1.,max(green,rock));
      vec3 N=normalize(vec3(vN.x/vN.y-g.x,1.,vN.z/vN.y-g.y));

      vec3 sand=mix(vec3(.93,.88,.76),vec3(.86,.79,.64),n1.x*.5+n3.x*.5)*(.95+.1*n4.x);
      sand=mix(sand,vec3(.55,.49,.38),smoothstep(.62,.74,n4.x*.6+n3.x*.4)*smoothstep(1.4,2.2,hb)*smoothstep(3.6,2.4,hb)*.7); // line of weed left by the tide
      sand*=mix(vec3(1.),vec3(.70,.68,.66),smoothstep(tide+1.3,tide+.2,hb));
      vec3 grass=mix(vec3(.39,.58,.24),vec3(.28,.49,.20),smoothstep(.3,.7,n1.x)); grass=mix(grass,vec3(.55,.60,.31),smoothstep(.52,.72,wide*.6+n2.x*.4)*.6);
      grass=mix(grass,vec3(.58,.52,.36),smoothstep(.64,.76,n2.x*.5+n3.x*.5)*.4); grass*=(.80+.4*n3.x*.6+.4*n4.x*.4)*(.94+.15*gust(p,uT));
      vec2 k=p+(n2.yz+n1.yz)*2.2; float crack=smoothstep(.026,.0,abs(nd(R*k/19.).x-.5))*smoothstep(.40,.56,nd(k/13.+6.).x)+smoothstep(.05,.0,abs(nd(k/6.3+3.).x-.52))*.7*smoothstep(.48,.62,n1.x);
      vec3 stone=mix(vec3(.60,.575,.535),vec3(.84,.81,.755),n2.x*.45+n4.x*.35+n3.x*.2); stone*=1.-min(crack,1.)*.36; stone*=mix(1.,.74,smoothstep(tide+3.,tide+.8,hb));
      vec3 c=mix(sand,grass,green); c=mix(c,vec3(.225,.42,.17)*(.8+.5*n3.x),vMix.x*green*.88); c=mix(c,stone,rock);

      float shade=getShadowMask(), ao=1.-.18*vMix.x*green-.12*crack*rock; c=lit(c,N,ao,shade);
      c=mix(c,vec3(.95,.98,1.),smoothstep(tide+.22,tide+.02,hb+(n3.x-.5)*.35)*.8);
      float lh=log2(uPx*1000.)/3.3219281; c*=1.-.16*clouds(p,uT)*smoothstep(2.9,3.5,lh)*(1.-uChart);
      float flat1=clamp(dot(normalize(vN),uSun)*1.25+.12,.35,1.25); c=mix(c,vec3(.925,.915,.875)*(.9+.12*flat1),uChart);
      gl_FragColor=vec4(toLinear(c),1.);
    }`);

  const PLANT_VERTEX = /* glsl */ `
    #include <common>
    #include <shadowmap_pars_vertex>
    varying vec3 vN,vL; varying vec4 vVar,vInfo; ${PLACE}
    void main(){ vec3 w=placed(position); vL=turned(position)*iPos.w+iPos.xyz*vec3(1.,0.,1.); vN=turned(normal); vVar=iVar; vInfo=aInfo; vec4 worldPosition=vec4(w,1.), mvPosition=viewMatrix*worldPosition; vec3 transformedNormal=mat3(viewMatrix)*vN;
      #include <shadowmap_vertex>
      gl_Position=projectionMatrix*mvPosition; }`;
  const depth = (/** @type {number} */ sway) => new THREE.ShaderMaterial({ uniforms: { uT: shared.uT, tNoise: noiseMap, tLeaf: leafMap }, defines: { uSway: sway.toFixed(3) }, vertexShader: `varying vec4 vInfo; ${PLACE} void main(){ vInfo=aInfo; gl_Position=projectionMatrix*viewMatrix*vec4(placed(position),1.); }`, fragmentShader: 'varying vec4 vInfo; uniform sampler2D tLeaf; void main(){ if(vInfo.y>1.5&&texture2D(tLeaf,vInfo.zw).a<.5) discard; gl_FragColor=vec4(1.); }' });
  const leaves = litMaterial(shared, PLANT_VERTEX, /* glsl */ `
    ${SHADOW_IN}
    varying vec3 vN,vL; varying vec4 vVar,vInfo; varying float vGust; uniform float uChart,uPx,uT; uniform vec3 uSun; uniform sampler2D tLeaf; ${NOISE} ${CLOUDS} ${LIGHT}
    void main(){
      bool spray=vInfo.y>1.5; vec4 leaf=texture2D(tLeaf,vInfo.zw); float cut=1.;
      if(spray){ cut=clamp((leaf.a-.5)/max(fwidth(leaf.a),.02)+.5,0.,1.); if(cut<.1) discard; }
      vec2 q=vL.xz+vL.y*vec2(.6,.35); vec3 a=nd(q/2.1), b=nd(q.yx/.8+7.), N=normalize(vN);
      if(spray) N=normalize(N+vec3(leaf.g-.5,0.,leaf.b-.5)*.9); else N=normalize(N*(gl_FrontFacing||N.y>.3?1.:-1.)-vec3(a.y,0.,a.z)*.20-vec3(b.z,0.,b.y)*.13);
      // Hue runs from deep green to a sunny yellow-green; tips are lighter than the inside.
      vec3 deep=mix(vec3(.135,.300,.130),vec3(.225,.350,.120),vVar.z), tip=mix(vec3(.310,.575,.235),vec3(.530,.675,.235),vVar.z);
      float lh=log2(uPx*1000.)/3.3219281, open=spray?vInfo.x*(.35+.95*leaf.r):mix(vInfo.x*(.72+.38*a.x+.22*(b.x-.5)),.66,smoothstep(3.15,3.6,lh)*.8); vec3 c=mix(deep,tip,smoothstep(.35,1.,open))*vVar.w; if(vInfo.y>.5&&!spray) c=vec3(.50,.43,.34); c*=.90+.22*vGust; // leaves turn their pale side up as a gust passes
      float shade=getShadowMask(); c=lit(c,N,mix(.60,1.,min(open,1.)),shade);
      c+=tip*.14*shade*max(dot(-N,uSun),0.); // light through the leaves
      c*=1.-.16*clouds(vL.xz,uT)*smoothstep(2.9,3.5,lh);
      gl_FragColor=vec4(toLinear(c),cut);
    }`, { defines: { uSway: '0.130' }, side: THREE.DoubleSide, alphaToCoverage: true });
  const stones = litMaterial(shared, PLANT_VERTEX, /* glsl */ `
    ${SHADOW_IN}
    varying vec3 vN,vL; varying vec4 vVar,vInfo; uniform float uChart,uPx,uT; uniform vec3 uSun; ${NOISE} ${LIGHT}
    void main(){
      vec2 q=vL.xz+vL.y*vec2(.7,-.4); vec3 a=nd(q/3.4), b=nd(q.yx/1.1+3.); vec3 f=normalize(cross(dFdx(vL),dFdy(vL))); f*=sign(f.y+1e-4);
      vec3 N=normalize(mix(normalize(vN),f,.55)-vec3(a.y,0.,a.z)*.12-vec3(b.z,0.,b.y)*.10);
      vec3 c=mix(vec3(.62,.595,.555),vec3(.87,.84,.785),a.x*.55+b.x*.45)*vVar.w; c*=1.-smoothstep(.07,.0,abs(a.x-.52))*.35; c=mix(c,vec3(.62,.55,.43),vVar.z*.25);
      c*=mix(.55,1.,smoothstep(.2,2.6,vL.y+iY)); c=lit(c,N,mix(.45,1.,vInfo.x),getShadowMask()); gl_FragColor=vec4(toLinear(c),1.);
    }`.replace('varying vec3 vN,vL;', 'varying vec3 vN,vL; varying float iY;'), { defines: { uSway: '0.' } });
  stones.vertexShader = stones.vertexShader.replace('varying vec3 vN,vL;', 'varying vec3 vN,vL; varying float iY;').replace('vVar=iVar;', 'vVar=iVar; iY=iPos.y;');

  const leafDepth = depth(0.13), stoneDepth = depth(0);
  const KINDS = { tree1: { shape: tree(3, 1.25), leaf: true }, tree2: { shape: tree(8, 1.35), leaf: true }, palm: { shape: palm(5), leaf: true }, shrub: { shape: tree(21, 0), leaf: true }, rock: { shape: boulder(4), leaf: false } };
  /** @typedef {keyof typeof KINDS} Kind */
  /** `near` holds the patches drawn this frame and nothing else, so the rest cost nothing. @typedef {{ x: number, z: number, near: THREE.Group, cells: { mesh: THREE.Mesh, kind: Kind, i: number, j: number }[], split: boolean }} Patches */
  /** One mesh per kind and tile. @type {{ mesh: THREE.Mesh, kind: Kind, geometry: THREE.InstancedBufferGeometry, ranges: Shape['ranges'], tile: Patches }[]} */
  const plants = [];
  /** @type {{ geometry: THREE.BufferGeometry, ranges: Shape['ranges'] }[]} */
  const tiles = [];
  /** Tiles with plants, and the same plants again per patch for close up. @type {Patches[]} */
  const patched = [];
  let level = 0;
  /** @param {THREE.InstancedBufferGeometry} g @param {Shape['ranges']} r @param {Kind} kind @param {number} l */
  const range = (g, r, kind, l) => { const [start, count] = r[Math.min(2, l + (kind === 'shrub' ? 1 : 0))]; g.setDrawRange(start, count); };
  /** @param {Kind} kind @param {number[]} data @param {THREE.Sphere} sphere @param {Patches} tile @param {number} top highest ground in the tile */
  const plant = (kind, data, sphere, tile, top) => {
    if (!data.length) return; const { shape, leaf } = KINDS[kind], n = data.length / 8;
    // Sorted by patch, so each patch is one run of the buffer the whole tile draws from.
    const at = (/** @type {number} */ k, /** @type {number} */ o, /** @type {number} */ from) => clamp(Math.floor((data[k * 8 + o] - from) / PATCH), 0, SPLIT - 1);
    const cell = Array.from({ length: n }, (_, k) => at(k, 2, tile.z) * SPLIT + at(k, 0, tile.x)), order = Array.from({ length: n }, (_, k) => k).sort((a, b) => cell[a] - cell[b]);
    const sorted = new Float32Array(data.length); order.forEach((k, i) => { for (let o = 0; o < 8; o++) sorted[i * 8 + o] = data[k * 8 + o]; });
    const b = new THREE.InstancedInterleavedBuffer(sorted, 8);
    /** @param {number} start @param {number} count @param {THREE.Sphere} bound @param {boolean} near only ever drawn close up */
    const make = (start, count, bound, near) => {
      const g = new THREE.InstancedBufferGeometry(); g.index = shape.geometry.index; for (const k of ['position', 'normal', 'aInfo']) g.setAttribute(k, shape.geometry.attributes[k]);
      g.setAttribute('iPos', new THREE.InterleavedBufferAttribute(b, 4, start * 8)); g.setAttribute('iVar', new THREE.InterleavedBufferAttribute(b, 4, start * 8 + 4)); g.instanceCount = count; g.boundingSphere = bound; range(g, shape.ranges, kind, 0);
      const m = new THREE.Mesh(g, leaf ? leaves : stones); m.customDepthMaterial = leaf ? leafDepth : stoneDepth; m.castShadow = m.receiveShadow = true;
      // Shadows are soft, so a coarser shape casts the same one.
      const lod = () => (near ? 0 : level); m.onBeforeShadow = () => range(g, shape.ranges, kind, lod() + 1); m.onAfterShadow = () => range(g, shape.ranges, kind, lod());
      return { m, g };
    };
    const whole = make(0, n, sphere, false); group.add(whole.m); plants.push({ mesh: whole.m, kind, geometry: whole.g, ranges: shape.ranges, tile });
    for (let s = 0; s < n;) {
      const c = cell[order[s]]; let e = s; while (e < n && cell[order[e]] === c) e++;
      const i = c % SPLIT, j = Math.floor(c / SPLIT), bound = new THREE.Sphere(new THREE.Vector3(tile.x + (i + 0.5) * PATCH, top / 2, tile.z + (j + 0.5) * PATCH), Math.hypot(PATCH / 2, PATCH / 2, top / 2) + 20);
      const part = make(s, e - s, bound, true); part.m.matrixAutoUpdate = false; tile.cells.push({ mesh: part.m, kind, i, j }); s = e;
    }
  };

  const drift = createDrift(shared); group.add(drift.group);
  const rand = rng(77), half = terrain.size / 2, W = N + 3;
  for (let tz = -half; tz < half; tz += TILE) for (let tx = -half; tx < half; tx += TILE) {
    if (!terrain.islands.some((i) => Math.hypot(clamp(i.x, tx, tx + TILE) - i.x, clamp(i.z, tz, tz + TILE) - i.z) < i.r * 1.7 + 260)) continue;
    // Look first, on a coarse grid; most tiles near an island are still open water.
    let any = false; for (let j = 0; j <= 16 && !any; j++) for (let i = 0; i <= 16; i++) if (terrain.height(tx + i * 50, tz + j * 50) > -8) { any = true; break; }
    if (!any) continue;
    const hs = new Float32Array(W * W), at = (/** @type {number} */ i, /** @type {number} */ j) => hs[(j + 1) * W + i + 1];
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) hs[j * W + i] = ground(terrain, tx + (i - 1) * CELL, tz + (j - 1) * CELL);
    /** @type {number[]} */
    const pos = [], /** @type {number[]} */ nor = [], /** @type {number[]} */ mix = [], /** @type {number[]} */ index = [], ids = new Int32Array((N + 1) * (N + 1)).fill(-1); let top = 0;
    const vert = (/** @type {number} */ i, /** @type {number} */ j) => {
      const k = j * (N + 1) + i; if (ids[k] >= 0) return ids[k];
      const x = tx + i * CELL, z = tz + j * CELL, h = at(i, j), gx = (at(i + 1, j) - at(i - 1, j)) / (2 * CELL), gz = (at(i, j + 1) - at(i, j - 1)) / (2 * CELL), s = Math.hypot(gx, gz), l = Math.hypot(s, 1);
      // Never below the water: the shader cuts the coast along the exact contour.
      pos.push(x, Math.max(h, 0.35), z); nor.push(-gx / l, 1 / l, -gz / l); mix.push(cover(x, z, h, s), granite(x, z, h, s)); top = Math.max(top, h); return (ids[k] = pos.length / 3 - 1);
    };
    /** @type {Shape['ranges']} */
    const ranges = [];
    for (const s of [1, 2, 4]) {
      const start = index.length;
      for (let j = 0; j < N; j += s) for (let i = 0; i < N; i += s) {
        let high = -9; for (let b = 0; b <= s; b++) for (let a = 0; a <= s; a++) high = Math.max(high, at(i + a, j + b)); if (high < -2.5) continue;
        const A = vert(i, j), B = vert(i + s, j), C = vert(i, j + s), D = vert(i + s, j + s); index.push(A, C, B, B, C, D);
      }
      ranges.push([start, index.length - start]);
    }

    /** @type {Record<Kind, number[]>} */
    const grown = { tree1: [], tree2: [], palm: [], shrub: [], rock: [] }, /** @type {number[]} */ loose = [];
    const put = (/** @type {Kind} */ kind, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, /** @type {number} */ size, /** @type {number} */ tall, /** @type {number} */ hue, /** @type {number} */ tone) => { grown[kind].push(x, y, z, size, rand() * TAU, tall, clamp(hue, 0, 1), tone); };
    const step = 12.5;
    for (let z = tz; z < tz + TILE; z += step) for (let x = tx; x < tx + TILE; x += step) {
      const px = x + (0.1 + rand() * 0.8) * step, pz = z + (0.1 + rand() * 0.8) * step, h0 = terrain.height(px, pz); if (h0 < -5) continue;
      const h = ground(terrain, px, pz), s = Math.hypot(ground(terrain, px + 5, pz) - h, ground(terrain, px, pz + 5) - h) / 5, wood = cover(px, pz, h0, s), stone = granite(px, pz, h0, s), dry = noise(px / 260, pz / 260 + 44);
      if (stone > 0.4 && h0 < 26 && rand() < 0.3 * stone) {
        // A big one with smaller ones broken off around it.
        const size = 2.2 + rand() ** 3 * 9; put('rock', px, h - size * 0.25, pz, size, 0.7 + rand() * 0.5, rand(), 0.86 + rand() * 0.22);
        for (let i = 0; i < 3; i++) if (rand() < 0.6) { const a = rand() * TAU, d = size * (0.8 + rand() * 0.9), qx = px + Math.cos(a) * d, qz = pz + Math.sin(a) * d, m = size * (0.2 + rand() * 0.35); put('rock', qx, ground(terrain, qx, qz) - m * 0.25, qz, m, 0.7 + rand() * 0.4, rand(), 0.82 + rand() * 0.25); }
        continue;
      }
      if (h0 < 3) continue;
      if (wood > 0.3 && rand() < wood * 0.95 * (1 - stone)) { const size = 6.9 + rand() * 1.2; put(rand() < 0.5 ? 'tree1' : 'tree2', px, h - 0.3, pz, size, 0.92 + rand() * 0.18, dry * 0.7 + (rand() - 0.45) * 0.75, 0.86 + rand() * 0.26); if (rand() < 0.85) loose.push(px, h + size * 1.2, pz, size, rand(), rand(), rand(), rand()); continue; }
      const grove = smoothstep(0.42, 0.62, noise(px / 85 + 17, pz / 85));
      if (h0 < 13 && rand() < 0.34 * grove * (1 - stone)) { const size = 5.8 + rand() * 1.2; put('palm', px, h - 0.2, pz, size, 0.8 + rand() * 0.5, 0.35 + rand() * 0.6, 0.98 + rand() * 0.2); }
      else if (h0 > 5 && rand() < 0.4 * (1 - stone * 0.7)) { const size = 1.8 + rand() ** 2 * 1.8; put('shrub', px, h + size * 0.15, pz, size, 0.7 + rand() * 0.4, 0.2 + dry * 0.8 + (rand() - 0.5) * 0.4, 1.05 + rand() * 0.25); }
    }
    const sphere = new THREE.Sphere(new THREE.Vector3(tx + TILE / 2, top / 2, tz + TILE / 2), Math.hypot(TILE / 2, TILE / 2, top / 2) + 20);
    if (index.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aMix', new THREE.Float32BufferAttribute(mix, 2)); g.setIndex(index); g.boundingSphere = sphere;
      g.setDrawRange(...ranges[0]); const m = new THREE.Mesh(g, land); m.castShadow = m.receiveShadow = true; group.add(m); tiles.push({ geometry: g, ranges });
    }
    /** @type {Patches} */
    const tile = { x: tx, z: tz, near: new THREE.Group(), cells: [], split: false };
    for (const kind of /** @type {Kind[]} */ (Object.keys(grown))) plant(kind, grown[kind], sphere, tile, top);
    if (tile.cells.length) { group.add(tile.near); patched.push(tile); }
    drift.add(loose, sphere);
  }

  /**
   * @param {number} H view height @param {number} px world metres per pixel @param {number} time @param {number} chart 0..1
   * @param {{ x0: number, z0: number, x1: number, z1: number }} [view] sea the camera sees, with room for whatever leans or throws a shadow into it
   */
  const update = (H, px, time, chart, view) => {
    shared.uChart.value = chart; shared.uPx.value = px; shared.uT.value = time;
    const seen = Math.sqrt(H * px * 1000), l = H >= LEVELS[2] ? 3 : seen < LEVELS[0] ? 0 : seen < LEVELS[1] ? 1 : 2, // dense screens keep the detail longer
      shown = l < 3, shrubs = H < SHRUBS;
    // Close up the view is a sliver of a tile, so only the patches near it are drawn. Once half of a tile's patches are in view, the whole tile is fewer draws.
    for (const t of patched) {
      const on = l === 0 && view ? t.cells.filter((c) => { const x = t.x + c.i * PATCH, z = t.z + c.j * PATCH; return x < view.x1 && x + PATCH > view.x0 && z < view.z1 && z + PATCH > view.z0 && (shrubs || c.kind !== 'shrub'); }) : [];
      t.split = l === 0 && !!view && on.length * 2 <= t.cells.length;
      const want = t.split ? on : [], has = t.near.children; if (want.length !== has.length || want.some((c, i) => has[i] !== c.mesh)) { t.near.clear(); for (const c of want) t.near.add(c.mesh); }
    }
    for (const p of plants) { p.mesh.visible = shown && (shrubs || p.kind !== 'shrub') && !p.tile.split; if (l !== level) range(p.geometry, p.ranges, p.kind, l); }
    if (l !== level) for (const t of tiles) t.geometry.setDrawRange(...t.ranges[Math.log2(STRIDE[l])]);
    drift.update(H); level = l;
  };
  /**
   * Levels the ground for a camp: flat within `r` metres, then back to the hills. What grew there is gone.
   * @param {number} x @param {number} z @param {number} r @param {number} y
   */
  const flatten = (x, z, r, y) => {
    const R = r * 2.1, far = (/** @type {number} */ px, /** @type {number} */ pz) => smoothstep(r, R, Math.hypot(px - x, pz - z));
    const h = (/** @type {number} */ px, /** @type {number} */ pz) => { const k = far(px, pz); return k ? lerp(y, ground(terrain, px, pz), k) : y; };
    const hit = (/** @type {THREE.BufferGeometry} */ g, /** @type {number} */ px, /** @type {number} */ pz) => { const s = g.boundingSphere; return !s || Math.hypot(s.center.x - px, s.center.z - pz) < s.radius + R; };
    for (const { geometry: g } of tiles) if (hit(g, x, z)) {
      const { position: p, normal: n, aMix: m } = /** @type {Record<string, THREE.BufferAttribute>} */ (g.attributes);
      for (let i = 0; i < p.count; i++) {
        const px = p.getX(i), pz = p.getZ(i), k = far(px, pz); if (k >= 1 || terrain.height(px, pz) < 3) continue;
        const gx = (h(px + CELL, pz) - h(px - CELL, pz)) / (2 * CELL), gz = (h(px, pz + CELL) - h(px, pz - CELL)) / (2 * CELL), l = Math.hypot(gx, gz, 1);
        p.setY(i, h(px, pz)); n.setXYZ(i, -gx / l, 1 / l, -gz / l); m.setXY(i, m.getX(i) * k, m.getY(i) * k);
      }
      p.needsUpdate = n.needsUpdate = m.needsUpdate = true;
    }
    for (const { geometry: g } of plants) if (hit(g, x, z)) {
      const a = /** @type {THREE.InterleavedBufferAttribute} */ (g.attributes.iPos);
      for (let i = 0; i < a.count; i++) { const px = a.getX(i), pz = a.getZ(i), k = far(px, pz); if (k >= 1) continue; if (k < 0.04) a.setW(i, 0); else a.setY(i, a.getY(i) + h(px, pz) - ground(terrain, px, pz)); }
      a.data.needsUpdate = true;
    }
  };
  return { group, update, flatten };
}
