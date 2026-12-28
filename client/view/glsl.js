/** Shared shader functions. Colours are authored as they appear on screen and converted with toLinear. */
export const NOISE = /* glsl */ `
  uint pcg(uvec2 v){ v=v*1664525u+1013904223u; v.x+=v.y*1664525u; v.y+=v.x*1664525u; v^=v>>16u; v.x+=v.y*1664525u; v.y+=v.x*1664525u; v^=v>>16u; return v.x; }
  float h21(vec2 p){ return float(pcg(uvec2(ivec2(p)))&0xffffffu)/16777215.; }
  vec3 nd(vec2 p){ // value noise and its gradient
    vec2 i=floor(p), f=p-i, u=f*f*f*(f*(f*6.-15.)+10.), du=30.*f*f*(f*(f-2.)+1.);
    float a=h21(i), b=h21(i+vec2(1,0)), c=h21(i+vec2(0,1)), d=h21(i+vec2(1,1)), k=a-b-c+d;
    return vec3(a+(b-a)*u.x+(c-a)*u.y+k*u.x*u.y, du*(vec2(b-a,c-a)+k*u.yx));
  }
  vec3 toLinear(vec3 c){ return mix(c/12.92, pow((max(c,0.)+.055)/1.055, vec3(2.4)), step(.04045, c)); }
`;
/** Direction to the sun: high in the north-west, so light comes from the upper left of the screen. */
export const SUN = /** @type {[number, number, number]} */ ([-0.5, 0.76, -0.42]);
