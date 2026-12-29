import * as THREE from 'three';
import { NOISE, SUN } from './glsl.js';
import { noiseMap } from './noise.js';

/**
 * Two GPU particle pools. A particle is written once at birth and animated in the shader,
 * so a full missile exchange costs two draw calls.
 */
const PUFFS = 9000, MARKS = 1600;
export const SMOKE = 0, FIRE = 1, SPRAY = 2, SPARK = 3;
export const RING = 0, FOAM = 1, GLOW = 2, SHADE = 3;

/** @param {number} max @param {Record<string, number>} layout @param {THREE.ShaderMaterialParameters} material */
function pool(max, layout, material) {
  const g = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(2, 2);
  g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.instanceCount = 0;
  /** @type {Record<string, THREE.InstancedBufferAttribute>} */
  const attr = {};
  for (const [name, n] of Object.entries(layout)) { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * n), n); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); attr[name] = a; }
  attr.aLife.array.fill(-1e6);
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, ...material }));
  mesh.frustumCulled = false;
  // Only slots written since the pool last went quiet are drawn, so a calm sea costs nothing. The mesh stays
  // visible with no instances, which draws nothing but has its shader built before the first shot.
  let next = 0, used = 0, until = -Infinity;
  /** @param {Record<string, number[]>} values `aLife` is birth and length of life */
  const put = (values) => {
    for (const k in values) { const a = attr[k]; a.set(values[k], next * a.itemSize); a.addUpdateRange(next * a.itemSize, a.itemSize); a.needsUpdate = true; }
    until = Math.max(until, values.aLife[0] + values.aLife[1]); next = (next + 1) % max; used = Math.min(max, used + 1); g.instanceCount = used;
  };
  /** Once everything has died, starts again from the first slot. @param {number} time */
  const update = (time) => { if (time > until) { next = used = g.instanceCount = 0; until = -Infinity; } };
  const flush = () => { for (const a of Object.values(attr)) a.clearUpdateRanges(); };
  return { mesh, put, update, flush };
}

export class Fx {
  constructor() {
    this.time = 0;
    this.uniforms = { tNoise: noiseMap, uT: { value: 0 }, uSun: { value: new THREE.Vector3(...SUN).normalize() }, uMin: { value: 0 } };
    this.puffs = pool(PUFFS, { aPos: 3, aVel: 3, aLife: 2, aSize: 2, aTint: 4, aKind: 2 }, {
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aPos,aVel; attribute vec2 aLife,aSize,aKind; attribute vec4 aTint; uniform float uT,uMin;
        varying vec2 vQ; varying float vA,vK,vS; varying vec4 vC;
        void main(){
          float age=uT-aLife.x, k=age/aLife.y; vQ=position.xy; vA=k; vK=aKind.x; vS=aKind.y; vC=aTint;
          if(k<0.||k>=1.){ gl_Position=vec4(2.,2.,2.,1.); return; }
          float drag=vK<1.5?(1.-exp(-age*2.2))/2.2:age; vec3 p=aPos+aVel*drag;
          if(vK>1.5) p.y-=(vK>2.5?34.:46.)*age*age*.5; if(vK<.5) p+=vec3(2.2,.9,1.1)*age;
          if(vK>1.5&&p.y<-1.){ gl_Position=vec4(2.,2.,2.,1.); return; }
          float size=max(mix(aSize.x,aSize.y,vK<.5?1.-pow(1.-k,2.6):vK<1.5?1.-pow(1.-k,4.):k),uMin*(vK<.5?1.:vK>2.5?.28:.6));
          vec4 v=viewMatrix*vec4(p,1.); v.xy+=position.xy*size; gl_Position=projectionMatrix*v;
        }`,
      fragmentShader: /* glsl */ `
        precision highp float; precision highp int; varying vec2 vQ; varying float vA,vK,vS; varying vec4 vC; uniform vec3 uSun; ${NOISE}
        void main(){
          float r=length(vQ); if(r>1.) discard;
          float n=nd(vQ*2.3+vS*37.).x*.6+nd(vQ*5.1+vS*91.).x*.4, body=1.-r+(n-.5)*.75; vec3 c; float a;
          if(vK<.5){ // smoke and steam: a lit ball that erodes from the edge
            float z=sqrt(max(0.,1.-r*r)); float l=dot(normalize(vec3(vQ+(n-.5)*.7,z)),normalize(vec3(-.55,.62,.55)));
            c=vC.rgb*mix(vec3(.60,.66,.73),vec3(1.05,1.04,1.02),smoothstep(-.45,.8,l));
            a=smoothstep(.16+.5*vA,.46+.5*vA,body)*vC.a*(1.-smoothstep(.45,1.,vA)); c*=mix(vec3(.74,.98,1.04),vec3(1.),smoothstep(.05,.7,a));
            gl_FragColor=vec4(toLinear(c)*a,a);
          } else if(vK<1.5){ // fire: white hot core cooling to orange
            float t=clamp(body*1.5-vA*1.15,0.,1.); c=mix(vec3(1.,.34,.08),vec3(1.,.80,.36),smoothstep(.12,.45,t)); c=mix(c,vec3(1.,.98,.90),smoothstep(.45,.85,t));
            a=smoothstep(.02,.24,t)*vC.a; gl_FragColor=vec4(toLinear(c)*a*vC.r*1.7,a*.55);
          } else if(vK<2.5){ // thrown water
            a=smoothstep(.12,.5,body)*vC.a*(1.-smoothstep(.55,1.,vA)); c=mix(vec3(.80,.92,.96),vec3(1.),smoothstep(-.6,.6,vQ.y-vQ.x)); gl_FragColor=vec4(toLinear(c)*a,a);
          } else { a=smoothstep(1.,.2,r)*(1.-vA*vA); gl_FragColor=vec4(toLinear(vC.rgb)*a*1.8,a*.6); }
        }`,
    });
    this.marks = pool(MARKS, { aPos: 3, aLife: 2, aSize: 2, aKind: 3 }, {
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aPos,aKind; attribute vec2 aLife,aSize; uniform float uT; varying vec2 vQ; varying vec3 vK; varying float vA,vR; varying vec2 vP;
        void main(){
          float k=(uT-aLife.x)/aLife.y; vQ=position.xy; vK=aKind; vA=k;
          if(k<0.||k>=1.){ gl_Position=vec4(2.,2.,2.,1.); return; }
          float s=mix(aSize.x,aSize.y,1.-pow(1.-k,vK.x<.5?1.6:3.)); vR=s; vec3 p=aPos+vec3(position.x*s,0.,-position.y*s); vP=p.xz; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
        }`,
      fragmentShader: /* glsl */ `
        precision highp float; precision highp int; varying vec2 vQ,vP; varying vec3 vK; varying float vA,vR; ${NOISE}
        void main(){
          float r=length(vQ); if(r>1.) discard; float a; vec3 c=vec3(.965,.995,1.);
          float n=nd(vP/5.+vK.y).x*.5+nd(vP/2.1).x*.3+nd(vP/.9).x*.2;
          if(vK.x<.5){ float w=clamp(9./vR,.014,.09); a=smoothstep(w,0.,abs(r-.88))*(1.-vA)*smoothstep(.25,.6,n+.15)*vK.z; }
          else if(vK.x<1.5) { float e=r+(nd(vP/11.+vK.y*3.).x-.5)*.75; a=smoothstep(.40+.36*vA,.98+.22*vA,n+(1.-e)*.42)*smoothstep(1.,.6,r)*(1.-smoothstep(.45,1.,vA))*vK.z*.85; }
          else if(vK.x<2.5){ a=pow(1.-r,1.6)*(1.-vA)*(1.-vA)*vK.z; gl_FragColor=vec4(toLinear(vec3(.72,1.,.97))*a*1.5,a*.25); return; }
          else { a=pow(1.-r,1.2)*(1.-smoothstep(.4,1.,vA))*vK.z; gl_FragColor=vec4(toLinear(vec3(.0,.13,.24))*a,a); return; }
          c=mix(vec3(.58,.89,.95),c,smoothstep(.05,.7,a)); gl_FragColor=vec4(toLinear(c)*a,a);
        }`,
    });
    this.marks.mesh.renderOrder = 3; this.puffs.mesh.renderOrder = 6;
    this.group = new THREE.Group(); this.group.add(this.marks.mesh, this.puffs.mesh);
  }

  /** @param {number} t @param {number} minSize smallest particle radius, keeps effects readable when zoomed out */
  update(t, minSize) { this.time = t; this.uniforms.uT.value = t; this.uniforms.uMin.value = minSize; this.puffs.update(t); this.marks.update(t); }
  flushed() { this.puffs.flush(); this.marks.flush(); }

  /**
   * @param {number} kind @param {number} x @param {number} y @param {number} z @param {[number, number, number]} vel @param {number} life @param {number} from @param {number} to
   * @param {[number, number, number, number]} [tint] @param {number} [delay]
   */
  puff(kind, x, y, z, vel, life, from, to, tint = [1, 1, 1, 1], delay = 0) {
    this.puffs.put({ aPos: [x, y, z], aVel: vel, aLife: [this.time + delay, life], aSize: [from, to], aTint: tint, aKind: [kind, Math.random()] });
  }
  /** @param {number} kind @param {number} x @param {number} z @param {number} life @param {number} from @param {number} to @param {number} [strength] @param {number} [delay] */
  mark(kind, x, z, life, from, to, strength = 1, delay = 0) {
    this.marks.put({ aPos: [x, 0.5 + kind * 0.04, z], aLife: [this.time + delay, life], aSize: [from, to], aKind: [kind, Math.random() * 90, strength] });
  }

  // ---- composed effects

  /** @param {number} x @param {number} z @param {number} s */
  column(x, z, s) {
    for (let i = 0; i < 26 * s; i++) { const a = Math.random() * 6.28, r = Math.random() ** 1.5 * 7 * s, up = (34 + Math.random() * 40) * Math.sqrt(s) * (1 - r / (12 * s)); this.puff(SPRAY, x + Math.cos(a) * r * 0.4, 0, z + Math.sin(a) * r * 0.4, [Math.cos(a) * r, up, Math.sin(a) * r], 1.9 + Math.random(), 2.4 * s, 7 * s, [1, 1, 1, 0.9]); }
    this.mark(RING, x, z, 2.4, 6 * s, 46 * s, 0.8); this.mark(FOAM, x, z, 9, 8 * s, 27 * s, 0.95); this.mark(SHADE, x + 13 * s, z + 11 * s, 2.6, 8 * s, 16 * s, 0.35);
  }
  /** @param {number} x @param {number} y @param {number} z @param {number} s */
  blast(x, y, z, s) {
    for (let i = 0; i < 9; i++) { const v = () => (Math.random() - 0.5) * 44 * s; this.puff(FIRE, x, y, z, [v(), v() * 0.7 + 9 * s, v()], 0.5 + Math.random() * 0.5, 3 * s, (9 + Math.random() * 8) * s); }
    for (let i = 0; i < 15; i++) { const v = () => (Math.random() - 0.5) * 52 * s, g = 0.5 + Math.random() * 0.4; this.puff(SMOKE, x, y, z, [v(), v() * 0.6 + 12 * s, v()], 3 + Math.random() * 3.4, 4 * s, (13 + Math.random() * 12) * s, [g, g, g * 1.03, 0.85], 0.12 + Math.random() * 0.2); }
    for (let i = 0; i < 16; i++) { const a = Math.random() * 6.28, v = (24 + Math.random() * 60) * s; this.puff(SPARK, x, y, z, [Math.cos(a) * v, (10 + Math.random() * 52) * s, Math.sin(a) * v], 0.7 + Math.random() * 1.1, 1.3 * s, 0.5 * s, [1, 0.72, 0.34, 1]); }
  }
  /** Torpedo hit: a flash below, the water domes up, then a scar of foam stays. @param {number} x @param {number} z @param {number} depth */
  underwater(x, z, depth) {
    const shallow = Math.max(0, 1 - depth / 130);
    this.mark(GLOW, x, z, 0.9, 20, 95, 1); this.mark(RING, x, z, 3.2, 14, 150, 0.9, 0.12); this.mark(FOAM, x, z, 26, 16, 62, 0.75 + shallow * 0.25, 0.25);
    if (shallow > 0) for (let i = 0; i < 70 * shallow; i++) { const a = Math.random() * 6.28, r = Math.random() * 22; this.puff(SPRAY, x + Math.cos(a) * r * 0.5, 0, z + Math.sin(a) * r * 0.5, [Math.cos(a) * r * 0.9, (64 - r * 1.7) * (0.6 + Math.random() * 0.6) * Math.sqrt(shallow), Math.sin(a) * r * 0.9], 2.2 + Math.random() * 1.2, 5, 15, [1, 1, 1, 0.92], 0.2 + Math.random() * 0.12); }
  }
}
