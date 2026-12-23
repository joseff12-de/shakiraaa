/** The photographic stage: table, props, light, lens. See docs/CONTRACT.md. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PropManifest, PropPlacement, Quality, TrackDef } from '../types';
import { loadEnv, type Env } from './env';
import { BLACK, dynamicMaterial, FAR, patch, setMaterialQuality, staticMaterial, U, WHITE } from './materials';
import { Post } from './post';
import { buildRoad, type RoadBuild } from './road';
import { buildRoom, type Room } from './room';

const CFG = {
  low: { dpr: 1.25, stat: 2048, dyn: 1024, contact: 256, env: 256, lm: 1024, dust: 0, refl: 0 },
  medium: { dpr: 1.5, stat: 3072, dyn: 1536, contact: 512, env: 256, lm: 2048, dust: 260, refl: 0.4 },
  high: { dpr: 2, stat: 4096, dyn: 2048, contact: 768, env: 512, lm: 3072, dust: 520, refl: 0.5 },
} as const;
const CASTER = 3, FOLLOW = 6.5, rad = THREE.MathUtils.degToRad;
const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
interface Bake { props: { asset: string; meshes: { offset: number; count: number }[] }[]; propsRange: number; range: number; table: { file: string; range: number } }

export function propMatrix(p: PropPlacement, out = new THREE.Matrix4()): THREE.Matrix4 {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rad(p.rotY ?? 0)); if (p.rot) q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(rad(p.rot[0]), rad(p.rot[1]), rad(p.rot[2]))));
  const s = p.scale ?? 1; return out.compose(new THREE.Vector3(...p.pos), q, new THREE.Vector3(s, s, s));
}
const depthTarget = (n: number) => { const t = new THREE.WebGLRenderTarget(n, n, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, type: THREE.UnsignedByteType }); t.depthTexture = new THREE.DepthTexture(n, n, THREE.UnsignedIntType); t.depthTexture.minFilter = t.depthTexture.magFilter = THREE.NearestFilter; return t; };

export class Stage {
  readonly renderer: THREE.WebGLRenderer; readonly scene = new THREE.Scene(); readonly camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.05, 260); readonly dynamicRoot = new THREE.Group();
  fx = { boost: 0, shake: 0, fade: 0 };
  /** Background blur from the settings: 0 = everything sharp, 1 = full macro lens. */ blur = 0.2;
  private q: Quality; private post: Post; private def: TrackDef | null = null; private env: Env | null = null; private road: RoadBuild | null = null; private room: Room | null = null;
  private staticRoot = new THREE.Group(); private tableRoot = new THREE.Group(); private keyLight: THREE.SpotLight | THREE.DirectionalLight | null = null; private junk: { dispose(): void }[] = [];
  private depthScene = new THREE.Scene(); private depthMat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  private statRT: THREE.WebGLRenderTarget; private dynRT: THREE.WebGLRenderTarget; private conRT: THREE.WebGLRenderTarget; private reflRT: THREE.WebGLRenderTarget;
  private statCam = new THREE.Camera(); private dynCam = new THREE.Camera(); private conCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 0.6); private mirror = new THREE.PerspectiveCamera();
  private rect = { l: -1, r: 1, b: -1, t: 1, n: 1, f: 50, sun: false, size: 0.2 }; private statDirty = true;
  private focus = new THREE.Vector3(0, 0, 0); private focusK = 0.6; private hasFocus = false;
  private lmCpu: { w: number; h: number; d: Float32Array } | null = null; private loader = new GLTFLoader(); private gen = 0;
  private adaptive = !new URLSearchParams(location.search).has('fixed'); private scaleDpr = 1; private ema = 16; private cool = 0; private w = 0; private h = 0; private clock = 0;

  constructor(readonly canvas: HTMLCanvasElement, quality: Quality) {
    this.q = quality; setMaterialQuality(quality);
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, depth: false, powerPreference: 'high-performance' }));
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.NoToneMapping; r.shadowMap.enabled = false; r.info.autoReset = false; r.setClearColor(0x000000, 1);
    this.camera.layers.enable(1); this.camera.position.set(0, 6, 12); this.camera.lookAt(0, 0, 0);
    this.scene.add(this.staticRoot, this.tableRoot, this.dynamicRoot); this.dynamicRoot.name = 'dynamic'; this.depthScene.overrideMaterial = this.depthMat; this.depthScene.matrixWorldAutoUpdate = false;
    for (const c of [this.statCam, this.dynCam, this.conCam]) c.matrixAutoUpdate = false;
    this.dynCam.layers.set(CASTER); this.conCam.layers.set(CASTER); this.conCam.up.set(0, 0, 1);
    const c = CFG[quality]; this.statRT = depthTarget(c.stat); this.dynRT = depthTarget(c.dyn); this.conRT = depthTarget(c.contact); this.reflRT = this.makeRefl(); this.post = new Post(r, this.scene, this.camera, quality); this.resize();
  }
  private makeRefl() { const t = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter }); t.depthTexture = new THREE.DepthTexture(2, 2, THREE.UnsignedIntType); return t; }

  setQuality(q: Quality) {
    if (q === this.q) return; this.q = q; setMaterialQuality(q); const c = CFG[q]; for (const t of [this.statRT, this.dynRT, this.conRT, this.reflRT]) { t.depthTexture?.dispose(); t.dispose(); }
    this.statRT = depthTarget(c.stat); this.dynRT = depthTarget(c.dyn); this.conRT = depthTarget(c.contact); this.reflRT = this.makeRefl(); this.statDirty = true; this.scaleDpr = 1;
    this.post.dispose(); this.post = new Post(this.renderer, this.scene, this.camera, q); if (this.def) this.post.setGrade(this.def.grade); if (this.room) this.room.dust.visible = c.dust > 0; this.w = 0; this.resize();
  }
  resize() {
    const el = this.canvas.parentElement, w = Math.max(2, this.canvas.clientWidth || el?.clientWidth || innerWidth), h = Math.max(2, this.canvas.clientHeight || el?.clientHeight || innerHeight), pr = Math.min(devicePixelRatio || 1, CFG[this.q].dpr) * this.scaleDpr;
    if (w === this.w && h === this.h && Math.abs(pr - this.renderer.getPixelRatio()) < 1e-3) return; this.w = w; this.h = h;
    this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h, false); this.post.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    const k = CFG[this.q].refl; if (k) this.reflRT.setSize(Math.max(2, Math.round(w * pr * k)), Math.max(2, Math.round(h * pr * k)));
  }
  setFocus(p: THREE.Vector3, strength: number) { this.focus.copy(p); this.focusK = strength; this.hasFocus = true; }
  makeDynamicMaterial(m: THREE.Material) { return dynamicMaterial(m); }
  /** Ambient radiance of a white diffuse surface lying on the table at (x, z). */
  ambientAt(x: number, z: number): THREE.Color {
    const L = this.lmCpu, t = this.def?.table; if (!L || !t) return new THREE.Color(0.2, 0.17, 0.15); const cl = THREE.MathUtils.clamp;
    const u = cl((x / t.w + 0.5) * L.w - 0.5, 0, L.w - 1.001), v = cl((z / t.d + 0.5) * L.h - 0.5, 0, L.h - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, o = [0, 0, 0];
    for (let c = 0; c < 3; c++) { const g = (m: number, n: number) => L.d[(Math.min(n, L.h - 1) * L.w + Math.min(m, L.w - 1)) * 3 + c]; o[c] = (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b; }
    return new THREE.Color(o[0], o[1], o[2]);
  }

  // ---------------------------------------------------------------- loading
  async loadTrack(def: TrackDef, manifest: PropManifest, onProgress?: (p: number) => void): Promise<void> {
    const my = ++this.gen; this.unload(); this.def = def; let done = 0; const assets = [...new Set(def.props.map((p) => p.asset))], total = assets.length + 4, tick = () => onProgress?.(Math.min(0.98, ++done / total));
    U.sTbl.value.set(def.table.w, def.table.d, 1 / def.table.w, 1 / def.table.d); U.sTile.value = def.table.tile;
    const c = CFG[this.q]; const tl = new THREE.TextureLoader(), T = async (u: string, srgb: boolean) => { const t = await tl.loadAsync(u); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.flipY = false; t.anisotropy = this.q === 'low' ? 4 : 12; this.junk.push(t); return t; };
    const sdir = (s: string) => `${base}assets/surfaces/${s}/`, surf = async (s: string) => { const [diff, nor, rough] = await Promise.all([T(sdir(s) + 'diff.webp', true), T(sdir(s) + 'nor.webp', false), T(sdir(s) + 'rough.webp', false)]); return { diff, nor, rough }; };
    const [env, sf, bake, wood] = await Promise.all([
      loadEnv(this.renderer, def, base, c.env).finally(tick), surf(def.table.surface).finally(tick), this.loadBake(def, c.lm).finally(tick),
      (def.ramps.length ? surf('plywood').catch(() => null) : Promise.resolve(null)).finally(tick)]);
    if (my !== this.gen) { env.dispose(); return; }
    this.env = env; this.scene.environment = env.target.texture; this.scene.environmentIntensity = 1; U.sEnvLum.value = Math.max(env.lum, 1e-3); U.sAlb.value = sf.diff; U.sAlbMean.value.copy(meanColor(sf.diff.image as CanvasImageSource));
    this.setupKey(def); if (!bake) this.fallbackLight(def, env);
    this.road = buildRoad(def, wood); this.buildTable(def, sf, this.road.mask);
    for (const o of [...this.road.group.children]) (o as THREE.Mesh).isMesh ? this.tableRoot.add(o) : this.staticRoot.add(o); // ramps cast + reflect
    this.room = buildRoom(def, env.target.texture, c.dust || 1); this.room.dust.visible = c.dust > 0; this.tableRoot.add(this.room.group);
    let next = 0; await Promise.all(Array.from({ length: 6 }, async () => { while (next < assets.length) { const id = assets[next++]; try { await this.addProp(id, def, manifest, bake, my); } catch (e) { console.warn('prop failed', id, e); } tick(); } }));
    if (my !== this.gen) return; this.statDirty = true; this.post.setGrade(def.grade); this.hasFocus = false; onProgress?.(1);
  }
  private unload() {
    for (const r of [this.staticRoot, this.tableRoot]) { r.traverse((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose()); r.clear(); }
    this.junk.forEach((j) => j.dispose()); this.junk = []; this.road?.dispose(); this.room?.dispose(); this.env?.dispose(); this.road = this.room = this.env = null; if (this.keyLight) { this.scene.remove(this.keyLight, this.keyLight.target); this.keyLight.dispose(); this.keyLight = null; }
    U.sLM.value = U.sBake.value = BLACK; U.sAlb.value = WHITE; U.sSMap.value = U.sDMap.value = U.sCMap.value = FAR; U.sNF.value.w = 0; this.lmCpu = null;
  }
  private async addProp(id: string, def: TrackDef, manifest: PropManifest, bake: Bake | null, my: number) {
    const list = def.props.map((p, i) => ({ p, i })).filter((e) => e.p.asset === id), gltf = await this.loader.loadAsync(`${base}assets/props/${manifest[id]?.file ?? id + '.glb'}`);
    const meshes: THREE.Mesh[] = []; gltf.scene.updateMatrixWorld(true); gltf.scene.traverse((o) => (o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh));
    const kill = () => meshes.forEach((m) => { m.geometry.dispose(); texturesOf(m.material as THREE.Material).forEach((t) => t.dispose()); }); if (my !== this.gen) return kill();
    const baked = !!bake && list.every((e) => bake.props[e.i]?.asset === id && bake.props[e.i].meshes.length === meshes.length && meshes.every((m, k) => bake.props[e.i].meshes[k].count === m.geometry.attributes.position.count)); if (bake && !baked) console.warn('bake mismatch', id);
    const mats = new Map<THREE.Material, THREE.Material>(), mx = new THREE.Matrix4();
    meshes.forEach((m, k) => {
      const src = m.material as THREE.Material; let mat = mats.get(src); if (!mat) { mat = staticMaterial(src, baked); mats.set(src, mat); this.junk.push(mat); }
      const g = m.geometry; if (baked) g.setAttribute('sOff', new THREE.InstancedBufferAttribute(new Float32Array(list.map((e) => bake!.props[e.i].meshes[k].offset)), 1));
      const im = new THREE.InstancedMesh(g, mat, list.length); list.forEach((e, n) => im.setMatrixAt(n, mx.multiplyMatrices(propMatrix(e.p), m.matrixWorld))); im.computeBoundingSphere(); im.name = id; im.castShadow = !mat.transparent || !!mat.userData.caster; if (mat.transparent) im.renderOrder = 5; this.staticRoot.add(im);
    });
    this.junk.push({ dispose: kill });
  }
  private async loadBake(def: TrackDef, maxW: number): Promise<Bake | null> {
    const dir = `${base}assets/baked/${def.id}/`; const r = await fetch(dir + 'bake.json').catch(() => null); if (!r?.ok || !(r.headers.get('content-type') ?? 'json').includes('json')) return null;
    try {
      const b = (await r.json()) as Bake, [bin, img] = await Promise.all([fetch(dir + 'props.bin').then((x) => x.arrayBuffer()), new THREE.ImageLoader().loadAsync(dir + (b.table.file ?? 'table.webp'))]);
      const rows = Math.max(1, Math.ceil(bin.byteLength / 4 / 2048)), data = new Uint8Array(rows * 2048 * 4); data.set(new Uint8Array(bin)); const t = new THREE.DataTexture(data, 2048, rows); t.needsUpdate = true; this.junk.push(t); U.sBake.value = t; U.sBakeR.value = b.propsRange;
      const w = Math.min(img.width, maxW), h = Math.round(w * img.height / img.width); this.decodeLightmap(img, w, h, b.table.range ?? b.range);
      const cw = 192, ch = Math.max(8, Math.round(cw * h / w)), cv = document.createElement('canvas'); cv.width = cw; cv.height = ch; const g = cv.getContext('2d', { willReadFrequently: true })!; g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, cw, ch); const px = g.getImageData(0, 0, cw, ch).data, d = new Float32Array(cw * ch * 3); for (let i = 0; i < cw * ch; i++) for (let k = 0; k < 3; k++) d[i * 3 + k] = (px[i * 4 + k] / 255) ** 2 * (b.table.range ?? b.range); this.lmCpu = { w: cw, h: ch, d };
      return b;
    } catch (e) { console.warn('bake unreadable', e); return null; }
  }
  /** sqrt-encoded 8 bit -> linear half float with mips, so probes can sample any blur level. */
  private decodeLightmap(img: TexImageSource & { width: number; height: number }, w: number, h: number, range: number) {
    const s = new THREE.Texture(img as HTMLImageElement); s.flipY = false; s.colorSpace = THREE.NoColorSpace; s.generateMipmaps = false; s.minFilter = THREE.LinearFilter; s.needsUpdate = true;
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    const m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { t: { value: s }, r: { value: range } }, vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: 'varying vec2 v; uniform sampler2D t; uniform float r; void main(){ vec3 c = texture2D(t, v).rgb; gl_FragColor = vec4(c*c*r, 1.); }' });
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m), sc = new THREE.Scene(); q.frustumCulled = false; sc.add(q); this.renderer.setRenderTarget(rt); this.renderer.render(sc, new THREE.Camera()); this.renderer.setRenderTarget(null); s.dispose(); m.dispose(); q.geometry.dispose();
    this.junk.push(rt); U.sLM.value = rt.texture; U.sLMLod.value = Math.max(0, Math.log2(w / 48));
  }
  /** No bake yet: analytic, unshadowed fills on a coarse grid. */
  private fallbackLight(def: TrackDef, env: Env) {
    const w = 64, h = Math.round(64 * def.table.d / def.table.w), cv = new Float32Array(w * h * 4), cpu = new Float32Array(w * h * 3), L = new THREE.Vector3(), col = new THREE.Color();
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const x = ((i + 0.5) / w - 0.5) * def.table.w, z = ((j + 0.5) / h - 0.5) * def.table.d, o = [env.mean.r, env.mean.g, env.mean.b];
      for (const f of def.lights.fills) { col.set(f.color); L.set(...f.pos); const t = new THREE.Vector3(...(f.target ?? [0, 0, 0])); let e = 0; if (f.type === 'sun') { L.sub(t).normalize(); e = f.intensity * Math.max(L.y, 0) * (f.gobo ? 0.5 : 1); } else { const ax = L.clone().sub(t).normalize(); L.x -= x; L.z -= z; const d2 = L.lengthSq(); L.normalize(); e = f.intensity * Math.max(L.y, 0) / d2; if (f.type === 'spot') e *= THREE.MathUtils.smoothstep(L.dot(ax), Math.cos(rad(f.angle ?? 45)), Math.cos(rad((f.angle ?? 45) * (1 - (f.penumbra ?? 0))))); if (f.type === 'area') e *= Math.max(L.dot(ax), 0) * (f.size ?? [1, 1])[0] * (f.size ?? [1, 1])[1]; } e /= Math.PI; o[0] += col.r * e; o[1] += col.g * e; o[2] += col.b * e; }
      const k = (j * w + i); for (let q = 0; q < 3; q++) { cv[k * 4 + q] = cpu[k * 3 + q] = o[q]; } cv[k * 4 + 3] = 1;
    }
    const t = new THREE.DataTexture(cv, w, h, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; this.junk.push(t); U.sLM.value = t; U.sLMLod.value = 0; this.lmCpu = { w, h, d: cpu };
  }

  // ---------------------------------------------------------------- key light + shadow frusta
  private setupKey(def: TrackDef) {
    const k = def.lights.key, p = new THREE.Vector3(...k.pos), t = new THREE.Vector3(...(k.target ?? [0, 0, 0])), sun = k.type === 'sun', ang = rad(k.angle ?? 55), col = new THREE.Color(k.color);
    const l = sun ? new THREE.DirectionalLight(col, k.intensity) : new THREE.SpotLight(col, k.intensity, 0, ang, k.penumbra ?? 0.4, 2); l.position.copy(p); l.target.position.copy(t); this.keyLight = l; this.scene.add(l, l.target); // first light of its type => index 0 in the shader
    if (sun) p.copy(t).addScaledVector(new THREE.Vector3(...k.pos).sub(t).normalize(), 45);
    const cam = this.statCam, V = new THREE.Matrix4().lookAt(p, t, Math.abs(p.clone().sub(t).normalize().y) > 0.99 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0)).setPosition(p); cam.matrix.copy(V); cam.matrixWorld.copy(V); cam.matrixWorldInverse.copy(V).invert();
    const R = this.rect; Object.assign(R, { l: 1e9, r: -1e9, b: 1e9, t: -1e9, n: 1e9, f: 0, sun, size: sun ? 0.022 : 0.3 }); const v = new THREE.Vector3(), lim = sun ? 1e9 : Math.tan(Math.min(ang * 1.03, 1.45));
    for (const x of [-1, 1]) for (const z of [-1, 1]) for (const y of [0, 6]) { v.set(x * (def.table.w / 2 + 0.3), y, z * (def.table.d / 2 + 0.3)).applyMatrix4(cam.matrixWorldInverse); const d = Math.max(-v.z, 0.05), s = sun ? 1 : 1 / d; R.f = Math.max(R.f, d); if (-v.z < 0.6 && !sun) { R.l = R.b = -lim; R.r = R.t = lim; } R.l = Math.min(R.l, v.x * s); R.r = Math.max(R.r, v.x * s); R.b = Math.min(R.b, v.y * s); R.t = Math.max(R.t, v.y * s); }
    R.l = Math.max(R.l, -lim); R.r = Math.min(R.r, lim); R.b = Math.max(R.b, -lim); R.t = Math.min(R.t, lim); R.f += 1.5; R.n = sun ? 4 : Math.max(0.5, Math.min(1.2, R.f * 0.04));
    this.setProj(cam, R.l, R.r, R.b, R.t); shadowMatrix(cam, U.sSMat.value); U.sSK.value.set(R.size / (R.r - R.l), R.size / (R.t - R.b));
    U.sNF.value.set(R.n, R.f, sun ? 1 : 0, 1); U.sKeyPos.value.set(...k.pos); U.sKeyAxis.value.set(...k.pos).sub(t).normalize(); U.sKeyCol.value.copy(col).multiplyScalar(k.intensity); U.sKeyCone.value.set(Math.cos(ang), Math.cos(ang * (1 - (k.penumbra ?? 0.4))));
  }
  private setProj(cam: THREE.Camera, l: number, r: number, b: number, t: number) { const { n, f, sun } = this.rect; if (sun) cam.projectionMatrix.makeOrthographic(l, r, t, b, n, f); else cam.projectionMatrix.makePerspective(l * n, r * n, t * n, b * n, n, f); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); }
  private depthPass(rt: THREE.WebGLRenderTarget, cam: THREE.Camera, roots: THREE.Object3D[]) { const s = this.depthScene; s.children = roots; this.renderer.setRenderTarget(rt); this.renderer.clear(true, true, false); this.renderer.render(s, cam); s.children = []; }
  private staticShadow() {
    const hidden: THREE.Object3D[] = []; this.staticRoot.updateMatrixWorld(true); this.staticRoot.traverse((o) => { if ((o as THREE.Mesh).isMesh && !o.castShadow && o.visible) { o.visible = false; hidden.push(o); } }); const roots: THREE.Object3D[] = [this.staticRoot]; if (this.room?.gobo) { this.room.gobo.updateMatrixWorld(true); roots.push(this.room.gobo); }
    this.depthPass(this.statRT, this.statCam, roots); hidden.forEach((o) => (o.visible = true)); U.sSMap.value = this.statRT.depthTexture!; this.statDirty = false;
  }
  private dynamicShadow() {
    this.dynamicRoot.updateMatrixWorld(); let any = false;
    this.dynamicRoot.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; const mt = m.material as THREE.Material, c = m.castShadow || (!Array.isArray(mt) && !!mt.userData.shDyn && (!mt.transparent || !!mt.userData.caster)); if (c) { m.layers.enable(CASTER); any = true; } else m.layers.disable(CASTER); });
    if (!any || !this.rect.f) { U.sDMap.value = FAR; U.sCBox.value.w = 0; return; }
    const c = new THREE.Vector3(), e = this.camera.matrixWorld.elements, fx = -e[8], fz = -e[10], fl = Math.hypot(fx, fz) || 1; if (this.hasFocus) c.set(this.focus.x, 0, this.focus.z).add(new THREE.Vector3(fx / fl * 3, 0, fz / fl * 3)); else { const cy = this.camera.position.y, dy = Math.max(0.12, e[9]); c.set(this.camera.position.x - e[8] * cy / dy, 0, this.camera.position.z - e[10] * cy / dy); if (c.distanceTo(this.camera.position) > 14) c.set(this.camera.position.x + fx / fl * 5, 0, this.camera.position.z + fz / fl * 5); }
    const V = this.statCam.matrixWorldInverse, v = c.clone().applyMatrix4(V), R = this.rect, s = R.sun ? 1 : 1 / Math.max(-v.z, 1), half = FOLLOW * s, tx = 2 * half / this.dynRT.width, cx = Math.round(v.x * s / tx) * tx, cy = Math.round(v.y * s / tx) * tx;
    this.dynCam.matrix.copy(this.statCam.matrix); this.dynCam.matrixWorld.copy(this.statCam.matrixWorld); this.dynCam.matrixWorldInverse.copy(V); this.setProj(this.dynCam, cx - half, cx + half, cy - half, cy + half); shadowMatrix(this.dynCam, U.sDMat.value); U.sDK.value.setScalar(R.size / (2 * half));
    this.depthPass(this.dynRT, this.dynCam, [this.dynamicRoot]); U.sDMap.value = this.dynRT.depthTexture!;
    const cc = this.conCam, H = 6; cc.left = cc.bottom = -H; cc.right = cc.top = H; cc.updateProjectionMatrix(); cc.matrix.makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -1, 0)).setPosition(c.x, -0.05, c.z); cc.matrixWorld.copy(cc.matrix); cc.matrixWorldInverse.copy(cc.matrix).invert();
    this.depthPass(this.conRT, cc, [this.dynamicRoot]); U.sCMap.value = this.conRT.depthTexture!; U.sCBox.value.set(c.x, c.z, 1 / (2 * H), 1);
  }
  private mirrorPass() {
    const on = CFG[this.q].refl > 0 && this.camera.position.y > 0.02; U.sReflP.value.set(on ? 1 : 0, this.reflRT.height, this.camera.near, this.camera.far); if (!on) return;
    const m = this.mirror, c = this.camera; c.updateMatrixWorld(); const p = new THREE.Vector3().setFromMatrixPosition(c.matrixWorld), f = new THREE.Vector3(0, 0, -1).transformDirection(c.matrixWorld), up = new THREE.Vector3(0, 1, 0).transformDirection(c.matrixWorld);
    m.position.set(p.x, -p.y, p.z); m.up.set(up.x, -up.y, up.z); m.lookAt(p.x + f.x, -p.y - f.y, p.z + f.z); m.near = c.near; m.far = c.far; m.projectionMatrix.copy(c.projectionMatrix); m.projectionMatrix.elements[8] *= -1; m.projectionMatrixInverse.copy(m.projectionMatrix).invert(); m.updateMatrixWorld();
    shadowMatrix(m, U.sReflMat.value); U.sRefl.value = BLACK; U.sReflD.value = FAR; this.staticRoot.visible = this.q === 'high'; const r = this.renderer; r.setClearColor(0x000000, 0); r.setRenderTarget(this.reflRT); r.clear(); r.render(this.scene, m); r.setClearColor(0x000000, 1); this.staticRoot.visible = true; U.sRefl.value = this.reflRT.texture; U.sReflD.value = this.reflRT.depthTexture!;
  }

  // ---------------------------------------------------------------- table
  private buildTable(def: TrackDef, sf: { diff: THREE.Texture; nor: THREE.Texture; rough: THREE.Texture }, mask: THREE.Texture) {
    const { w, d, thick } = def.table, b = Math.min(0.14, thick * 0.4), r = 0.35, sh = new THREE.Shape(), X = w / 2 - b, Z = d / 2 - b; sh.moveTo(-X + r, -Z); sh.lineTo(X - r, -Z); sh.quadraticCurveTo(X, -Z, X, -Z + r); sh.lineTo(X, Z - r); sh.quadraticCurveTo(X, Z, X - r, Z); sh.lineTo(-X + r, Z); sh.quadraticCurveTo(-X, Z, -X, Z - r); sh.lineTo(-X, -Z + r); sh.quadraticCurveTo(-X, -Z, -X + r, -Z);
    let g: THREE.BufferGeometry = new THREE.ExtrudeGeometry(sh, { depth: thick - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 6, curveSegments: 8 }); g.rotateX(-Math.PI / 2); g.translate(0, -thick + b, 0); g = toCreasedNormals(g, 0.7);
    const cloth = /linen|gingham|leather|fabric/.test(def.table.surface), mat = new THREE.MeshPhysicalMaterial({ roughness: 1, metalness: 0, clearcoat: cloth ? 0 : 0.75, clearcoatRoughness: 0.16 });
    patch(mat, 'surface', {
      key: cloth ? 'cloth' : 'table', uniforms: { uNor: { value: sf.nor }, uRgh: { value: sf.rough }, uMask: { value: mask } },
      fragPars: /* glsl */`uniform sampler2D uNor, uRgh, uMask; uniform sampler2D sRefl; uniform highp sampler2D sReflD; uniform mat4 sReflMat, projectionMatrix; uniform vec4 sReflP;
float rLin(float d){ return sReflP.z*sReflP.w/(sReflP.w - d*(sReflP.w - sReflP.z)); }
vec4 sMirror(vec3 p, vec3 n, float rough){
#if S_Q == 0
  return vec4(0);
#else
  if (sReflP.x < .5) return vec4(0); vec4 c = sReflMat*vec4(p + vec3(n.x, 0., n.z)*.35, 1.); vec2 uv = c.xy/c.w; float surf = c.w, asp = float(textureSize(sRefl, 0).y)/float(textureSize(sRefl, 0).x), ph = sIGN(gl_FragCoord.xy + 31.)*6.2831853; float hit = 0., hn = 0.;
  for (int i = 0; i < 6; i++){ float d = textureLod(sReflD, uv + sVogel(i, 6., ph)*vec2(asp, 1.)*.03*float(i > 0), 0.).r; if (d < 1.) { hit += max(rLin(d) - surf, 0.); hn += 1.; } }
  if (hn < .5) hit = 1.; else hit /= hn; float wd = (hit*rough*1.5 + .012)/(surf + hit)*projectionMatrix[1][1]*.5; float px = wd*sReflP.y, lod = max(log2(max(px, 1.)) - 1.2, 0.); vec4 s = vec4(0);
  for (int i = 0; i < 8; i++) s += textureLod(sRefl, uv + sVogel(i, 8., ph)*vec2(asp, 1.)*wd*.7, lod); s *= .125; vec2 e = smoothstep(vec2(0), vec2(.03), uv)*smoothstep(vec2(1), vec2(.97), uv); return s*e.x*e.y;
#endif
}`,
      map: /* glsl */`
vec3 gN = normalize(transformNormalByInverseViewMatrix(normalize(vNormal), viewMatrix)); vec3 aN = abs(gN); vec2 tp = aN.y > .5 ? sW.xz : aN.x > aN.z ? vec2(sW.y, sW.z) : vec2(sW.x, sW.y); vec2 tuv = tp/sTile;
vec3 mean = max(sAlbMean, vec3(.01)); vec3 alb = texture2D(sAlb, tuv).rgb; vec3 big = textureLod(sAlb, tuv*.27 + .37, 5.).rgb/mean; alb *= mix(vec3(1.), clamp(big, .5, 1.6), ${cloth ? '.0' : '.38'});
float near = smoothstep(9., 1.5, length(vViewPosition)); ${cloth ? '' : 'vec2 du = tuv*vec2(6.1, 5.3) + .19; float det = sLum(texture2D(sAlb, du).rgb)/max(sLum(texture2D(sAlb, du, 4.).rgb), .01); alb *= mix(1., clamp(det, .55, 1.5), near*.42);'}
vec4 msk = texture2D(uMask, sW.xz*sTbl.zw + .5)*step(.5, gN.y); float grime = sFbm(sW.xz*.55 + 3.); float smear = sFbm(sW.xz*vec2(1.6, 6.) + 11.);
alb *= 1. - msk.r*.55; alb *= mix(.93, 1.05, grime); diffuseColor.rgb = alb;`,
      rough: /* glsl */`{ float rt = texture2D(uRgh, tuv).g; float rd = texture2D(uRgh, tuv*5.7 + .3).g; roughnessFactor = clamp(mix(rt, rt*(.6 + .8*rd), .4*near) + (smear - .45)*.12 + msk.r*.25 - msk.g*.05, .2, 1.); }`,
      normal: /* glsl */`{ vec3 t = texture2D(uNor, tuv).xyz*2. - 1.; vec3 t2 = texture2D(uNor, tuv*5.9 + .21).xyz*2. - 1.; t.xy = t.xy*${cloth ? '1.' : '.9'} + t2.xy*near*.5; vec3 wn = aN.y > .5 ? normalize(gN + vec3(t.x, 0., -t.y)*.8) : normalize(gN + (aN.x > aN.z ? vec3(0., t.x, t.y) : vec3(t.x, t.y, 0.))*.5); normal = normalize((viewMatrix*vec4(wn, 0.)).xyz); }`,
      spec: /* glsl */`{ vec4 mr = sMirror(sW, normalize(mix(gN, sNw, .5)), material.roughness); vec3 e0 = getIBLRadiance(geometryViewDir, geometryNormal, material.roughness)*sOcc*mix(1., sAO, .6); radiance += e0*(1. - mr.a) + mr.rgb;
#ifdef USE_CLEARCOAT
 vec4 mc = sMirror(sW, geometryClearcoatNormal_w, material.clearcoatRoughness); vec3 e1 = getIBLRadiance(geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness)*max(sOcc, .25)*mix(1., sAO, .6); clearcoatRadiance += e1*(1. - mc.a) + mc.rgb;
#endif
}` });
    const prev = mat.onBeforeCompile; mat.onBeforeCompile = (s, rd) => { prev.call(mat, s, rd); s.vertexShader = s.vertexShader; s.fragmentShader = s.fragmentShader // varnish follows a hint of the grain, picks up smears and scuffs
      .replace('#include <clearcoat_normal_fragment_begin>', '#ifdef USE_CLEARCOAT\nvec3 geometryClearcoatNormal_w = normalize(mix(gN, normalize(transformNormalByInverseViewMatrix(normal, viewMatrix)), .22)); vec3 clearcoatNormal = normalize((viewMatrix*vec4(geometryClearcoatNormal_w, 0.)).xyz);\n#endif')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoatRoughness = clamp(material.clearcoatRoughness + (smear - .42)*.16 + msk.r*.3, .06, 1.); material.clearcoat *= 1. - msk.r*.5;\n#endif'); };
    const o = new THREE.Mesh(g, mat); o.layers.set(1); o.name = 'table'; this.tableRoot.add(o); this.junk.push(g, mat);
  }

  // ---------------------------------------------------------------- frame
  render(dt: number): void {
    const r = this.renderer, c = this.camera; r.info.reset(); this.clock += dt; U.sTime.value = this.clock; this.adapt(dt);
    const q0 = c.quaternion.clone(); if (this.fx.shake > 0) { const k = this.fx.shake * 0.006, t = this.clock * 31; c.rotateX(Math.sin(t * 1.7) * k); c.rotateY(Math.sin(t * 1.3 + 2) * k); c.rotateZ(Math.sin(t + 5) * k * 1.5); }
    c.updateMatrixWorld(); if (this.def && this.env) {
      this.scene.updateMatrixWorld(); if (this.statDirty) this.staticShadow(); this.dynamicShadow(); this.mirrorPass(); this.room?.update(c, dt, this.h * r.getPixelRatio());
      const v = this.focus.clone().applyMatrix4(c.matrixWorldInverse), d = this.hasFocus ? Math.max(0.3, -v.z) : 6; this.post.focus(d, 0.36 + d * 0.05 + (1 - this.blur) * 1.2, this.hasFocus ? this.focusK : 0, this.blur);
    }
    this.post.render(dt, this.fx); c.quaternion.copy(q0);
  }
  private adapt(dt: number) {
    if (!this.adaptive || dt <= 0 || dt > 0.25 || document.hidden) return; this.ema += (dt * 1000 - this.ema) * 0.05; this.cool -= dt; if (this.cool > 0) return;
    const floor = Math.max(0.55, Math.min(1, 0.8 / Math.min(devicePixelRatio || 1, CFG[this.q].dpr))); // never softer than 0.8 of a CSS pixel
    if (this.ema > 21 && this.scaleDpr > floor) { this.scaleDpr = Math.max(floor, this.scaleDpr - (this.ema > 30 ? 0.15 : 0.08)); this.cool = 1.5; this.resize(); } else if (this.ema < 14 && this.scaleDpr < 1) { this.scaleDpr = Math.min(1, this.scaleDpr + 0.05); this.cool = 5; this.resize(); }
  }
}

function shadowMatrix(cam: THREE.Camera, out: THREE.Matrix4) { out.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse); }
function meanColor(img: CanvasImageSource): THREE.Color { const c = document.createElement('canvas'); c.width = c.height = 16; const g = c.getContext('2d')!; g.drawImage(img, 0, 0, 16, 16); const d = g.getImageData(0, 0, 16, 16).data, o = new THREE.Color(0, 0, 0), t = new THREE.Color(); for (let i = 0; i < d.length; i += 4) { t.setRGB(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, THREE.SRGBColorSpace); o.r += t.r / 256; o.g += t.g / 256; o.b += t.b / 256; } return o; }
function texturesOf(m: THREE.Material): THREE.Texture[] { return Object.values(m).filter((v): v is THREE.Texture => !!v && (v as THREE.Texture).isTexture === true); }
