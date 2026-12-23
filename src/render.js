import * as THREE from 'three';
import { EffectComposer, RenderPass, EffectPass, BloomEffect, ToneMappingEffect, ToneMappingMode, SMAAEffect, SMAAPreset, Effect, BlendFunction } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
class Grade extends Effect {
  constructor() {
    super('Grade', `uniform float uLow,uHurt,uDawn;uniform float uT;
      float hh(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
      void mainImage(const in vec4 i,const in vec2 uv,out vec4 o){vec3 c=i.rgb;float l=dot(c,vec3(.25,.65,.1));
        vec3 sh=mix(vec3(.90,.98,1.16),vec3(1.05,.97,1.),uDawn),hi=vec3(1.07,1.,.90);c*=mix(sh,hi,smoothstep(.05,.6,l));c=mix(vec3(l),c,1.12-uLow*.55);c=mix(c,c*c*(3.-2.*c),.28);
        vec2 v=uv-.5;float d=dot(v,v);c*=1.-smoothstep(.12,.62,d)*(.62+uLow*.5-uDawn*.4);c=mix(c,vec3(.55,.03,.02),uHurt*smoothstep(.08,.5,d));
        c+=(hh(uv*913.+uT)-.5)*(.0006+.022*min(l,.5));o=vec4(max(c,0.),i.a);}`,
      { blendFunction: BlendFunction.NORMAL, uniforms: new Map([['uLow', new THREE.Uniform(0)], ['uHurt', new THREE.Uniform(0)], ['uDawn', new THREE.Uniform(0)], ['uT', new THREE.Uniform(0)]]) });
  }
}
export function quality() {
  const p = new URLSearchParams(location.search).get('q'), mob = matchMedia('(pointer:coarse)').matches || Math.min(screen.width, screen.height) < 600; const t = p || localStorage.getItem('btn_q') || (mob ? 'mid' : 'high');
  return { high: { t, dpr: 1.75, shadow: 2048, lampShadow: 2048, pool: 4, grass: 26000, grassArea: 46, leaves: 420, particles: 2600, ao: true, smaa: true, cap: 260 },
    mid: { t, dpr: 1.5, shadow: 1024, lampShadow: 1024, pool: 2, grass: 9000, grassArea: 34, leaves: 160, particles: 1200, ao: false, smaa: true, cap: 110 },
    low: { t, dpr: 1, shadow: 0, lampShadow: 1024, pool: 1, grass: 3500, grassArea: 30, leaves: 60, particles: 600, ao: false, smaa: false, cap: 80 } }[t];
}
export class Renderer {
  constructor(canvas, q) {
    this.q = q; const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false }); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = false;
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(38, 1, .5, 420); this.scale = 1;
    const c = this.c = new EffectComposer(r, { frameBufferType: THREE.HalfFloatType }); c.addPass(new RenderPass(this.scene, this.cam));
    if (q.ao) { const a = this.ao = new N8AOPostPass(this.scene, this.cam, 8, 8); Object.assign(a.configuration, { aoRadius: 1.6, distanceFalloff: 1.2, intensity: 3.2, halfRes: true, gammaCorrection: false, screenSpaceRadius: false }); a.configuration.color = new THREE.Color(0x020410); a.configuration.autoDetectTransparency = false; a.configuration.transparencyAware = false; a.setQualityMode('Medium'); c.addPass(a); }
    this.bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: .85, luminanceSmoothing: .35, intensity: 1.15, radius: .74 }); this.grade = new Grade();
    c.addPass(new EffectPass(this.cam, this.bloom, new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }), this.grade)); if (q.smaa) c.addPass(new EffectPass(this.cam, new SMAAEffect({ preset: SMAAPreset.HIGH })));
    this.resize(); addEventListener('resize', () => this.resize()); this.ft = 0; this.fn = 0;
  }
  resize() { const w = innerWidth, h = innerHeight; this.w = w; this.h = h; this.r.setPixelRatio(Math.min(devicePixelRatio, this.q.dpr) * this.scale); this.r.setSize(w, h, false); this.c.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
  adapt(dt) { // держим частоту кадров: сначала разрешение, затем AO
    if (dt > .5) return; this.ft += dt; if (++this.fn < 75) return; const f = this.fn / this.ft; this.ft = this.fn = 0; let s = this.scale; if (f < 42) s = Math.max(.5, s - .13); else if (f > 57 && s < 1) s = Math.min(1, s + .04);
    if (f < 32 && this.ao?.enabled && s < .8) this.ao.enabled = false; if (s !== this.scale) { this.scale = s; this.resize(); }
  }
  render(dt) { this.r.info.reset(); this.grade.uniforms.get('uT').value = Math.random() * 10; this.c.render(dt); }
}
