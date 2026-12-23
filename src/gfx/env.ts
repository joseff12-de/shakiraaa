/** Environment: HDRI + the track's own lamps/windows painted in as emitters (so they show up in clearcoat and chrome), prefiltered once. */
import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import type { LightDef, TrackDef } from '../types';

export interface Env { target: THREE.WebGLRenderTarget; lum: number; mean: THREE.Color; dispose(): void }

function softbox(l: LightDef, asKey: boolean): THREE.Mesh | null {
  const p = new THREE.Vector3(...l.pos), t = new THREE.Vector3(...(l.target ?? [0, 0, 0])); let dir = p.clone(), dist = p.length(), w = 0.9, h = 0.9, rad = 0; let round = true;
  if (l.type === 'area') { [w, h] = l.size ?? [4, 4]; rad = l.intensity; round = false; }
  else if (l.type === 'sun') { dir = p.clone().sub(t).normalize(); dist = 26; dir.multiplyScalar(dist); w = 7; h = 9; rad = Math.min(24, l.intensity * 2.2); round = false; }
  else { w = h = l.type === 'spot' ? 1.5 : 0.8; rad = Math.min(140, l.intensity / (Math.PI * (w / 2) ** 2)); if (asKey) rad = Math.min(rad, 40); }
  if (rad <= 0) return null;
  const cols = !round && l.gobo ? 2 : 1, rows = !round && l.gobo ? 3 : 1;
  const m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false, uniforms: { c: { value: new THREE.Color(l.color).multiplyScalar(rad) }, r: { value: round ? 1 : 0 }, n: { value: new THREE.Vector2(cols, rows) } },
    vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'varying vec2 v; uniform vec3 c; uniform float r; uniform vec2 n; void main(){ vec2 q = v*2.-1.; float a = r > .5 ? smoothstep(1., .55, length(q)) : smoothstep(1., .9, abs(q.x))*smoothstep(1., .9, abs(q.y)); vec2 g = abs(fract(v*n) - .5); if (n.x > 1.5) a *= smoothstep(.47, .44, g.x)*smoothstep(.47, .44, g.y); gl_FragColor = vec4(c*(.75 + .25*v.y), a); }' });
  const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); o.position.copy(dir); o.lookAt(l.type === 'area' ? t : new THREE.Vector3()); return o;
}

export async function loadEnv(renderer: THREE.WebGLRenderer, def: TrackDef, base: string, size: number): Promise<Env> {
  const sc = new THREE.Scene(); const junk: { dispose(): void }[] = []; let mean = new THREE.Color(0.35, 0.3, 0.26);
  const geo = new THREE.SphereGeometry(90, 48, 32); junk.push(geo);
  try {
    const t = await new HDRLoader().setDataType(THREE.HalfFloatType).loadAsync(`${base}assets/env/${def.lights.env.file}`);
    t.mapping = THREE.UVMapping; t.colorSpace = THREE.LinearSRGBColorSpace; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; junk.push(t);
    const d = t.image.data as Uint16Array, w = t.image.width, h = t.image.height; let r = 0, g = 0, b = 0, ws = 0; const f = THREE.DataUtils.fromHalfFloat;
    for (let y = 0; y < h; y += 8) { const c = Math.sin(Math.PI * (y + 0.5) / h); for (let x = 0; x < w; x += 8) { const i = (y * w + x) * 4; r += f(d[i]) * c; g += f(d[i + 1]) * c; b += f(d[i + 2]) * c; ws += c; } }
    mean = new THREE.Color(r / ws, g / ws, b / ws);
    const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { t: { value: t }, k: { value: def.lights.env.intensity }, a: { value: THREE.MathUtils.degToRad(def.lights.env.rotY) } },
      vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec3 d; uniform sampler2D t; uniform float k, a; void main(){ vec3 n = normalize(d); float c = cos(a), s = sin(a); n = vec3(c*n.x - s*n.z, n.y, s*n.x + c*n.z);
        vec2 uv = vec2(atan(n.z, n.x)*.15915494 + .5, asin(clamp(n.y, -1., 1.))*.31830989 + .5); gl_FragColor = vec4(min(textureLod(t, uv, 0.).rgb, vec3(120.))*k, 1.); }` });
    junk.push(m); const s = new THREE.Mesh(geo, m); s.renderOrder = -1; sc.add(s);
  } catch (e) {
    console.warn('env missing', e); const m = new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: {}, vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec3 d; void main(){ float h = normalize(d).y*.5+.5; gl_FragColor = vec4(mix(vec3(.05,.03,.02), vec3(.12,.11,.12), h), 1.); }' }); junk.push(m); sc.add(new THREE.Mesh(geo, m));
  }
  mean.multiplyScalar(def.lights.env.intensity);
  const add = (l: LightDef, k: boolean) => { const o = softbox(l, k); if (o) { sc.add(o); junk.push(o.geometry, o.material as THREE.Material); } };
  def.lights.fills.forEach((l) => add(l, false)); add(def.lights.key, true);
  const pm = new THREE.PMREMGenerator(renderer), target = pm.fromScene(sc, 0, 0.1, 200, { size, position: new THREE.Vector3(0, 0.6, 0) }) as THREE.WebGLRenderTarget; pm.dispose();
  junk.forEach((j) => j.dispose());
  return { target, mean, lum: mean.r * 0.2126 + mean.g * 0.7152 + mean.b * 0.0722, dispose: () => target.dispose() };
}
