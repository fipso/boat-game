import * as THREE from 'three';
import { smoothstep } from '../../shared/math.js';
import { NOISE, WIND } from './glsl.js';

/** View heights between which the leaves in the air fade away. */
const NEAR = 900, FAR = 1700;

/**
 * Leaves and seeds that come loose from the trees and sail off downwind. Their whole path is a
 * function of time in the shader, so they cost nothing on the processor.
 * @param {{ uT: THREE.IUniform, uPx: THREE.IUniform, tNoise: THREE.IUniform }} shared
 */
export function createDrift(shared) {
  const group = new THREE.Group(), fade = { value: 1 }, quad = new THREE.PlaneGeometry(2, 2);
  const material = new THREE.ShaderMaterial({
    uniforms: { uT: shared.uT, uPx: shared.uPx, tNoise: shared.tNoise, uFade: fade }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 iPos,iRnd; uniform float uT,uPx,uFade; varying vec2 vQ; varying vec4 vC; varying float vSeed; ${NOISE} ${WIND}
      void main(){
        float seed=step(.72,iRnd.w), life=mix(9.,17.,iRnd.x), turns=uT/life+iRnd.y, k=fract(turns), age=k*life;
        float r=fract(iRnd.z+floor(turns)*.618), a=r*6.2832; // a new spot on the crown every round
        vec3 p=iPos.xyz+vec3(cos(a),.35+.5*r,sin(a))*iPos.w*.95; float g=gust(iPos.xz,uT-age);
        p.xz+=WIND*age*(2.6+2.4*iRnd.x+2.2*g)+vec2(sin(age*1.3+a),cos(age*1.05+a*2.))*1.8*smoothstep(0.,2.5,age);
        p.y+=seed>.5?age*.55+sin(age*.9+a)*1.2:-age*(.75+.35*r)+sin(age*2.1+a)*.9+3.*smoothstep(0.,2.,age)*g;
        p.y=max(p.y,.5); // comes to rest on the sea
        float tumble=age*(2.2+2.*r)+a, flat1=.35+.65*abs(cos(tumble)), spin=age*(1.1+r)+a*3.;
        float size=max(seed>.5?.34:1.05,uPx*(seed>.5?1.1:1.9))*mix(.6,1.2,g)*smoothstep(0.,.08,k)*smoothstep(1.,.86,k);
        vec2 q=position.xy*vec2(1.,seed>.5?1.:.55*flat1); q=mat2(cos(spin),sin(spin),-sin(spin),cos(spin))*q*size;
        vQ=position.xy; vSeed=seed; vec3 leaf=mix(vec3(.42,.70,.22),vec3(.86,.88,.34),fract(iRnd.z*5.7)); if(fract(iRnd.z*13.1)>.84) leaf=vec3(.96,.70,.30);
        vC=vec4(seed>.5?vec3(1.,.985,.88):leaf*(.82+.50*pow(abs(cos(tumble)),3.)),uFade*(seed>.5?.85:1.));
        vec4 v=viewMatrix*vec4(p,1.); v.xy+=q; gl_Position=projectionMatrix*v;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vQ; varying vec4 vC; varying float vSeed; ${NOISE}
      void main(){
        float d=vSeed>.5?1.-length(vQ):1.-vQ.x*vQ.x-abs(vQ.y)*1.05, a=clamp(d/max(fwidth(d),.001)+.3,0.,1.); if(vSeed>.5) a*=.35+.65*smoothstep(0.,.7,d); if(a<.02) discard;
        gl_FragColor=vec4(toLinear(vC.rgb*(vSeed>.5?1.:1.-.18*smoothstep(.16,.0,abs(vQ.y)))),a*vC.a);
      }`,
  });
  return {
    group,
    /** @param {number[]} data crown position and size, then four random numbers, per leaf @param {THREE.Sphere} sphere */
    add(data, sphere) {
      if (!data.length) return; const g = new THREE.InstancedBufferGeometry(), b = new THREE.InstancedInterleavedBuffer(new Float32Array(data), 8);
      g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.setAttribute('iPos', new THREE.InterleavedBufferAttribute(b, 4, 0)); g.setAttribute('iRnd', new THREE.InterleavedBufferAttribute(b, 4, 4)); g.instanceCount = data.length / 8;
      g.boundingSphere = new THREE.Sphere(sphere.center, sphere.radius + 110); const m = new THREE.Mesh(g, material); m.renderOrder = 4; group.add(m);
    },
    /** @param {number} H view height */
    update(H) { fade.value = 1 - smoothstep(NEAR, FAR, H); group.visible = fade.value > 0; },
  };
}
