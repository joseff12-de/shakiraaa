import * as THREE from 'three';
// Общие юниформы и шейдерные вставки
export const U = {
  uTime: { value: 0 }, uHero: { value: new THREE.Vector3() }, uCam: { value: new THREE.Vector3() },
  uDawn: { value: 0 }, uFade: { value: 1 }, uMask: { value: null }, uCenter: { value: new THREE.Vector2() },
};
export const ARENA = 62, MASK_SIZE = 160;
export const NOISE = /* glsl */`
float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float vn2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm2(vec2 p){return vn2(p)*.5+vn2(p*2.03+7.1)*.25+vn2(p*4.1+3.7)*.125+vn2(p*8.2+1.3)*.0625;}
float vn3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
 mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}
`;
export const WPOS = `vec4 wP_=vec4(transformed,1.);
#ifdef USE_INSTANCING
wP_=instanceMatrix*wP_;
#endif
vWP=(modelMatrix*wP_).xyz;`;
// Материал окружения: мягкий контровой свет + растворение предметов, закрывающих героя
export function patchProp(mat, { rim = 0.16, fade = true, glow = false, sway = 0 } = {}) {
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uHero: U.uHero, uCam: U.uCam, uFade: U.uFade, uDawn: U.uDawn, uTime: U.uTime });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;uniform float uTime;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (sway ? `
        { float ph=instanceMatrix[3].x*.7+instanceMatrix[3].z*.5; float k=max(0.,position.y-.8)*${sway.toFixed(3)};
          transformed.x+=sin(uTime*1.3+ph)*k; transformed.z+=cos(uTime*1.05+ph*1.3)*k*.7; }` : ''))
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + WPOS);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;uniform vec3 uHero,uCam;uniform float uFade,uDawn;' + NOISE)
      .replace('#include <clipping_planes_fragment>', fade ? `#include <clipping_planes_fragment>
        { vec3 hp=uHero+vec3(0.,1.,0.); vec3 d=hp-uCam; float L=length(d); d/=L; float t=dot(vWP-uCam,d); float r=length(vWP-uCam-d*t);
          float k=(1.-smoothstep(1.6,4.2,r))*smoothstep(1.2,3.,L-t)*uFade*smoothstep(.5,1.6,vWP.y);
          if(k*.93>h21(gl_FragCoord.xy)) discard; }` : '#include <clipping_planes_fragment>')
      .replace('#include <opaque_fragment>', `
        float rm=pow(1.-saturate(dot(normal,normalize(vViewPosition))),3.)*(.6+.4*normal.y);
        outgoingLight+=mix(vec3(.16,.3,.62),vec3(1.,.55,.3),uDawn)*rm*${rim.toFixed(3)};
        ${glow ? 'vec3 bc=diffuseColor.rgb; float gl=smoothstep(.25,.6,bc.r-bc.b)*smoothstep(.2,.5,bc.r); outgoingLight+=bc*vec3(1.,.72,.4)*gl*7.;' : ''}
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => `prop${rim}${fade}${glow}${sway}`;
  return mat;
}
export const rnd = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
export const pick = a => a[Math.random() * a.length | 0];
export const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export function angDamp(a, b, k, dt) { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + d * (1 - Math.exp(-k * dt)); }
export function seeded(s) { return () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
