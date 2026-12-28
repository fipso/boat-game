import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { BED, BED_SIZE as RES, CLOUDS, NOISE } from './glsl.js';
import { noiseMap } from './noise.js';
/** @import { Terrain } from '../../shared/terrain.js' */

/** Seabed heights as a texture, sampled from the same function the server uses. @param {Terrain} terrain */
export function bakeHeights(terrain) {
  const data = new Uint16Array(RES * RES), step = terrain.size / RES, half = terrain.size / 2;
  for (let j = 0; j < RES; j++) for (let i = 0; i < RES; i++) data[j * RES + i] = THREE.DataUtils.toHalfFloat(terrain.height((i + 0.5) * step - half, (j + 0.5) * step - half));
  const t = new THREE.DataTexture(data, RES, RES, THREE.RedFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

/**
 * The sea is one flat plane. Depth, caustics, seabed, refraction of submarines, foam and the
 * far-out nautical chart are all in this shader, so zooming never switches representation.
 * @param {THREE.Texture} heights @param {number} size
 */
export function createWater(heights, size) {
  const uniforms = {
    uT: { value: 0 }, uH: { value: 600 }, uPx: { value: 1 }, uRes: { value: new THREE.Vector2(1, 1) }, uSize: { value: size },
    tHeight: { value: heights }, tNoise: noiseMap, tCaustic: { value: /** @type {THREE.Texture | null} */ (null) }, tUnder: { value: /** @type {THREE.Texture | null} */ (null) },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `varying vec2 vP; void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */ `
      precision highp float; precision highp int;
      varying vec2 vP; uniform float uT,uH,uPx; uniform vec2 uRes; uniform sampler2D tUnder,tCaustic;
      ${NOISE} ${BED} ${CLOUDS}
      float caustic(vec2 p){ return texture2D(tCaustic,p/6.28318).r; }
      void main(){
        vec2 p=vP, scr=gl_FragCoord.xy/uRes;
        float px=uPx, lh=log2(uH)/3.3219281, chart=smoothstep(3.75,4.15,lh), near=1.-smoothstep(3.0,3.6,lh);

        // Surface slope. Every octave fades out before it can alias, so the sea stays calm at any zoom.
        vec2 sl=vec2(0), rip=vec2(0), swell=vec2(0); float L=900., a=.5, amp=0., big=0.; mat2 R=mat2(.8,.6,-.6,.8); vec2 q=p;
        for(int i=0;i<12;i++){
          float w=smoothstep(3.,9.,L/px)*(1.-smoothstep(.9,2.2,L/uH));
          if(w>0.){ vec2 w1=q/L; float t=uT*.55*sqrt(90./L); vec2 g=nd(w1+vec2(t,t*.4)).yz+nd(w1*1.13-vec2(t*.6,-t*.8)+17.).yz; sl+=g*w*a; amp+=w*a; if(L<60.) rip+=g*w; if(L>12.){ swell+=g*w*a; big+=w*a; } }
          q=R*q; L*=.5; a*=.97;
        }
        sl/=max(amp,.001); swell/=max(big,.001); // only the longer waves bend what is below, or a submarine would tear up close

        // Light through clear water: red dies first, then green, which is all it takes to get turquoise.
        vec2 pr=p+sl*near*3.4;
        float hb=bed(pr), h=hb+(nd(pr/26.).x-.5)*1.6*near, D=max(-h,0.);
        vec3 sand=mix(vec3(.93,.87,.71),vec3(.99,.95,.83),nd(p/9.).x);
        float reef=smoothstep(.50,.66,nd(pr/46.+9.).x*.6+nd(pr/13.).x*.4)*smoothstep(2.5,6.,D);
        vec3 floorCol=mix(sand,vec3(.27,.42,.36),reef*.72);
        float ca=near>.01?mix(.18,caustic(p/15.)*.7+caustic(p/27.+2.)*.5,near):.18;
        floorCol*=.86+ca*exp(-D/26.)*.75;
        vec3 trans=exp(-vec3(.19,.034,.026)*D);
        vec3 scat=mix(vec3(.17,.79,.80),vec3(.035,.50,.69),1.-exp(-D/30.));
        scat=mix(scat,vec3(.012,.365,.60),1.-exp(-D/230.));
        vec3 col=floorCol*trans+scat*(1.-exp(-D*.085))*(1.-trans*.25);

        // Submarines and torpedoes, bent by the surface.
        if(uH<14000.){
          vec4 u=texture2D(tUnder,scr+vec2(swell.x,-swell.y)*near*vec2(uRes.y/uRes.x,1.)*2.2/uH,.35);
          col=mix(col,u.rgb/max(u.a,.001)*(.84+ca*.6),clamp(u.a*1.05,0.,1.));
        }

        // Surface light, strongest toward the sun in the upper left.
        float slope=length(sl), toSun=clamp((1.-scr.x)*.62+scr.y*.62-.12,0.,1.);
        float fine=1.-smoothstep(3.0,3.5,lh);
        col*=1.+dot(sl,vec2(-.55,-.83))*.24*(1.-.8*smoothstep(3.3,3.9,lh))+dot(rip,vec2(-.50,-.86))*.038*fine;
        vec2 gs=sl*.42+rip*.085*fine; vec3 N=normalize(vec3(-gs.x,1.,-gs.y)), H=normalize(vec3(-.27,1.,-.36));
        float sp=pow(max(dot(N,H),0.),mix(2400.,380.,toSun*toSun));
        col=mix(col,vec3(.80,.93,.98),.035+.07*toSun+.09*smoothstep(.2,1.1,slope));
        col+=sp*vec3(1.,.98,.92)*(.10+2.1*toSun*toSun*toSun)*mix(.25,1.,near)*(1.-chart);
        float gust=nd(p/2600.+uT*.01).x*.6+nd(p/900.-uT*.012).x*.4;
        col*=1.+(gust-.5)*.12*smoothstep(3.0,3.7,lh);

        // Surf.
        float fn=nd(p/4.+uT*.1).x*.6+nd(p/1.6).x*.4;
        // Measured in metres from the shore, so flat bays don't turn white: waves run in as broken lines and end as lace.
        float off=99.; if(hb>-30.){ float b0=bed(p); off=max(-hb,0.)/max(length(vec2(bed(p+vec2(5.,0.)),bed(p+vec2(0.,5.)))-b0)/5.,.05); }
        float wave=pow(.5+.5*sin(off*.42+uT*.9+nd(p/60.).x*9.),6.);
        float surf=smoothstep(9.,0.,off)*smoothstep(.36,.62,fn+.22*smoothstep(5.,0.,off))+smoothstep(26.,6.,off)*wave*smoothstep(.46,.62,fn)*.7;
        col=mix(col,vec3(.97,.995,1.),mix(smoothstep(12.,0.,off)*.5,min(surf,1.)*.85,near));

        // Cloud shadows at middle height.
        col*=1.-.16*clouds(p,uT)*smoothstep(2.9,3.5,lh)*(1.-chart);

        // The same sea as a chart.
        if(chart>0.){
          float hh=bed(p), dd=max(-hh,0.), t=dd<50.?0.:dd<150.?1.:dd<350.?2.:dd<600.?3.:dd<900.?4.:5., fw=fwidth(dd)+1e-4;
          vec3 c=mix(vec3(.58,.82,.84),vec3(.205,.415,.53),pow(t/5.,.75));
          float lv=1.-smoothstep(0.,1.1,abs(dd-50.)/fw);
          lv=max(lv,1.-smoothstep(0.,1.1,abs(dd-150.)/fw)); lv=max(lv,1.-smoothstep(0.,1.1,abs(dd-350.)/fw)); lv=max(lv,1.-smoothstep(0.,1.1,abs(dd-600.)/fw)); lv=max(lv,1.-smoothstep(0.,1.1,abs(dd-900.)/fw));
          c=mix(c,vec3(.93,.97,.98),lv*.28)*(1.+dot(sl,vec2(-.55,-.83))*.05);
          float rim=max(abs(p.x),abs(p.y))-uSize*.5, out1=smoothstep(-.5,.5,rim/px);
          c=mix(c,vec3(.17,.31,.395),out1);
          c=mix(c,vec3(.93,.97,.98),.75*(1.-smoothstep(.4,1.4,abs(rim)/px))+.35*(1.-smoothstep(.2,1.1,abs(rim-5.*px)/px)));
          col=mix(col,c,chart*mix(.9,1.,out1));
        }
        gl_FragColor=vec4(toLinear(clamp(col,0.,1.6)),1.);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material);
  mesh.frustumCulled = false; mesh.renderOrder = 0.5; // after land and hulls, so nothing is shaded twice
  return { mesh, uniforms };
}

/** The dancing light on shallow sand. It tiles, so one small picture per frame serves the whole sea. */
export function createCaustics() {
  const target = new THREE.WebGLRenderTarget(512, 512, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
  const material = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 } }, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: /* glsl */ `
      precision highp float; varying vec2 vUv; uniform float uT;
      void main(){
        vec2 p=vUv*6.28318-250., i=p; float c=1.; const float I=.005;
        for(int n=0;n<4;n++){ float t=uT*.55*(1.-3.5/float(n+1)); i=p+vec2(cos(t-i.x)+sin(t+i.y),sin(t-i.y)+cos(t+i.x)); c+=1./length(vec2(p.x/(sin(i.x+t)/I),p.y/(cos(i.y+t)/I))); }
        c=1.17-pow(c/4.,1.4); gl_FragColor=vec4(min(pow(abs(c),8.),6.));
      }`,
  });
  const quad = new FullScreenQuad(material);
  /** @param {THREE.WebGLRenderer} renderer @param {number} time */
  const render = (renderer, time) => { material.uniforms.uT.value = time; renderer.setRenderTarget(target); quad.render(renderer); renderer.setRenderTarget(null); };
  return { texture: target.texture, render };
}
