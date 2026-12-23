/** Lighting glue: every lit material in the game goes through `patch()`, which replaces three's ambient/shadow terms with
 *  baked light, a two-layer PCSS key shadow, table-aware reflections and contact occlusion. */
import * as THREE from 'three';
import type { Quality } from '../types';

const blackTex = (v = 0, a = 255) => { const t = new THREE.DataTexture(new Uint8Array([v, v, v, a]), 1, 1); t.needsUpdate = true; return t; };
export const BLACK = blackTex(0, 0);
export const WHITE = blackTex(255);
const farDepth = () => { const t = new THREE.DataTexture(new Float32Array([1]), 1, 1, THREE.RedFormat, THREE.FloatType); t.needsUpdate = true; return t; };
export const FAR = farDepth();

/** Uniform objects shared by reference between all patched programs. */
export const U = {
  sSMap: { value: FAR as THREE.Texture }, sSMat: { value: new THREE.Matrix4() }, sSK: { value: new THREE.Vector2(0.01, 0.01) },
  sDMap: { value: FAR as THREE.Texture }, sDMat: { value: new THREE.Matrix4() }, sDK: { value: new THREE.Vector2(0.01, 0.01) },
  sNF: { value: new THREE.Vector4(1, 50, 0, 0) },            // near, far, sun?, enabled
  sKeyPos: { value: new THREE.Vector3(0, 10, 0) }, sKeyAxis: { value: new THREE.Vector3(0, 1, 0) }, sKeyCol: { value: new THREE.Color(0, 0, 0) }, sKeyCone: { value: new THREE.Vector2(0.5, 0.9) },
  sLM: { value: BLACK as THREE.Texture }, sTbl: { value: new THREE.Vector4(30, 16, 1 / 30, 1 / 16) }, sLMLod: { value: 3 },
  sAlb: { value: WHITE as THREE.Texture }, sAlbMean: { value: new THREE.Color(0.3, 0.2, 0.1) }, sTile: { value: 8 },
  sEnvLum: { value: 0.2 },
  sCMap: { value: FAR as THREE.Texture }, sCBox: { value: new THREE.Vector4(0, 0, 0.1, 0) },   // cx, cz, 1/size, enabled
  sRefl: { value: BLACK as THREE.Texture }, sReflD: { value: FAR as THREE.Texture }, sReflMat: { value: new THREE.Matrix4() }, sReflP: { value: new THREE.Vector4(0, 1, 0.05, 100) }, // on, height px, near, far
  sBake: { value: BLACK as THREE.Texture }, sBakeR: { value: 1 },
  sTime: { value: 0 },
};

const TAPS: Record<Quality, [number, number]> = { low: [0, 6], medium: [6, 10], high: [12, 20] };
let quality: Quality = 'high';
const registry = new Set<THREE.Material>();
export function setMaterialQuality(q: Quality) { if (q === quality) return; quality = q; for (const m of registry) m.needsUpdate = true; }
export const materialQuality = () => quality;

export const NOISE = /* glsl */`
float sH(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float sN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(sH(i), sH(i+vec2(1,0)), f.x), mix(sH(i+vec2(0,1)), sH(i+vec2(1,1)), f.x), f.y); }
float sFbm(vec2 p){ return sN(p)*.5 + sN(p*2.03+7.1)*.25 + sN(p*4.1+3.7)*.125 + sN(p*8.3+1.3)*.0625; }
`;

/** Key-light shadow lookup; also reused by the dust shader. */
export const SHADOW = /* glsl */`
uniform highp sampler2D sSMap; uniform mat4 sSMat; uniform vec2 sSK;
uniform highp sampler2D sDMap; uniform mat4 sDMat; uniform vec2 sDK;
uniform vec4 sNF; uniform vec3 sKeyPos, sKeyAxis, sKeyCol; uniform vec2 sKeyCone;
float sLin(float d){ return sNF.z > .5 ? mix(sNF.x, sNF.y, d) : sNF.x*sNF.y/(sNF.y - d*(sNF.y - sNF.x)); }
float sDepthOf(float z){ return sNF.z > .5 ? (z - sNF.x)/(sNF.y - sNF.x) : (sNF.y - sNF.x*sNF.y/z)/(sNF.y - sNF.x); }
float sOne(vec3 p){ vec4 c = sSMat * vec4(p, 1.); c.xyz /= c.w; if (any(lessThan(c.xy, vec2(0))) || any(greaterThan(c.xy, vec2(1)))) return 1.; return step(sDepthOf(sLin(c.z) - .03), textureLod(sSMap, c.xy, 0.).r); }
vec3 sKeyE(vec3 p){ // key irradiance / PI on an upward facing surface, unshadowed
  if (sNF.w < .5) return vec3(0);
  if (sNF.z > .5) return sKeyCol * max(sKeyAxis.y, 0.) * .31831;
  vec3 L = sKeyPos - p; float d2 = dot(L, L); L *= inversesqrt(d2);
  return sKeyCol * smoothstep(sKeyCone.x, sKeyCone.y, dot(L, sKeyAxis)) * max(L.y, 0.) / d2 * .31831;
}
`;

const COMMON = /* glsl */`
varying vec3 sW;
${NOISE}${SHADOW}
uniform sampler2D sLM; uniform vec4 sTbl; uniform float sLMLod;
uniform sampler2D sAlb; uniform vec3 sAlbMean; uniform float sTile; uniform float sEnvLum;
uniform highp sampler2D sCMap; uniform vec4 sCBox; uniform float sTime;
float sLum(vec3 c){ return dot(c, vec3(.2126, .7152, .0722)); }
vec2 sVogel(int i, float n, float phi){ float r = sqrt((float(i)+.5)/n), t = float(i)*2.39996323 + phi; return r*vec2(cos(t), sin(t)); }
float sIGN(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(.06711056, .00583715)))); }
float sPCSS(highp sampler2D map, vec3 c, vec2 K, float phi, float slope){
  if (any(lessThan(c, vec3(0))) || any(greaterThan(c, vec3(1)))) return 1.;
  float zr = sLin(c.z); vec2 px = 1.2/vec2(textureSize(map, 0)); vec2 rad = px*1.5;
  #if S_BLK > 0
    float zn = max(zr - 5., sNF.x); float span = sNF.z > .5 ? 5. : 1./zn - 1./zr;
    vec2 sr = max(K*span*.6, px*3.); float zb = 0., n = 0.;
    for (int i = 0; i < S_BLK; i++){ float d = textureLod(map, c.xy + sVogel(i, float(S_BLK), phi)*sr, 0.).r; float z = sLin(d); if (z < zr - .02) { zb += z; n += 1.; } }
    if (n < .5) return 1.;
    zb /= n; rad = clamp(K*(sNF.z > .5 ? zr - zb : 1./zb - 1./zr), px*1.2, sr*1.4);
  #endif
  float wr = rad.x/max(K.x, 1e-5)*(sNF.z > .5 ? .02 : .3);
  float ref = sDepthOf(zr - .008 - min(slope*wr, .12)); float s = 0.;
  for (int i = 0; i < S_PCF; i++) s += step(ref, textureLod(map, c.xy + sVogel(i, float(S_PCF), phi)*rad, 0.).r);
  return s/float(S_PCF);
}
float sKeyShadow(vec3 p, vec3 n){
  if (sNF.w < .5) return 1.;
  vec3 L = sNF.z > .5 ? sKeyAxis : normalize(sKeyPos - p); float nl = dot(n, L); if (nl <= 0.) return 0.;
  float slope = min(sqrt(1. - nl*nl)/max(nl, .15), 3.); p += n*(.010 + .012*slope);
  float phi = sIGN(gl_FragCoord.xy)*6.2831853;
  vec4 a = sSMat*vec4(p, 1.); float s = a.w > 0. ? sPCSS(sSMap, a.xyz/a.w, sSK, phi, slope) : 1.;
  #ifndef S_NODYN
  if (s > .003) { vec4 b = sDMat*vec4(p, 1.); if (b.w > 0.) s *= sPCSS(sDMap, b.xyz/b.w, sDK, phi + 1.7, slope); }
  #endif
  return s;
}
/** Occlusion from cars hovering millimetres above the table: gathered from a height map rendered from below. */
float sContact(vec3 p, float spread){
  if (sCBox.w < .5) return 1.; vec2 uv = (p.xz - sCBox.xy)*sCBox.z + .5; if (any(lessThan(uv, vec2(.02))) || any(greaterThan(uv, vec2(.98)))) return 1.;
  float o = 0., w = 0., phi = sIGN(gl_FragCoord.xy + 17.)*6.2831853;
  for (int i = 0; i < 10; i++){ vec2 v = sVogel(i, 10., phi); float r = length(v)*spread; float h = textureLod(sCMap, uv + v*spread*sCBox.z, 0.).r*.6 - .05 - p.y; float k = 1. - r/spread*.55; o += k*clamp(1. - h/(.07 + r*.9), 0., 1.); w += k; }
  return 1. - .92*pow(o/w, .85);
}
vec3 sProbe(vec3 p, vec3 n){
  vec2 uv = clamp((p.xz + n.xz*(.5 + p.y*.4))*sTbl.zw + .5, vec2(.01), vec2(.99));
  vec3 up = textureLod(sLM, uv, sLMLod).rgb; vec3 key = sKeyE(vec3(p.x, 0., p.z))*sOne(vec3(p.x + n.x*.35, .02, p.z + n.z*.35));
  vec3 tb = (up*.8 + key*.75)*sAlbMean; float h = n.y*.5 + .5;
  return mix(tb*mix(1., .35, smoothstep(.2, 0., p.y)), up*.92 + sEnvLum*.04, h);
}
/** Env reflection occluded by local light level, with the lit table standing in for the lower hemisphere. */
vec3 sSpec(vec3 env, vec3 nV, vec3 vV, float rough, float occ){
  vec3 r = transformDirectionByInverseViewMatrix(reflect(-vV, nV), viewMatrix);
  env *= occ; if (r.y > -.001) return env*mix(1., .75, smoothstep(.2, 0., r.y));
  float t = max(sW.y, 0.)/max(-r.y, .03); vec3 q = sW + r*t; vec2 uv = q.xz*sTbl.zw + .5; vec2 e = smoothstep(vec2(-.01), vec2(.01), uv)*smoothstep(vec2(1.01), vec2(.99), uv);
  float lod = 2. + rough*6. + log2(1. + t)*rough; vec3 alb = mix(textureLod(sAlb, q.xz/sTile, lod).rgb, sAlbMean, .25);
  vec3 tb = alb*(textureLod(sLM, uv, 1. + rough*3.).rgb + sKeyE(vec3(q.x, 0., q.z))*sOne(vec3(q.x, .02, q.z)));
  #ifdef S_DYN
    vec2 cu = (q.xz - sCBox.xy)*sCBox.z + .5; float ch = textureLod(sCMap, cu, 0.).r*.6 - .05; tb *= mix(1., .12 + .88*smoothstep(0., .35, t), step(ch, .5)*sCBox.w);
  #endif
  return mix(env*.3, tb, e.x*e.y*smoothstep(0., .12 + rough*.5, -r.y));
}
`;

export type Kind = 'static' | 'dyn' | 'surface' | 'ramp';
interface PatchOpts { baked?: boolean; vertexPars?: string; vertexMain?: string; fragPars?: string; map?: string; rough?: string; normal?: string; spec?: string; uniforms?: Record<string, { value: unknown }>; key: string }

/** kind 'surface': lies on the table, takes the lightmap at its own xz. */
export function patch<T extends THREE.MeshStandardMaterial>(m: T, kind: Kind, o: PatchOpts): T {
  registry.add(m); m.addEventListener('dispose', () => registry.delete(m));
  m.customProgramCacheKey = () => `sh-${kind}-${o.key}-${o.baked ? 1 : 0}-${quality}`;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, o.uniforms);
    const [blk, pcf] = TAPS[quality];
    const defs = `#define S_BLK ${blk}\n#define S_PCF ${pcf}\n#define S_Q ${quality === 'high' ? 2 : quality === 'medium' ? 1 : 0}\n${kind === 'dyn' ? '#define S_DYN\n' : ''}`;
    s.vertexShader = defs + s.vertexShader
      .replace('#include <clipping_planes_pars_vertex>', `#include <clipping_planes_pars_vertex>
varying vec3 sW;
${o.baked ? 'uniform highp sampler2D sBake; uniform float sBakeR; attribute float sOff; varying vec3 sB;' : ''}
${o.vertexPars ?? ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
{ vec4 wp = vec4(transformed, 1.);
#ifdef USE_INSTANCING
 wp = instanceMatrix*wp;
#endif
 sW = (modelMatrix*wp).xyz; }
${o.baked ? 'int sId = gl_VertexID + int(sOff + .5); sB = texelFetch(sBake, ivec2(sId & 2047, sId >> 11), 0).rgb; sB *= sB*sBakeR;' : ''}
${o.vertexMain ?? ''}`);
    const L = THREE.ShaderChunk.lights_fragment_begin
      .replace('getSpotLightInfo( spotLight, geometryPosition, directLight );', `getSpotLightInfo( spotLight, geometryPosition, directLight );
		#if UNROLLED_LOOP_INDEX == 0
		directLight.color *= sKey;
		#endif`)
      .replace('getDirectionalLightInfo( directionalLight, directLight );', `getDirectionalLightInfo( directionalLight, directLight );
		#if UNROLLED_LOOP_INDEX == 0
		directLight.color *= sKey;
		#endif`);
    const irr = o.baked ? 'sB' : kind === 'surface' ? 'textureLod(sLM, sUvT, 0.).rgb' : 'sProbe(sW, sNw)';
    s.fragmentShader = defs + s.fragmentShader
      .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>\n${COMMON}${o.baked ? 'varying vec3 sB;' : ''}\n${o.fragPars ?? ''}`)
      .replace('#include <map_fragment>', o.map ?? '#include <map_fragment>')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + (o.rough ?? ''))
      .replace('#include <normal_fragment_maps>', o.normal ?? '#include <normal_fragment_maps>')
      .replace('#include <lights_fragment_begin>', `
vec3 sNw = normalize(transformNormalByInverseViewMatrix(normal, viewMatrix)); vec2 sUvT = sW.xz*sTbl.zw + .5;
float sKey = sKeyShadow(sW, ${kind === 'surface' ? 'vec3(0., 1., 0.)' : 'normalize(transformNormalByInverseViewMatrix(nonPerturbedNormal, viewMatrix))'});
float sAO = 1.;
${kind === 'surface' ? 'if (sW.y > -.05) { sAO = sContact(sW, .17); sKey *= mix(1., sAO, .45); }' : kind === 'ramp' ? 'sAO = sContact(vec3(sW.x, max(sW.y - .02, 0.), sW.z), .15); sKey *= mix(1., sAO, .4);' : ''}
vec3 sIrr = ${irr}; float sOcc = clamp(sLum(sIrr)/max(sEnvLum, 1e-4)*.9 + .08, .08, 1.);
${L}`)
      .replace('#include <lights_fragment_maps>', `
#if defined( RE_IndirectDiffuse )
  irradiance += PI*sIrr*sAO;
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
  ${o.spec ?? `radiance += sSpec(getIBLRadiance(geometryViewDir, geometryNormal, material.roughness), geometryNormal, geometryViewDir, material.roughness, sOcc)*mix(1., sAO, .7);
  #ifdef USE_CLEARCOAT
  clearcoatRadiance += sSpec(getIBLRadiance(geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness), geometryClearcoatNormal, geometryViewDir, material.clearcoatRoughness, max(sOcc, .35))*mix(1., sAO, .7);
  #endif`}
#endif`);
  };
  m.needsUpdate = true;
  return m;
}

/** Static glTF material -> patched (cached by caller). Transmission becomes cheap alpha glass. */
export function staticMaterial(src: THREE.Material, baked: boolean): THREE.Material {
  const s = src as THREE.MeshPhysicalMaterial; if (!s.isMeshStandardMaterial) return src;
  if (/flame/i.test(s.name)) { // glow cards: unlit, additive; alpha is left alone so the planar mirror sees no black card
    const f = new THREE.MeshBasicMaterial({ name: s.name, map: s.emissiveMap ?? s.map, side: THREE.DoubleSide, transparent: true, depthWrite: false, fog: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    f.color.copy(s.emissive).multiplyScalar(6); f.forceSinglePass = true; return f;
  }
  const m = new THREE.MeshStandardMaterial(); THREE.MeshStandardMaterial.prototype.copy.call(m, s);
  if (/glass/i.test(s.name) && s.transparent) { // clear panes over dials etc. (BLEND only: 'magnifying_glass_01' is an opaque frame, bottles are tinted transmission)
    m.map = null; m.color.setRGB(1, 1, 1); m.transparent = true; m.opacity = 0.1; m.depthWrite = false; m.forceSinglePass = true; m.metalness = 0; m.metalnessMap = m.roughnessMap = m.normalMap = null; m.roughness = 0.04; m.envMapIntensity = 3;
  } else if (s.transmission > 0) { m.transparent = true; m.opacity = 0.62; m.roughness = Math.min(m.roughness, 0.08); m.metalness = 0; m.depthWrite = true; m.userData.caster = true; m.envMapIntensity = 1.6; m.side = THREE.FrontSide; }
  else if (m.transparent) { m.opacity = Math.min(m.opacity, 1); m.depthWrite = false; m.forceSinglePass = true; m.envMapIntensity = 1.5; }
  if (m.alphaTest > 0) m.alphaTest = 0.5;
  m.name = src.name; aniso(m, 8);
  return patch(m, 'static', { baked, key: 'prop' });
}

export function aniso(m: THREE.MeshStandardMaterial, n: number) { for (const t of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap]) if (t && t.anisotropy < n) { t.anisotropy = n; t.needsUpdate = true; } }

/** Car / debris materials. Keeps name + maps; specialises by contract material name. */
export function dynamicMaterial(src: THREE.Material): THREE.Material {
  if (src.userData.shDyn) return src;
  const s = src as THREE.MeshPhysicalMaterial; if (!s.isMeshStandardMaterial) return src;
  const n = (src.name || '').toLowerCase(); let m: THREE.MeshStandardMaterial; let key = 'std';
  if (n.startsWith('paint')) {
    const p = new THREE.MeshPhysicalMaterial(); THREE.MeshStandardMaterial.prototype.copy.call(p, s);
    p.clearcoat = 1; p.clearcoatRoughness = 0.035; p.metalness = Math.min(s.metalness, 0.35); p.roughness = s.roughnessMap ? s.roughness : THREE.MathUtils.clamp(s.roughness, 0.32, 0.55); m = p; key = 'paint';
  } else {
    m = new THREE.MeshStandardMaterial(); THREE.MeshStandardMaterial.prototype.copy.call(m, s);
    if (n.startsWith('glass') || s.transmission > 0) {
      const dark = m.map ? m.color : m.color.lerp(new THREE.Color(0.015, 0.02, 0.022), 0.75);
      m.color.copy(dark); m.transparent = true; m.opacity = 0.55; m.roughness = 0.03; m.metalness = 0; m.depthWrite = true; m.envMapIntensity = 1.8; m.side = THREE.FrontSide; m.userData.caster = true; key = 'glass';
    } else if (n.startsWith('chrome')) { m.metalness = 1; if (!m.roughnessMap) m.roughness = 0.09; if (!m.map) m.color.setRGB(0.86, 0.87, 0.88); m.envMapIntensity = 1.15; key = 'chrome'; }
    else if (n.startsWith('rubber')) { m.metalness = 0; if (!m.roughnessMap) m.roughness = 0.72; if (!m.map && m.color.r > 0.08) m.color.setRGB(0.028, 0.027, 0.026); key = 'rubber'; }
    else if (n.startsWith('headlight')) { m.roughness = Math.min(m.roughness, 0.15); m.emissive.setRGB(1, 0.86, 0.6); m.emissiveIntensity = 1.6; }
    else if (n.startsWith('taillight')) { m.roughness = Math.min(m.roughness, 0.2); m.emissive.setRGB(1, 0.05, 0.02); m.emissiveIntensity = 0.7; }
  }
  m.name = src.name; m.userData = { ...src.userData, ...m.userData, shDyn: true }; aniso(m, 8);
  return patch(m, 'dyn', { key });
}
