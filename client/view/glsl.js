/** Colours are authored as they appear on screen and converted with toLinear. */
const LINEAR = /* glsl */ `vec3 toLinear(vec3 c){ return mix(c/12.92, pow((max(c,0.)+.055)/1.055, vec3(2.4)), step(.04045, c)); }`;

/** Per pixel randomness for film grain. */
export const HASH = /* glsl */ `
  uint pcg(uvec2 v){ v=v*1664525u+1013904223u; v.x+=v.y*1664525u; v.y+=v.x*1664525u; v^=v>>16u; v.x+=v.y*1664525u; v.y+=v.x*1664525u; v^=v>>16u; return v.x; }
  float h21(vec2 p){ return float(pcg(uvec2(ivec2(p)))&0xffffffu)/16777215.; }
`;

/** Smooth noise with its gradient in yz. Needs the uniform \`tNoise\` from noise.js. */
export const NOISE = /* glsl */ `
  uniform highp sampler2D tNoise;
  vec3 nd(vec2 p){ return texture2D(tNoise,p/64.).xyz; }
  ${LINEAR}
`;

/** Texels across the seabed height texture. */
export const BED_SIZE = 2048;
/** Ground height from the shared texture, smooth between texels. Needs \`tHeight\` and \`uSize\`. */
export const BED = /* glsl */ `
  uniform highp sampler2D tHeight; uniform float uSize;
  float bed(vec2 p){
    vec2 s=(p/uSize+.5)*${BED_SIZE}.-.5, i=floor(s), f=s-i;
    vec2 w0=(1.-f)*(1.-f)*(1.-f)/6., w1=(4.-6.*f*f+3.*f*f*f)/6., w2=(1.+3.*f+3.*f*f-3.*f*f*f)/6., w3=f*f*f/6.;
    vec2 g0=w0+w1, g1=w2+w3, a=(i-.5+w1/g0)/${BED_SIZE}., b=(i+1.5+w3/g1)/${BED_SIZE}.;
    float past=max(max(abs(p.x),abs(p.y))-uSize*.5,0.)*2.; // falls away beyond the map
    return -past+g0.y*(g0.x*texture2D(tHeight,vec2(a.x,a.y)).r+g1.x*texture2D(tHeight,vec2(b.x,a.y)).r)+g1.y*(g0.x*texture2D(tHeight,vec2(a.x,b.y)).r+g1.x*texture2D(tHeight,vec2(b.x,b.y)).r);
  }
`;

/** Way the wind blows. Smoke, trees and loose leaves all follow it. */
export const WIND = /* glsl */ `
  const vec2 WIND=vec2(.89,.45);
  float gust(vec2 p,float t){ vec2 q=p-WIND*t*13.; return smoothstep(.30,.72,nd(q/92.).x*.65+nd(q/31.+5.).x*.35); } // 0..1, rolls downwind
`;

/** Shade of passing clouds, 0..1, the same over land and sea. */
export const CLOUDS = /* glsl */ `float clouds(vec2 p,float t){ return smoothstep(.52,.72,nd(p/3600.+t*.004).x*.6+nd(p/1200.+t*.006).x*.3+nd(p/420.).x*.1); }`;

/** Direction to the sun: high in the north-west, so light comes from the upper left of the screen. */
export const SUN = /** @type {[number, number, number]} */ ([-0.5, 0.76, -0.42]);
