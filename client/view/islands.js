import * as THREE from 'three';
import { noise, rng } from '../../shared/math.js';
import { NOISE, SUN } from './glsl.js';
/** @import { Terrain } from '../../shared/terrain.js' */

/**
 * Island meshes, trees and rocks. Overlapping islands share one grid so there are no seams.
 * @param {Terrain} terrain
 */
export function createIslands(terrain) {
  const group = new THREE.Group(), uniforms = { uChart: { value: 0 }, uNear: { value: 1 }, uSun: { value: new THREE.Vector3(...SUN).normalize() } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `varying vec3 vP,vN; void main(){ vP=position; vN=normal; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: /* glsl */ `
      precision highp float; precision highp int; varying vec3 vP,vN; uniform float uChart,uNear; uniform vec3 uSun; ${NOISE}
      void main(){
        vec2 p=vP.xz; float h=vP.y; vec3 n=normalize(vN);
        float g=nd(p/31.).x*.45+nd(mat2(.8,.6,-.6,.8)*p/12.).x*.35+nd(p/4.6).x*.2;
        vec3 grass=mix(vec3(.50,.66,.38),vec3(.30,.50,.30),smoothstep(.35,.68,g));
        vec3 sand=mix(vec3(.98,.94,.82),vec3(.93,.87,.72),nd(p/6.).x*uNear);
        vec3 c=mix(sand,grass,smoothstep(4.5,8.,h+(g-.5)*7.));
        float cliff=smoothstep(.80,.70,n.y)*smoothstep(3.,8.,h);
        c=mix(c,mix(vec3(.62,.60,.56),vec3(.77,.75,.70),nd(p/3.).x),cliff);
        c=mix(vec3(.80,.74,.59),c,smoothstep(-.4,1.4,h));
        float l=clamp(dot(n,uSun)*1.25+.12,.35,1.25);
        c*=l;
        c=mix(c,vec3(.925,.915,.875)*(.9+.12*l),uChart);
        gl_FragColor=vec4(toLinear(c),1.);
      }`,
  });

  /** Merge islands whose footprints touch. @type {{ x0: number, z0: number, x1: number, z1: number }[]} */
  const boxes = [];
  for (const i of terrain.islands) {
    const r = i.r * 1.55 + 160; let b = { x0: i.x - r, z0: i.z - r, x1: i.x + r, z1: i.z + r };
    for (let k = boxes.length - 1; k >= 0; k--) {
      const o = boxes[k];
      if (o.x0 < b.x1 && o.x1 > b.x0 && o.z0 < b.z1 && o.z1 > b.z0) { b = { x0: Math.min(b.x0, o.x0), z0: Math.min(b.z0, o.z0), x1: Math.max(b.x1, o.x1), z1: Math.max(b.z1, o.z1) }; boxes.splice(k, 1); k = boxes.length; }
    }
    boxes.push(b);
  }

  const rand = rng(77);
  /** @type {[number, number, number, number][]} */
  const trees = [];
  /** @type {[number, number, number, number][]} */
  const rocks = [];
  for (const b of boxes) {
    const cell = 13, nx = Math.ceil((b.x1 - b.x0) / cell), nz = Math.ceil((b.z1 - b.z0) / cell), W = nx + 1;
    const hs = new Float32Array(W * (nz + 1));
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) hs[j * W + i] = terrain.height(b.x0 + i * cell, b.z0 + j * cell);
    const at = (/** @type {number} */ i, /** @type {number} */ j) => hs[Math.min(nz, Math.max(0, j)) * W + Math.min(nx, Math.max(0, i))];
    /** @type {number[]} */
    const pos = [], index = [];
    /** @type {number[]} */
    const nor = [];
    const ids = new Int32Array(hs.length).fill(-1);
    const vert = (/** @type {number} */ i, /** @type {number} */ j) => {
      const k = j * W + i;
      if (ids[k] < 0) {
        ids[k] = pos.length / 3; pos.push(b.x0 + i * cell, Math.max(hs[k], -9), b.z0 + j * cell);
        const n = new THREE.Vector3(at(i - 1, j) - at(i + 1, j), 2 * cell, at(i, j - 1) - at(i, j + 1)).normalize(); nor.push(n.x, n.y, n.z);
      }
      return ids[k];
    };
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      if (Math.max(at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)) < -0.5) continue;
      const A = vert(i, j), B = vert(i + 1, j), C = vert(i, j + 1), D = vert(i + 1, j + 1);
      index.push(A, C, B, B, C, D);
      const h = at(i, j), slope = Math.hypot(at(i + 1, j) - h, at(i, j + 1) - h) / cell, x = b.x0 + (i + rand()) * cell, z = b.z0 + (j + rand()) * cell;
      if (h > 7 && slope < 0.55 && noise(x / 75, z / 75) > 0.42 && rand() < 0.8) trees.push([x, terrain.height(x, z), z, 3.4 + rand() ** 2 * 6]);
      else if (h > 0.5 && h < 6 && noise(x / 90 + 30, z / 90) > 0.68 && rand() < 0.4) rocks.push([x, terrain.height(x, z), z, 2 + rand() * 6]);
    }
    if (!index.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(index);
    group.add(new THREE.Mesh(g, material));
  }

  /** @param {[number, number, number, number][]} list @param {THREE.BufferGeometry} geo @param {number[]} colors @param {number} squash */
  const scatter = (list, geo, colors, squash) => {
    const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), list.length), o = new THREE.Object3D(), c = new THREE.Color();
    list.forEach(([x, y, z, s], i) => {
      o.position.set(x, y + s * 0.35, z); o.rotation.set(rand() * 0.5, rand() * 6, rand() * 0.5); o.scale.set(s, s * squash, s * (0.8 + rand() * 0.4)); o.updateMatrix(); m.setMatrixAt(i, o.matrix);
      m.setColorAt(i, c.set(colors[Math.floor(rand() * colors.length)]).offsetHSL(0, 0, (rand() - 0.5) * 0.05));
    });
    m.castShadow = m.receiveShadow = true; group.add(m);
    return m;
  };
  const detail = [scatter(trees, new THREE.IcosahedronGeometry(1, 1), [0x4f8a47, 0x5c9a4e, 0x3f7a42, 0x6fa757, 0x7db35e], 0.72), scatter(rocks, new THREE.DodecahedronGeometry(1, 0), [0xb7b2a6, 0xa29d92, 0xc9c4b6], 0.7)];
  return { group, uniforms, detail };
}
