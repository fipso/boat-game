import * as THREE from 'three';

/**
 * Paint for hulls, turrets and weapons. Vertex colours say what a thing is; this adds what steel
 * looks like from close by: weld seams, gritty decks, rubber tiles on submarines, sky in the
 * windows. Each detail fades out before it gets smaller than a pixel, so nothing shimmers from afar.
 */
export function hullMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68, metalness: 0.06 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aSurf; varying vec3 vAt,vFace; varying float vSurf;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt=position; vFace=normal; vSurf=aSurf;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */ `#include <common>
      varying vec3 vAt,vFace; varying float vSurf;
      float grit(vec2 p){ vec2 i=floor(p), f=p-i; f=f*f*(3.-2.*f); vec4 h=fract(sin(vec4(dot(i,vec2(127.1,311.7)),dot(i+vec2(1,0),vec2(127.1,311.7)),dot(i+vec2(0,1),vec2(127.1,311.7)),dot(i+vec2(1,1),vec2(127.1,311.7))))*43758.5453); return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y); }
      /** Lines of a grid, gone once a pixel covers more than wide metres. */
      float seams(vec2 p,vec2 cell,float w,float px){ vec2 d=(.5-abs(fract(p/cell)-.5))*cell, l=1.-smoothstep(vec2(w),vec2(w+px*1.3),d); return max(l.x,l.y)*(1.-smoothstep(.08,.34,px)); }`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
      { vec3 n=abs(vFace); vec2 q=n.y>.62?vAt.xz:n.x>n.z?vAt.zy:vAt.xy; float px=length(fwidth(vAt))*.7, close=1.-smoothstep(.05,.3,px), k=1.;
        if(vSurf>.5&&vSurf<1.5){ k-=.11*seams(q,vec2(3.1,2.35),.02,px); k+=.09*(grit(q*vec2(.55,.4))-.5); if(n.y<.62) k-=.10*close*smoothstep(.55,.95,grit(vec2(q.x*2.3,q.y*.22))); }
        else if(vSurf>1.5&&vSurf<2.5){ k-=.13*seams(q,vec2(6.2,3.1),.03,px); k+=.13*(grit(q*.45)-.5)+.12*close*(grit(q*3.7)-.5)+.10*(1.-smoothstep(.02,.09,px))*(grit(q*17.)-.5); }
        else if(vSurf>2.5&&vSurf<3.5){ vec2 t=vec2(q.x+.45*mod(floor(q.y/.72),2.),q.y); k-=.30*seams(t,vec2(.9,.72),.02,px); k+=.16*close*(grit(floor(t/vec2(.9,.72))*7.3)-.5)+.14*(grit(q*.3)-.5); }
        diffuseColor.rgb*=k;
        if(vSurf>3.5) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.20,.34,.42),.18+.5*smoothstep(.2,.9,grit(q*vec2(.35,.9)+3.)));
      }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif(vSurf>3.5) roughnessFactor=.18; else if(vSurf>1.5&&vSurf<2.5) roughnessFactor=.92;');
  };
  return m;
}
