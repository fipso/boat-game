import * as THREE from 'three';
import { UNITS } from '../../shared/config.js';
import { NOISE } from './glsl.js';
import { noiseMap } from './noise.js';
/** @import { UnitClass } from '../../shared/types.js' */

const N = 72, STEP = 11;

const vertexShader = /* glsl */ `
  attribute vec4 aData; attribute vec2 aBorn; varying vec4 vD; varying vec2 vB; varying vec2 vP;
  void main(){ vD=aData; vB=aBorn; vec4 w=modelMatrix*vec4(position,1.); vP=w.xz; gl_Position=projectionMatrix*viewMatrix*w; }`;
const fragmentShader = /* glsl */ `
  precision highp float; precision highp int; varying vec4 vD; varying vec2 vB; varying vec2 vP; uniform float uT,uBeam,uLen,uThin,uFade; ${NOISE}
  void main(){
    float lat=abs(vD.x), s=vD.y, k=vB.y, age=uT-vB.x;
    float fn=nd(vP/6.+vec2(uT*.15,0)).x*.45+nd(mat2(.8,.6,-.6,.8)*vP/2.7).x*.33+nd(vP/1.2).x*.22, a, close=1.-smoothstep(.05,.3,length(fwidth(vP)));
    fn+=close*((nd(vP/.55+uT*.3).x-.5)*.30+(nd(mat2(.6,-.8,.8,.6)*vP/.23).x-.5)*.20); // bubbles, once they are big enough to see
    if(uThin>.5){ // torpedo bubbles
      a=smoothstep(3.6+s*.012,.6,lat)*exp(-s/260.)*smoothstep(.36,.72,fn+.22*exp(-s/90.))*.85;
    } else {
      // s runs from the bow, st from the stern
      float st=max(s-uLen*.9,0.), aft=smoothstep(uLen*.86,uLen*.93,s), fade=exp(-st/360.)*smoothstep(26.,12.,age), w=uBeam*.44+st*.05;
      a=aft*smoothstep(w,w*.3,lat)*fade*smoothstep(.34-.26*exp(-st/80.),.80,fn+.30*fade);
      float arm=s*.27+uBeam*.12*smoothstep(0.,uLen*.3,s), bow=smoothstep(2.6+s*.028,0.,abs(lat-arm))*smoothstep(uLen*.04,uLen*.14,s);
      a=max(a,bow*exp(-s/230.)*smoothstep(.32,.70,fn+.14)*.8);
      float wash=smoothstep(uBeam*.72,uBeam*.42,lat)*(1.-aft)*smoothstep(0.,uLen*.2,s); a=max(a,wash*smoothstep(.3,.62,fn)*.7);
      a=max(a,aft*smoothstep(w*2.6,0.,lat)*fade*.12);
    }
    a*=k*uFade; gl_FragColor=vec4(toLinear(mix(vec3(.55,.88,.95),vec3(.97,1.,1.),smoothstep(.05,.75,a))),a);
  }`;

/** Foam ribbon behind a hull. It follows the track actually sailed, so turns leave curved wakes. */
export class Wake {
  /** @param {UnitClass | 'torpedo'} cls */
  constructor(cls) {
    const thin = cls === 'torpedo', s = thin ? null : UNITS[cls];
    this.length = s ? s.length : 12; this.beam = s ? s.beam : 2; this.thin = thin; this.top = s ? s.knots * 1.23 : 70;
    /** @type {{ x: number, z: number, h: number, k: number, t: number }[]} */
    this.track = [];
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(N * 6), 3); this.data = new THREE.BufferAttribute(new Float32Array(N * 8), 4); this.born = new THREE.BufferAttribute(new Float32Array(N * 4), 2);
    g.setAttribute('position', this.pos); g.setAttribute('aData', this.data); g.setAttribute('aBorn', this.born);
    g.setIndex(Array.from({ length: N - 1 }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2]).flat());
    this.uniforms = { tNoise: noiseMap, uT: { value: 0 }, uBeam: { value: this.beam }, uLen: { value: this.length }, uThin: { value: thin ? 1 : 0 }, uFade: { value: 1 } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 2;
  }

  /** @param {number} x @param {number} z @param {number} h @param {number} v @param {number} t @param {number} strength 0..1, less for a deep submarine */
  update(x, z, h, v, t, strength) {
    const back = this.length * 0.45, sx = x - Math.cos(h) * back, sz = z - Math.sin(h) * back, k = Math.min(1, (v / this.top) * 1.35) ** 0.8 * strength;
    const head = this.track[0];
    if (!head || Math.hypot(head.x - sx, head.z - sz) > STEP) { this.track.unshift({ x: sx, z: sz, h, k, t }); if (this.track.length > N - 1) this.track.pop(); }
    this.uniforms.uT.value = t;
    const lead = this.thin ? [] : [0.5, 0.36, 0.2, 0, -0.2].map((f) => ({ x: x + Math.cos(h) * this.length * f, z: z + Math.sin(h) * this.length * f, h, k, t }));
    const live = [...lead, { x: sx, z: sz, h, k, t }, ...this.track], p = this.pos.array, d = this.data.array, b = this.born.array;
    let s = 0;
    for (let i = 0; i < N; i++) {
      const o = live[Math.min(i, live.length - 1)], q = live[Math.min(Math.max(i - 1, 0), live.length - 1)];
      s += Math.hypot(o.x - q.x, o.z - q.z);
      const w = this.thin ? 5 + s * 0.013 : Math.min(s * 0.32 + this.beam * 0.8, 150), nx = -Math.sin(o.h), nz = Math.cos(o.h), kk = i >= live.length - 1 ? 0 : o.k;
      p.set([o.x + nx * w, 0.35, o.z + nz * w, o.x - nx * w, 0.35, o.z - nz * w], i * 6);
      d.set([w, s, 0, 0, -w, s, 0, 0], i * 8); b.set([o.t, kk, o.t, kk], i * 4);
    }
    this.pos.needsUpdate = this.data.needsUpdate = this.born.needsUpdate = true;
  }

  dispose() { this.mesh.geometry.dispose(); /** @type {THREE.Material} */ (this.mesh.material).dispose(); }
}
