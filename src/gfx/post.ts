/** Lens + film: AO, gathered bokeh DOF, highlight bloom, AgX print grade, grain, AA. */
import * as THREE from 'three';
import { BloomEffect, BlendFunction, Effect, EffectAttribute, EffectComposer, EffectPass, FXAAEffect, Pass, RenderPass, SMAAEffect, SMAAPreset } from 'postprocessing';
// @ts-expect-error n8ao ships no types
import { N8AOPostPass } from 'n8ao';
import type { Quality, TrackDef } from '../types';

const VS = 'varying vec2 vUv; void main(){ vUv = position.xy*.5 + .5; gl_Position = vec4(position.xy, 1., 1.); }';
const COC = /* glsl */`
uniform highp sampler2D tDepth; uniform vec4 uNF; uniform vec4 uF; // near, far | focus dist, in-focus half range, strength, max radius (fraction of height)
float lin(float d){ return uNF.x*uNF.y/(uNF.y - d*(uNF.y - uNF.x)); }
float coc(vec2 uv){ float z = lin(textureLod(tDepth, uv, 0.).r); float s = z - uF.x; float a = max(abs(s) - uF.y, 0.); float c = a/z*uF.z*(s < 0. ? 1.25 : 1.); return clamp(s < 0. ? -c : c, -uF.w, uF.w); }`;

/** Half-res golden-angle gather with separate near-field coverage; the player's depth band stays untouched. */
export class LensPass extends Pass {
  readonly u = { tDepth: { value: null as THREE.Texture | null }, uNF: { value: new THREE.Vector4(0.05, 200, 0, 0) }, uF: { value: new THREE.Vector4(4, 0.5, 0.02, 0.012) }, uA: { value: 1 }, uPx: { value: new THREE.Vector2() }, uCA: { value: 0 }, uBoost: { value: 0 } };
  private a: THREE.WebGLRenderTarget; private b: THREE.WebGLRenderTarget; private pre: THREE.ShaderMaterial; private blur: THREE.ShaderMaterial; private comp: THREE.ShaderMaterial;
  constructor(private cam: THREE.PerspectiveCamera, taps: number, private scaleRes: number) {
    super('LensPass'); this.needsDepthTexture = true;
    const o = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }; this.a = new THREE.WebGLRenderTarget(1, 1, o); this.b = new THREE.WebGLRenderTarget(1, 1, o);
    const mk = (fs: string, x: Record<string, THREE.IUniform> = {}) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms: { ...this.u, ...x }, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
    this.pre = mk(`varying vec2 vUv; uniform sampler2D tC; uniform vec2 uPx; ${COC}
void main(){ vec3 s = vec3(0); float w = 0., cn = 0., cf = 0.; for (int i = 0; i < 4; i++){ vec2 o = (vec2(i & 1, i >> 1) - .5)*uPx*.5; vec3 c = min(textureLod(tC, vUv + o, 0.).rgb, vec3(60.)); float k = 1./(1. + max(c.r, max(c.g, c.b))*.35); float d = coc(vUv + o); s += c*k; w += k; cn = min(cn, d); cf += d*.25; }
 gl_FragColor = vec4(s/w, cn < -uF.w*.04 ? cn : cf); }`, { tC: { value: null } });
    this.blur = mk(`varying vec2 vUv; uniform sampler2D tA; uniform float uA; uniform vec2 uPx; ${COC}
float ign(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(.06711056, .00583715)))); }
void main(){ vec4 c0 = textureLod(tA, vUv, 0.); float ph = ign(gl_FragCoord.xy)*6.2831853; vec3 cf = c0.rgb*.0001; float wf = .0001; vec3 cn = vec3(0); float wn = 0., cov = 0.; float px = uPx.y;
 for (int i = 0; i < ${taps}; i++){ float r = sqrt((float(i) + .5)/float(${taps})), t = float(i)*2.39996323 + ph*.35; vec2 o = r*uF.w*vec2(cos(t)*uA, sin(t)); vec4 s = textureLod(tA, vUv + o, 0.); float d = r*uF.w; float hi = 1. + min(max(s.r, max(s.g, s.b)), 8.)*.22;
  float kf = smoothstep(d - px*1.5, d + px*1.5, min(max(s.a, 0.), max(c0.a, 0.) + px)) ; kf *= hi; cf += s.rgb*kf; wf += kf;
  float kn = smoothstep(d - px*2., d + px*2., -s.a)*smoothstep(0., px*.6, -s.a); cov += kn; kn *= hi; cn += s.rgb*kn; wn += kn; }
 float an = clamp(cov/float(${taps})*3.2, 0., 1.); vec3 f = cf/wf; gl_FragColor = vec4(wn > 0. ? mix(f, cn/wn, an) : f, an); }`, { tA: { value: this.a.texture } });
    this.comp = mk(`varying vec2 vUv; uniform sampler2D tC, tB; uniform vec2 uPx; uniform float uCA, uBoost; ${COC}
void main(){ vec2 q = vUv - .5; float r2 = dot(q, q); vec2 ca = q*r2*uCA; vec4 c = textureLod(tC, vUv, 0.); c.r = textureLod(tC, vUv + ca, 0.).r; c.b = textureLod(tC, vUv - ca, 0.).b;
 if (uBoost > .01) { vec3 s = c.rgb; float k = 1., m = smoothstep(.06, .32, r2)*uBoost; for (int i = 1; i < 7; i++) { s += textureLod(tC, vUv - q*m*.02*float(i), 0.).rgb; k += 1.; } c.rgb = mix(c.rgb, s/k, smoothstep(0., .1, m)); }
 #if ${taps} > 0
 vec4 b = vec4(0); for (int i = 0; i < 4; i++) b += textureLod(tB, vUv + (vec2(i & 1, i >> 1) - .5)*uPx*1.1, 0.)*.25;
 float k = coc(vUv); float a = max(smoothstep(uPx.y*.35, uPx.y*1.6, max(k, 0.)), max(b.a, smoothstep(uPx.y*.5, uPx.y*2.2, -k))); c.rgb = mix(c.rgb, b.rgb, uF.w > 1e-5 ? a : 0.);
 #endif
 gl_FragColor = vec4(c.rgb, 1.); }`, { tC: { value: null }, tB: { value: this.b.texture } });
    this.fullscreenMaterial = this.comp; this.taps = taps;
  }
  private taps: number;
  override setDepthTexture(t: THREE.Texture) { this.u.tDepth.value = t; }
  override setSize(w: number, h: number) { const s = this.scaleRes; this.a.setSize(Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))); this.b.setSize(this.a.width, this.a.height); this.u.uPx.value.set(1 / this.a.width, 1 / this.a.height); this.u.uA.value = h / w; }
  override render(r: THREE.WebGLRenderer, input: THREE.WebGLRenderTarget, output: THREE.WebGLRenderTarget | null) {
    this.u.uNF.value.set(this.cam.near, this.cam.far, 0, 0);
    if (this.taps > 0 && this.u.uF.value.w > 1e-5) { this.pre.uniforms.tC.value = input.texture; this.draw(r, this.pre, this.a); this.draw(r, this.blur, this.b); }
    this.comp.uniforms.tC.value = input.texture; this.draw(r, this.comp, this.renderToScreen ? null : output);
  }
  private draw(r: THREE.WebGLRenderer, m: THREE.ShaderMaterial, t: THREE.WebGLRenderTarget | null) { this.fullscreenMaterial = m; r.setRenderTarget(t); r.render(this.scene, this.camera); }
  override dispose() { this.a.dispose(); this.b.dispose(); this.pre.dispose(); this.blur.dispose(); this.comp.dispose(); super.dispose(); }
}

class PrintEffect extends Effect {
  constructor() {
    super('Print', /* glsl */`
uniform float uExp, uSat, uVig, uFade; uniform vec3 uLift, uGain, uTint;
vec3 agx(vec3 c){ // AgX with a contrastier print look
  const mat3 I = mat3(.856627153315983, .137318972929847, .11189821299995, .0951212405381588, .761241990602591, .0767994186031903, .0482516061458583, .101439036467562, .811302368396859);
  const mat3 O = mat3(1.1271005818144368, -.1413297634984383, -.14132976349843826, -.11060664309660323, 1.157823702216272, -.11060664309660294, -.016493938717834573, -.016493938717834257, 1.2519364065950405);
  c = I*max(c, 0.); c = clamp((log2(max(c, 1e-10)) + 12.47393)/16.5, 0., 1.); vec3 x2 = c*c, x4 = x2*x2;
  c = 15.5*x4*x2 - 40.14*x4*c + 31.96*x4 - 6.868*x2*c + .4298*x2 + .1191*c - .00232;
  float l = dot(c, vec3(.2126, .7152, .0722)); c = pow(max(c, 0.), vec3(1.22)); l = dot(c, vec3(.2126, .7152, .0722)); c = l + (c - l)*1.24*uSat; c = O*max(c, 0.); return clamp(c, 0., 1.); }
void mainImage(const in vec4 i, const in vec2 uv, out vec4 o){
  vec2 q = uv - .5; float v = 1. - uVig*smoothstep(.12, .62, dot(q, q)*1.15)*1.5; vec3 c = i.rgb*uExp*max(v, 0.);
  c = agx(c); c = c*uGain + uLift*(1. - c)*(1. - c); c = mix(c, c*uTint, .10*smoothstep(.2, .8, dot(c, vec3(.33)))); c = pow(max(c, 0.), vec3(2.2)); o = vec4(c*uFade, 1.); }`, {
      blendFunction: BlendFunction.NORMAL, uniforms: new Map<string, THREE.Uniform>([['uExp', new THREE.Uniform(1)], ['uSat', new THREE.Uniform(1)], ['uVig', new THREE.Uniform(0.3)], ['uFade', new THREE.Uniform(1)], ['uLift', new THREE.Uniform(new THREE.Vector3())], ['uGain', new THREE.Uniform(new THREE.Vector3(1, 1, 1))], ['uTint', new THREE.Uniform(new THREE.Color(1, 1, 1))]]) });
  }
}
class GrainEffect extends Effect {
  constructor() { super('Grain', `uniform float uG, uT; float gh(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
void mainImage(const in vec4 i, const in vec2 uv, out vec4 o){ vec2 p = uv*resolution; float n = gh(p + uT*61.) + gh(p*.71 + uT*37. + 9.) - 1.; float l = sqrt(max(dot(i.rgb, vec3(.3, .6, .1)), 0.)); vec3 c = sqrt(max(i.rgb, 0.)) + n*uG*(.35 + .65*(1. - l))*smoothstep(0., .08, l + .02); o = vec4(max(c, 0.)*max(c, 0.), i.a); }`, { blendFunction: BlendFunction.NORMAL, attributes: EffectAttribute.NONE, uniforms: new Map<string, THREE.Uniform>([['uG', new THREE.Uniform(0.03)], ['uT', new THREE.Uniform(0)]]) }); }
}

export class Post {
  readonly composer: EffectComposer; readonly lens: LensPass; private print = new PrintEffect(); private grain = new GrainEffect(); private bloom: BloomEffect; private ao: any; private t = 0;
  constructor(private renderer: THREE.WebGLRenderer, scene: THREE.Scene, private cam: THREE.PerspectiveCamera, readonly q: Quality) {
    const c = (this.composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 }));
    c.addPass(new RenderPass(scene, cam));
    if (q !== 'low') {
      const ao = (this.ao = new N8AOPostPass(scene, cam, 2, 2)); Object.assign(ao.configuration, { aoRadius: 0.55, distanceFalloff: 0.6, intensity: 2.6, gammaCorrection: false, halfRes: q === 'medium', depthAwareUpsampling: true, aoSamples: q === 'high' ? 16 : 8, denoiseSamples: q === 'high' ? 8 : 4, denoiseRadius: 8, transparencyAware: false });
      ao.configuration.color.set(0.02, 0.008, 0.0); c.addPass(ao);
    }
    this.lens = new LensPass(cam, q === 'high' ? 64 : q === 'medium' ? 28 : 0, 0.5); c.addPass(this.lens);
    this.bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1.4, luminanceSmoothing: 0.5, intensity: 0.5, radius: 0.72, levels: q === 'low' ? 5 : 7, blendFunction: BlendFunction.ADD });
    c.addPass(new EffectPass(cam, this.bloom, this.print));
    c.addPass(q === 'low' ? new EffectPass(cam, new FXAAEffect()) : new EffectPass(cam, new SMAAEffect({ preset: q === 'high' ? SMAAPreset.HIGH : SMAAPreset.MEDIUM })));
    c.addPass(new EffectPass(cam, this.grain));
  }
  setGrade(g: TrackDef['grade']) {
    const u = this.print.uniforms; u.get('uExp')!.value = g.exposure * 1.25; u.get('uSat')!.value = g.saturation; u.get('uVig')!.value = g.vignette; (u.get('uLift')!.value as THREE.Vector3).set(...g.lift); (u.get('uGain')!.value as THREE.Vector3).set(...g.gain); (u.get('uTint')!.value as THREE.Color).set(g.focusTint ?? '#ffffff');
    this.bloom.intensity = g.bloom * 1.3; this.bloom.luminanceMaterial.threshold = 1.7 / g.exposure;
  }
  focus(dist: number, half: number, strength: number, blur: number) { this.blur = blur; this.lens.u.uF.value.set(dist, half, 0.024 * strength * blur, (this.q === 'high' ? 0.017 : 0.012) * blur); }
  private blur = 1;
  setSize(w: number, h: number) { this.composer.setSize(w, h, false); }
  render(dt: number, fx: { boost: number; fade: number }) {
    this.t = (this.t + dt) % 10; this.grain.uniforms.get('uT')!.value = Math.floor(this.t * 24) / 24; this.print.uniforms.get('uFade')!.value = 1 - THREE.MathUtils.clamp(fx.fade, 0, 1);
    this.lens.u.uCA.value = this.q === 'low' ? 0.003 : 0.006 + fx.boost * 0.02; this.lens.u.uBoost.value = this.q === 'low' ? 0 : fx.boost * this.blur; this.composer.render(dt);
  }
  dispose() { this.composer.dispose(); }
}
