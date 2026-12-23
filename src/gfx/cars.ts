/**
 * Car rendering: GLB templates -> per-racer clones, driven by CarState with a small spring-damper body rig.
 * Also: contact shadows, headlight pools, lens glows (3 instanced draws for the whole grid), ghost look, debris.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CarState, DebrisState, GameEvent, PropManifest, Race, V3 } from '../types';

/** The part of Stage this module needs (Stage satisfies it structurally). */
export interface StageLike {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly dynamicRoot: THREE.Group;
  makeDynamicMaterial(m: THREE.Material): THREE.Material;
  ambientAt(x: number, z: number): THREE.Color;
  /** Optional permanent non-shadowed light owned by the stage, driven here as the player's headlights. */
  readonly headlight?: THREE.SpotLight;
}

/** World-space anchor points of every car, refreshed by CarViews.update and read by Vfx. Index = CarState.index. */
export interface CarRig {
  active: boolean;
  ghost: boolean;
  exhaust: THREE.Vector3[];
  /** FL, FR, RL, RR ground contact points */
  wheels: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  tyreWidth: number;
  back: THREE.Vector3;
  up: THREE.Vector3;
}
export const rigs: CarRig[] = [];

const BASE = './assets/';
const MAX_CARS = 10;

// Sign conventions of the incoming state (see src/sim). Rotation order is YXZ.
const PITCH_SIGN = 1; // state.pitch > 0 = nose down (rotation.x)
const ROLL_SIGN = 1; // state.roll > 0 = +X side up
const STEER_SIGN = -1; // state.steer > 0 = right = yaw decreases

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));
const wrapPi = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const smooth = (t: number) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

interface Part { geo: THREE.BufferGeometry; mat: THREE.Material }
interface WheelT { pos: THREE.Vector3; parts: Part[]; radius: number; width: number; front: boolean }
interface Template {
  id: string; body: Part[]; wheels: WheelT[];
  exhaust: THREE.Vector3[]; head: THREE.Vector3[]; tail: THREE.Vector3[];
  size: THREE.Vector3; shared: Map<THREE.Material, THREE.Material>;
}

// ---------------------------------------------------------------- template building

function floatAttr(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, size: number): THREE.BufferAttribute {
  const out = new Float32Array(a.count * size);
  for (let i = 0; i < a.count; i++) for (let c = 0; c < size; c++) out[i * size + c] = c < a.itemSize ? a.getComponent(i, c) : 1;
  return new THREE.BufferAttribute(out, size);
}

/** All meshes below `node`, baked into `node`-relative space and merged per material (keeps draw calls low). */
function collectParts(node: THREE.Object3D, keepRootRotation: boolean): Part[] {
  node.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4();
  if (keepRootRotation) inv.makeTranslation(new THREE.Vector3().setFromMatrixPosition(node.matrixWorld)).invert();
  else inv.copy(node.parent ? node.parent.matrixWorld : new THREE.Matrix4()).invert();
  const groups = new Map<THREE.Material, THREE.BufferGeometry[]>();
  node.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const src = m.geometry;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', floatAttr(src.getAttribute('position'), 3));
    if (src.getAttribute('normal')) g.setAttribute('normal', floatAttr(src.getAttribute('normal'), 3));
    else g.computeVertexNormals();
    if (src.getAttribute('uv')) g.setAttribute('uv', floatAttr(src.getAttribute('uv'), 2));
    else g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
    if (src.getAttribute('color')) g.setAttribute('color', floatAttr(src.getAttribute('color'), 4));
    const n = g.getAttribute('position').count;
    const idx = new Uint32Array(src.index ? src.index.count : n);
    for (let i = 0; i < idx.length; i++) idx[i] = src.index ? src.index.getX(i) : i;
    const mtx = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
    if (mtx.determinant() < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.applyMatrix4(mtx);
    const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material;
    (groups.get(mat) ?? groups.set(mat, []).get(mat)!).push(g);
  });
  const parts: Part[] = [];
  for (const [mat, list] of groups) {
    if (list.length > 1 && list.some((g) => g.getAttribute('color')) && !list.every((g) => g.getAttribute('color'))) list.forEach((g) => g.deleteAttribute('color'));
    const geo = list.length === 1 ? list[0] : mergeGeometries(list, false) ?? list[0];
    parts.push({ geo, mat });
  }
  return parts;
}

function buildTemplate(id: string, root: THREE.Object3D): Template {
  root.updateMatrixWorld(true);
  const find = (re: RegExp) => { const r: THREE.Object3D[] = []; root.traverse((o) => { if (re.test(o.name)) r.push(o); }); return r; };
  const at = (list: THREE.Object3D[], fallback: V3[]) => (list.length ? list.map((o) => o.getWorldPosition(new THREE.Vector3())) : fallback.map((p) => new THREE.Vector3(...p)));
  const wheels: WheelT[] = [];
  for (const key of ['FL', 'FR', 'RL', 'RR']) {
    const n = find(new RegExp(`^wheel_${key}$`))[0];
    if (!n) continue;
    const parts = collectParts(n, true);
    let r = 0, w = 0;
    for (const p of parts) {
      p.geo.computeBoundingBox();
      const b = p.geo.boundingBox!;
      r = Math.max(r, b.max.y, -b.min.y);
      w = Math.max(w, b.max.x - b.min.x);
    }
    wheels.push({ pos: n.getWorldPosition(new THREE.Vector3()), parts, radius: r || 0.045, width: Math.min(w, 0.07) || 0.04, front: key[0] === 'F' });
  }
  const bodyNode = find(/^body$/)[0];
  const body: Part[] = [];
  if (bodyNode) body.push(...collectParts(bodyNode, false));
  const box = new THREE.Box3();
  for (const p of body) { p.geo.computeBoundingBox(); box.union(p.geo.boundingBox!); }
  if (box.isEmpty()) box.set(new THREE.Vector3(-0.15, 0, -0.31), new THREE.Vector3(0.15, 0.2, 0.31));
  const size = box.getSize(new THREE.Vector3());
  const hz = size.z / 2;
  return {
    id, body, wheels, size,
    exhaust: at(find(/^exhaust(_[LR])?$/), [[0.06, 0.035, -hz]]),
    head: at(find(/^head_[LR]$/), [[0.1, 0.09, hz], [-0.1, 0.09, hz]]),
    tail: at(find(/^tail_[LR]$/), [[0.1, 0.09, -hz], [-0.1, 0.09, -hz]]),
    shared: new Map(),
  };
}

// ---------------------------------------------------------------- ground / glow decals

const QUAD = () => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1]), 3));
  g.setIndex([0, 2, 1, 0, 3, 2]);
  return g;
};

function dyn(g: THREE.InstancedBufferGeometry, name: string, n: number, size: number): THREE.InstancedBufferAttribute {
  const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size);
  a.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute(name, a);
  return a;
}

/** Contact shadows: one instanced quad per car, body occlusion + four tyre contacts, softening with height. */
class Shadows {
  readonly mesh: THREE.Mesh; n = 0;
  private geo = QUAD(); private m: THREE.InstancedBufferAttribute; private p: THREE.InstancedBufferAttribute; private w: THREE.InstancedBufferAttribute;
  constructor() {
    this.m = dyn(this.geo, 'iMat', MAX_CARS, 16); this.p = dyn(this.geo, 'iParam', MAX_CARS, 4); this.w = dyn(this.geo, 'iWheel', MAX_CARS, 4);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6,
      vertexShader: /* glsl */`
        attribute mat4 iMat; attribute vec4 iParam; attribute vec4 iWheel; varying vec2 vP; varying vec4 vI; varying vec4 vW;
        void main(){ vec3 p = position; p.xz *= iParam.xy + 0.14; vP = p.xz; vI = iParam; vW = iWheel;
          gl_Position = projectionMatrix * viewMatrix * iMat * vec4(p, 1.0); }`,
      fragmentShader: /* glsl */`
        varying vec2 vP; varying vec4 vI; varying vec4 vW;
        float box(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
        void main(){
          float h = vI.z; float soft = 0.055 + h * 0.55;
          float d = box(vP, vI.xy * vec2(0.92, 0.96), 0.05);
          float a = 1.0 - smoothstep(-soft, soft * 0.95, d);
          a *= a * 0.78 / (1.0 + h * 7.0);
          float contact = clamp(1.0 - h * 14.0, 0.0, 1.0);
          float t = 0.0;
          for (int i = 0; i < 2; i++) { float z = i == 0 ? vW.y : vW.z;
            float q = box(vec2(abs(vP.x) - vW.x, vP.y - z), vec2(vW.w * 0.5, 0.02), 0.012);
            t = max(t, 1.0 - smoothstep(-0.006, 0.026, q)); }
          a = 1.0 - (1.0 - a) * (1.0 - t * 0.7 * contact);
          gl_FragColor = vec4(0.0, 0.0, 0.0, a * vI.w); if (gl_FragColor.a < 0.004) discard; }`,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 4; this.mesh.name = 'car-shadows';
  }
  begin() { this.n = 0; }
  push(m: THREE.Matrix4, hx: number, hz: number, height: number, alpha: number, t: Template | null) {
    if (this.n >= MAX_CARS) return;
    const i = this.n++;
    m.toArray(this.m.array as Float32Array, i * 16);
    this.p.setXYZW(i, hx, hz, height, alpha);
    const f = t?.wheels[0], r = t?.wheels[2] ?? f;
    this.w.setXYZW(i, f ? Math.abs(f.pos.x) : 0.12, f ? f.pos.z : 0.2, r ? r.pos.z : -0.2, f ? f.width : 0.05);
  }
  end() { this.geo.instanceCount = this.n; this.mesh.visible = this.n > 0; this.m.needsUpdate = this.p.needsUpdate = this.w.needsUpdate = true; }
}

/**
 * Light pools projected on the table. Blended as dst * (1 + src): multiplies what is already there, so the wood grain,
 * tape and tyre marks stay in the light, exactly like a real lamp on albedo - never a foggy additive smear.
 */
class Pools {
  readonly mesh: THREE.Mesh; n = 0; readonly max = MAX_CARS * 2;
  private geo = QUAD(); private m: THREE.InstancedBufferAttribute; private c: THREE.InstancedBufferAttribute; private k: THREE.InstancedBufferAttribute;
  constructor() {
    this.m = dyn(this.geo, 'iMat', this.max, 16); this.c = dyn(this.geo, 'iCol', this.max, 4); this.k = dyn(this.geo, 'iShape', this.max, 4);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: /* glsl */`
        attribute mat4 iMat; attribute vec4 iCol; attribute vec4 iShape; varying vec2 vP; varying vec4 vC; varying vec4 vS;
        void main(){ vP = vec2(position.x, position.z * 0.5 + 0.5) * iShape.xy; vC = iCol; vS = iShape;
          gl_Position = projectionMatrix * viewMatrix * iMat * vec4(vP.x, 0.0, vP.y, 1.0); }`,
      fragmentShader: /* glsl */`
        varying vec2 vP; varying vec4 vC; varying vec4 vS;
        void main(){
          vec2 uv = vec2(vP.x / vS.x, vP.y / vS.y); float I = 0.0;
          if (vS.w > 0.5) { vec2 q = vec2(vP.x / vS.x, (uv.y - 0.12) / 0.88); I = exp(-dot(q, q) * 3.2) * smoothstep(0.0, 0.12, uv.y); }
          else for (int s = -1; s <= 1; s += 2) {
            float x = vP.x - float(s) * vS.z; float d = vP.y + 0.05;
            float ang = (x - float(s) * 0.03 * d) / d;
            float core = exp(-ang * ang * 22.0) + 0.35 * exp(-ang * ang * 5.0);
            float dist = smoothstep(0.02, 0.34, vP.y) / (0.4 + d * d * 0.85);
            float beam = 1.0 + 0.22 * sin(ang * 26.0 + float(s)) * exp(-ang * ang * 12.0);
            I += core * dist * beam * 0.55; }
          float edge = smoothstep(1.0, 0.55, uv.y) * smoothstep(1.0, 0.6, abs(uv.x));
          gl_FragColor = vec4(vC.rgb * I * edge, 1.0); }`,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; this.mesh.name = 'light-pools';
  }
  begin() { this.n = 0; }
  push(m: THREE.Matrix4, r: number, g: number, b: number, width: number, length: number, lamp: number, tail: boolean) {
    if (this.n >= this.max) return;
    const i = this.n++;
    m.toArray(this.m.array as Float32Array, i * 16);
    this.c.setXYZW(i, r, g, b, 1); this.k.setXYZW(i, width, length, lamp, tail ? 1 : 0);
  }
  end() { this.geo.instanceCount = this.n; this.mesh.visible = this.n > 0; this.m.needsUpdate = this.c.needsUpdate = this.k.needsUpdate = true; }
}

/** Small lens glows on head/tail lamps, facing-dependent like a real reflector. */
class Glows {
  readonly mesh: THREE.Mesh; n = 0; readonly max = MAX_CARS * 4;
  private geo = QUAD(); private p: THREE.InstancedBufferAttribute; private c: THREE.InstancedBufferAttribute;
  constructor() {
    this.p = dyn(this.geo, 'iPos', this.max, 4); this.c = dyn(this.geo, 'iCol', this.max, 3);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */`
        attribute vec4 iPos; attribute vec3 iCol; varying vec2 vP; varying vec3 vC;
        void main(){ vP = position.xz; vC = iCol; vec4 v = viewMatrix * vec4(iPos.xyz, 1.0); v.xyz += normalize(-v.xyz) * 0.03; v.xy += position.xz * iPos.w; gl_Position = projectionMatrix * v; }`,
      fragmentShader: /* glsl */`
        varying vec2 vP; varying vec3 vC;
        void main(){ float r = length(vP); float a = exp(-r * r * 26.0) + 0.09 * exp(-r * 4.5); a *= smoothstep(1.0, 0.7, r);
          gl_FragColor = vec4(vC * a, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 20; this.mesh.name = 'lamp-glows';
  }
  begin() { this.n = 0; }
  push(v: THREE.Vector3, size: number, r: number, g: number, b: number) {
    if (this.n >= this.max) return;
    this.p.setXYZW(this.n, v.x, v.y, v.z, size); this.c.setXYZ(this.n++, r, g, b);
  }
  end() { this.geo.instanceCount = this.n; this.mesh.visible = this.n > 0; this.p.needsUpdate = this.c.needsUpdate = true; }
}

// ---------------------------------------------------------------- one car

const ghostDepth = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true });
const ghostSkin = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, depthFunc: THREE.LessEqualDepth,
  uniforms: { uFade: { value: 1 } },
  vertexShader: /* glsl */`varying vec3 vN; varying vec3 vV; varying vec3 vL;
    void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; vL = position; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: /* glsl */`uniform float uFade; varying vec3 vN; varying vec3 vV; varying vec3 vL;
    void main(){ vec3 n = normalize(vN); vec3 v = normalize(vV); float f = 1.0 - abs(dot(n, v)); f = pow(f, 2.4);
      float top = 0.5 + 0.5 * n.y; vec3 c = mix(vec3(0.20, 0.25, 0.31), vec3(0.62, 0.71, 0.80), f) * (0.55 + 0.45 * top);
      gl_FragColor = vec4(c, (0.13 + 0.62 * f) * uFade);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _one = new THREE.Vector3(1, 1, 1);

class CarView {
  readonly root = new THREE.Group(); // ground contact frame
  readonly body = new THREE.Group(); // sprung mass
  private wheels: { steer: THREE.Group; spin: THREE.Group; t: WheelT; drop: number }[] = [];
  private owned: THREE.Material[] = [];
  private paint: THREE.Material[] = [];
  private tail: { m: THREE.MeshStandardMaterial; base: number }[] = [];
  // springs: value, velocity
  private roll = 0; private rollV = 0; private pitch = 0; private pitchV = 0; private heave = 0; private heaveV = 0; private sq = 0; private sqV = 0;
  private latA = 0; private longA = 0; private prevSpeed = 0; private prevYaw = 0; private prevVy = 0; private prevGrounded = true; private prevDrift = false;
  private spin = 0; private steer = 0; private brake = 0; private t = Math.random() * 100; private first = true;
  private respawnMax = 0; lift = 0; private lean = 0; private prevRespawn = 0;
  drop = 0; dropT = 0; // showcase / respawn: placed from above
  color = '';

  constructor(readonly tpl: Template, stage: StageLike, color: string, readonly ghost: boolean, readonly rig: CarRig | null) {
    this.root.name = 'car:' + tpl.id; this.root.rotation.order = 'YXZ'; this.body.rotation.order = 'YXZ';
    this.root.add(this.body);
    const matFor = (m: THREE.Material): THREE.Material => {
      const isPaint = /^paint/i.test(m.name), isTail = /^taillight/i.test(m.name);
      if (isPaint || isTail) {
        const c = stage.makeDynamicMaterial(m.clone());
        this.owned.push(c);
        if (isPaint) this.paint.push(c);
        else {
          const s = c as THREE.MeshStandardMaterial;
          if (s.emissive && s.emissive.r + s.emissive.g + s.emissive.b < 0.01) s.emissive.set('#ff1a0a');
          this.tail.push({ m: s, base: 1 });
        }
        return c;
      }
      let s = tpl.shared.get(m);
      if (!s) {
        s = stage.makeDynamicMaterial(m.clone());
        if (/^headlight/i.test(m.name)) {
          const h = s as THREE.MeshStandardMaterial;
          if (h.emissive) { if (h.emissive.r + h.emissive.g + h.emissive.b < 0.01 || !h.emissiveMap) h.emissive.set('#ffdca6'); h.emissiveIntensity = 3.2; }
        }
        tpl.shared.set(m, s);
      }
      return s;
    };
    const add = (parent: THREE.Object3D, p: Part) => {
      if (ghost) {
        const a = new THREE.Mesh(p.geo, ghostDepth), b = new THREE.Mesh(p.geo, ghostSkin);
        a.renderOrder = 30; b.renderOrder = 31; parent.add(a, b);
        return;
      }
      const m = new THREE.Mesh(p.geo, matFor(p.mat));
      const see = p.mat.transparent || /glass|light/i.test(p.mat.name);
      m.castShadow = !see; m.receiveShadow = true; m.name = p.mat.name;
      parent.add(m);
    };
    for (const p of tpl.body) add(this.body, p);
    for (const w of tpl.wheels) {
      const steer = new THREE.Group(), spin = new THREE.Group();
      steer.position.copy(w.pos); steer.add(spin); this.root.add(steer);
      for (const p of w.parts) add(spin, p);
      this.wheels.push({ steer, spin, t: w, drop: 0 });
    }
    this.setColor(color);
  }

  setColor(color: string) {
    if (color === this.color) return;
    this.color = color;
    if (this.tpl.id === 'heirloom') return; // keeps its own enamel
    for (const m of this.paint) (m as THREE.MeshStandardMaterial).color?.set(color);
  }

  /** Little squash when the player picks another paint in the garage. */
  nudge(v = 0.5) { this.heaveV -= v * 0.5; this.sqV -= v * 3; this.rollV += v * 1.6; }

  /** Jolt from a collision; (nx, nz) = world push direction, k = 0..1. */
  jolt(nx: number, nz: number, k: number, yaw: number) {
    const f = nx * Math.sin(yaw) + nz * Math.cos(yaw), l = nx * Math.cos(yaw) - nz * Math.sin(yaw);
    this.rollV -= l * k * 2.6; this.pitchV += f * k * 1.9; this.heaveV += k * 0.22; this.sqV -= k * 0.8;
  }
  surge(k: number) { this.pitchV -= k * 0.9; this.sqV -= k * 0.7; }

  reset() { this.first = true; this.roll = this.rollV = this.pitch = this.pitchV = this.heave = this.heaveV = this.sq = this.sqV = 0; this.lift = 0; }

  update(c: CarState, dt: number) {
    this.t += dt;
    if (this.first) { this.first = false; this.prevSpeed = c.speed; this.prevYaw = c.yaw; this.prevVy = c.vy; this.prevGrounded = c.grounded; }
    const idt = dt > 1e-4 ? 1 / dt : 0;
    const teleport = c.respawn > 0;
    // --- accelerations, low-passed: the sim runs at a fixed step, frames don't
    const yr = teleport ? 0 : clamp(wrapPi(c.yaw - this.prevYaw) * idt, -9, 9);
    const la = teleport ? 0 : clamp((c.speed - this.prevSpeed) * idt, -22, 16);
    if (dt > 1e-4) { this.latA = damp(this.latA, c.speed * yr, 11, dt); this.longA = damp(this.longA, la, 10, dt); this.prevSpeed = c.speed; this.prevYaw = c.yaw; }
    const gnd = c.grounded ? 1 : 0;
    // --- impulses
    if (!this.prevGrounded && c.grounded) { const hit = clamp(-this.prevVy, 0, 5); this.heaveV -= hit * 0.16; this.sqV -= hit * 1.1; this.pitchV += hit * 0.5; }
    if (this.prevGrounded && !c.grounded) { this.heaveV += 0.12; this.sqV += 0.5; }
    if (c.drifting && !this.prevDrift) { this.heaveV += 0.2; this.sqV += 0.8; this.rollV -= c.driftDir * 0.9; }
    this.prevGrounded = c.grounded; this.prevDrift = c.drifting; if (!c.grounded) this.prevVy = c.vy;
    // --- spring-damper body
    this.lean = damp(this.lean, c.drifting ? c.driftDir : 0, 7, dt);
    const rollT = clamp(this.latA * 0.0065, -0.11, 0.11) * gnd * (c.drifting ? 1.35 : 1);
    const pitchT = clamp(-this.longA * 0.0085, -0.07, 0.085) * gnd - c.boost * 0.03;
    const heaveT = gnd ? -Math.min(Math.abs(this.latA) * 0.0002, 0.004) : 0.012;
    const n = Math.min(6, Math.max(1, Math.ceil(dt / 0.008))), h = Math.min(dt, 0.05) / n;
    for (let i = 0; i < n; i++) {
      this.rollV += ((rollT - this.roll) * 260 - this.rollV * 15) * h; this.roll += this.rollV * h;
      this.pitchV += ((pitchT - this.pitch) * 240 - this.pitchV * 13) * h; this.pitch += this.pitchV * h;
      this.heaveV += ((heaveT - this.heave) * 420 - this.heaveV * 17) * h; this.heave += this.heaveV * h;
      this.sqV += (-this.sq * 380 - this.sqV * 19) * h; this.sq += this.sqV * h;
    }
    this.heave = clamp(this.heave, -0.022, 0.05); this.sq = clamp(this.sq, -0.1, 0.1); this.roll = clamp(this.roll, -0.2, 0.2); this.pitch = clamp(this.pitch, -0.16, 0.16);

    // --- respawn: lowered back by a careful hand, a slight sway, then set down
    if (c.respawn > 0) {
      if (this.prevRespawn <= 0 || c.respawn > this.respawnMax) this.respawnMax = c.respawn;
      const k = clamp(c.respawn / Math.max(this.respawnMax, 0.01), 0, 1); // 1 -> 0
      this.lift = 0.95 * Math.pow(smooth((k - 0.06) / 0.94), 1.25);
    } else if (this.prevRespawn > 0) { this.lift = 0; this.heaveV -= 0.22; this.sqV -= 0.9; }
    this.prevRespawn = c.respawn;
    if (this.dropT > 0) {
      const before = this.dropT; this.dropT = Math.max(0, this.dropT - dt);
      this.lift = 0.55 * Math.pow(this.dropT / 0.55, 2);
      if (before > 0 && this.dropT === 0) { this.lift = 0; this.nudge(0.55); this.heaveV -= 0.1; }
    }
    const sway = this.lift > 0 ? Math.min(1, this.lift * 2) : 0;

    // --- write transforms
    const rough = c.onRoad || !c.grounded ? 0 : Math.min(1, Math.abs(c.speed) / 4) * 0.4;
    const shake = c.boost * 0.9 + rough + (c.throttle > 0.1 && Math.abs(c.speed) < 0.4 ? 0.35 : 0.06);
    const s1 = Math.sin(this.t * 71) * Math.sin(this.t * 37.3), s2 = Math.sin(this.t * 83.7 + 1.3) * Math.sin(this.t * 29.1);
    this.root.position.set(c.x, c.y + this.lift, c.z);
    this.root.rotation.set(PITCH_SIGN * c.pitch + sway * 0.1 * Math.sin(this.t * 3.1), c.yaw, ROLL_SIGN * c.roll + sway * 0.09 * Math.sin(this.t * 4.3 + 1));
    this.body.position.set(0, this.heave + shake * 0.0016 * s1, 0);
    this.body.rotation.set(this.pitch + shake * 0.004 * s2, this.lean * -0.05, this.roll + shake * 0.006 * s1);
    const sy = 1 + this.sq * 0.8, sxz = 1 - this.sq * 0.35;
    this.body.scale.set(sxz, sy, sxz);
    // --- wheels
    this.steer = damp(this.steer, STEER_SIGN * clamp(c.steer, -1, 1) * 0.42, 16, dt);
    for (const w of this.wheels) {
      const spd = c.speed + (w.t.front ? 0 : c.boost * 1.2 + (c.drifting ? 0.8 : 0));
      const om = 46 * Math.tanh(spd / w.t.radius / 46); // stay below the strobing range
      if (w.t.front) this.spin += om * dt;
      w.spin.rotation.x = w.t.front || this.wheels.length < 4 ? this.spin : (w.spin.rotation.x + om * dt) % (Math.PI * 200);
      w.steer.rotation.y = w.t.front ? this.steer : 0;
      w.drop = damp(w.drop, c.grounded && this.lift < 0.01 ? 0 : -0.014, 14, dt);
      w.steer.position.y = w.t.pos.y + w.drop;
    }
    if (this.spin > 1e4) this.spin -= Math.PI * 2 * 1000;
    // --- brake lamps
    this.brake = damp(this.brake, c.brake > 0.05 && c.speed > -0.05 ? 1 : 0, 22, dt);
    for (const l of this.tail) l.m.emissiveIntensity = l.base * (0.9 + 4.6 * this.brake);
    this.root.updateMatrixWorld(true);
    this.exportRig();
  }

  get braking() { return this.brake; }

  private exportRig() {
    const r = this.rig;
    if (!r) return;
    r.active = true; r.ghost = this.ghost;
    const e = this.tpl.exhaust;
    for (let i = 0; i < e.length; i++) { const v = (r.exhaust[i] ??= new THREE.Vector3()); v.copy(e[i]).applyMatrix4(this.body.matrixWorld); }
    r.exhaust.length = e.length;
    for (let i = 0; i < 4; i++) {
      const w = this.tpl.wheels[i];
      if (w) r.wheels[i].set(w.pos.x, 0, w.pos.z).applyMatrix4(this.root.matrixWorld);
      else r.wheels[i].set(i & 1 ? -0.12 : 0.12, 0, i < 2 ? 0.2 : -0.2).applyMatrix4(this.root.matrixWorld);
    }
    r.tyreWidth = clamp((this.tpl.wheels[2] ?? this.tpl.wheels[0])?.width ?? 0.05, 0.03, 0.065);
    r.back.set(0, 0, -1).transformDirection(this.root.matrixWorld);
    r.up.set(0, 1, 0).transformDirection(this.root.matrixWorld);
  }

  dispose() {
    this.root.removeFromParent();
    for (const m of this.owned) m.dispose();
    if (this.rig) this.rig.active = false;
  }
}

// ---------------------------------------------------------------- debris

interface DebrisBatch { asset: string; idx: number[]; meshes: { mesh: THREE.InstancedMesh; local: THREE.Matrix4 }[]; awake: boolean[] }

// ---------------------------------------------------------------- public API

export class CarViews {
  private loader = new GLTFLoader();
  private tpl = new Map<string, Promise<Template | null>>();
  private ready = new Map<string, Template>();
  private views: (CarView | null)[] = [];
  private show: { view: CarView; state: CarState; id: string } | null = null;
  private showToken = 0; private raceToken = 0;
  private shadows = new Shadows(); private pools = new Pools(); private glows = new Glows();
  /** Realtime headlight for the player's car when the stage offers one; otherwise decal pools only. */
  private spot: THREE.SpotLight | null;
  private debris: DebrisBatch[] = [];
  private manifest: Promise<PropManifest> | null = null;
  private headGain = 1;

  constructor(private stage: StageLike) {
    this.spot = stage.headlight ?? null;
    stage.dynamicRoot.add(this.shadows.mesh, this.pools.mesh, this.glows.mesh);
    this.shadows.mesh.visible = this.pools.mesh.visible = this.glows.mesh.visible = false;
  }

  async preload(ids: string[], onProgress?: (p: number) => void): Promise<void> {
    let done = 0;
    await Promise.all([...new Set(ids)].map(async (id) => { await this.load(id); onProgress?.(++done / ids.length); }));
  }

  private load(id: string): Promise<Template | null> {
    let p = this.tpl.get(id);
    if (!p) {
      p = this.loader.loadAsync(`${BASE}cars/${id}.glb`).then((g) => { const t = buildTemplate(id, g.scene); this.ready.set(id, t); return t; })
        .catch((e) => { console.warn(`[cars] ${id}.glb not available`, e?.message ?? e); this.tpl.delete(id); return null; });
      this.tpl.set(id, p);
    }
    return p;
  }

  setRace(race: Race): void {
    this.clear();
    const token = ++this.raceToken;
    for (const c of race.cars) {
      const make = (t: Template) => {
        const rig = (rigs[c.index] ??= { active: false, ghost: false, exhaust: [], wheels: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], tyreWidth: 0.05, back: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0) });
        const v = new CarView(t, this.stage, c.color, c.isGhost, rig);
        this.views[c.index] = v;
        this.stage.dynamicRoot.add(v.root);
        v.update(c, 0);
      };
      this.views[c.index] = null;
      const t = this.ready.get(c.carId);
      if (t) make(t);
      else void this.load(c.carId).then((x) => { if (x && token === this.raceToken) make(x); });
    }
    if (race.debris.length) void this.buildDebris(race, token);
  }

  private async buildDebris(race: Race, token: number) {
    this.manifest ??= fetch(`${BASE}props/manifest.json`).then((r) => r.json());
    const man = await this.manifest;
    const byAsset = new Map<string, number[]>();
    race.debris.forEach((d, i) => (byAsset.get(d.asset) ?? byAsset.set(d.asset, []).get(d.asset)!).push(i));
    await Promise.all([...byAsset].map(async ([asset, idx]) => {
      const file = man[asset]?.file ?? `${asset}.glb`;
      const g = await this.loader.loadAsync(`${BASE}props/${file.replace(/^.*\//, '')}`).catch(() => null);
      if (!g || token !== this.raceToken) return;
      const b: DebrisBatch = { asset, idx, meshes: [], awake: idx.map(() => true) };
      g.scene.updateMatrixWorld(true);
      g.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const mesh = new THREE.InstancedMesh(m.geometry, this.stage.makeDynamicMaterial(m.material as THREE.Material), idx.length);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.name = 'debris:' + asset;
        b.meshes.push({ mesh, local: m.matrixWorld.clone() });
        this.stage.dynamicRoot.add(mesh);
      });
      this.debris.push(b);
      this.updateDebris(race.debris, true);
    }));
  }

  private updateDebris(d: readonly DebrisState[], force = false) {
    for (const b of this.debris) {
      let dirty = force;
      for (let k = 0; k < b.idx.length; k++) {
        const s = d[b.idx[k]];
        if (!s || (!force && !s.awake && !b.awake[k])) continue;
        b.awake[k] = s.awake; dirty = true;
        _m.compose(_v.set(s.x, s.y, s.z), _q.set(s.qx, s.qy, s.qz, s.qw), _v2.setScalar(s.scale));
        for (const m of b.meshes) m.mesh.setMatrixAt(k, _m2.multiplyMatrices(_m, m.local));
      }
      if (dirty) for (const m of b.meshes) m.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** `race` may be null in menus: only the showcase car is animated then. */
  update(race: Race | null, dt: number): void {
    dt = Math.min(dt, 0.1);
    this.shadows.begin(); this.pools.begin(); this.glows.begin();
    let spotOn = false;
    if (race) {
      for (const c of race.cars) {
        const v = this.views[c.index];
        if (!v) continue;
        let gy = race.heightAt(c.x, c.z);
        if (!Number.isFinite(gy)) gy = -1e3;
        v.update(c, dt);
        if (!v.ghost) { this.dress(v, c, gy, c.isPlayer && !!this.spot); if (c.isPlayer) spotOn = !!this.spot; }
        else if (gy > -100) this.shadow(v, c, gy, 0.35);
      }
      if (this.debris.length) this.updateDebris(race.debris);
    }
    if (this.show) {
      this.show.view.update(this.show.state, dt);
      this.dress(this.show.view, this.show.state, this.show.state.y, !spotOn && !!this.spot);
      spotOn ||= !!this.spot;
    }
    if (!spotOn && this.spot) this.spot.intensity = 0;
    this.shadows.end(); this.pools.end(); this.glows.end();
  }

  /** Menus: no race, only the showcase car lives. */
  idle(dt: number): void { this.update(null, dt); }

  onEvent(e: GameEvent, race: Race): void {
    if (!('car' in e)) return;
    const v = this.views[e.car], c = race.cars[e.car];
    if (!v || !c || v.ghost) return;
    if (e.type === 'hit') {
      const k = clamp(e.impulse / 4, 0.08, 1);
      v.jolt(e.nx, e.nz, k, c.yaw);
      const o = e.other >= 0 ? this.views[e.other] : null;
      if (o && !o.ghost) o.jolt(-e.nx, -e.nz, k, race.cars[e.other].yaw);
    } else if (e.type === 'knock') v.surge(-clamp(e.impulse / 6, 0.05, 0.5));
    else if (e.type === 'boost') v.surge(0.5 + 0.25 * e.level);
  }

  private shadow(v: CarView, c: CarState, gy: number, alpha: number) {
    const h = Math.max(0, c.y + v.lift - gy);
    if (h > 2.5) return;
    // lies on the surface; follows its slope while the car is on it
    _e.set(c.grounded ? v.root.rotation.x : 0, c.yaw, c.grounded ? v.root.rotation.z : 0, 'YXZ');
    _m.compose(_v.set(c.x, gy + 0.004, c.z), _q.setFromEuler(_e), _one);
    this.shadows.push(_m, v.tpl.size.x / 2, v.tpl.size.z / 2, h, alpha, v.tpl);
  }

  private dress(v: CarView, c: CarState, gy: number, useSpot: boolean) {
    const cam = this.stage.camera;
    if (gy > -100) {
      this.shadow(v, c, gy, 1);
      const h = Math.max(0, c.y + v.lift - gy), near = clamp(1 - h * 1.2, 0, 1);
      const amb = this.stage.ambientAt(c.x + Math.sin(c.yaw) * 0.8, c.z + Math.cos(c.yaw) * 0.8);
      const lum = Math.max(0.02, amb.r * 0.3 + amb.g * 0.6 + amb.b * 0.1);
      const g = clamp(0.42 / lum, 0.35, 5) * near * this.headGain;
      const hz = v.tpl.size.z / 2, lamp = Math.abs(v.tpl.head[0]?.x ?? 0.1);
      const rx = c.grounded ? v.root.rotation.x : 0, rz = c.grounded ? v.root.rotation.z : 0;
      _q.setFromEuler(_e.set(rx, c.yaw, rz, 'YXZ'));
      if (!useSpot) {
        _v.set(0, 0.006, hz - 0.02).applyQuaternion(_q); _v.x += c.x; _v.y += gy; _v.z += c.z;
        this.pools.push(_m.compose(_v, _q, _one), g * 1.0, g * 0.8, g * 0.52, 1.0, 2.5, lamp, false);
      }
      const b = (0.14 + v.braking * 1.5) * clamp(0.2 / lum, 0.25, 3) * near;
      _q.setFromEuler(_e.set(-rx, c.yaw + Math.PI, -rz, 'YXZ'));
      _v.set(0, 0.006, hz - 0.05).applyQuaternion(_q); _v.x += c.x; _v.y += gy; _v.z += c.z;
      this.pools.push(_m.compose(_v, _q, _one), b * 1.0, b * 0.07, b * 0.03, 0.34, 0.5, lamp, true);
    }
    // lens glows
    _v2.set(0, 0, 1).transformDirection(v.root.matrixWorld);
    for (const p of v.tpl.head) {
      _v.copy(p).applyMatrix4(v.body.matrixWorld);
      const f = this.facing(_v, _v2, cam, 1);
      if (f > 0.01) this.glows.push(_v, 0.1 + 0.16 * f, 3.4 * f, 2.5 * f, 1.5 * f);
    }
    for (const p of v.tpl.tail) {
      _v.copy(p).applyMatrix4(v.body.matrixWorld);
      const f = this.facing(_v, _v2, cam, -1);
      if (f > 0.01) this.glows.push(_v, 0.075 + 0.05 * v.braking, (0.22 + 1.7 * v.braking) * f, (0.014 + 0.1 * v.braking) * f, (0.006 + 0.03 * v.braking) * f);
    }
    if (useSpot && this.spot) {
      const hz = v.tpl.size.z / 2;
      this.spot.intensity = 7.5;
      this.spot.position.set(0, 0.16, hz - 0.03).applyMatrix4(v.root.matrixWorld);
      this.spot.target.position.set(0, -0.12, hz + 1.5).applyMatrix4(v.root.matrixWorld);
      this.spot.updateMatrixWorld(); this.spot.target.updateMatrixWorld();
    }
  }

  private facing(p: THREE.Vector3, fwd: THREE.Vector3, cam: THREE.Camera, sign: number): number {
    const x = cam.position.x - p.x, y = cam.position.y - p.y, z = cam.position.z - p.z, l = Math.hypot(x, y, z) || 1;
    const d = ((x * fwd.x + y * fwd.y + z * fwd.z) / l) * sign;
    return d <= 0.05 ? 0 : Math.pow((d - 0.05) / 0.95, 1.5);
  }

  /** Put one car on display (menus). Same car + new colour = repaint in place; a new car is set down from above. */
  async showcase(carId: string, color: string, pos: V3, yaw: number): Promise<void> {
    const token = ++this.showToken;
    if (this.show && this.show.id === carId) {
      const s = this.show.state;
      if (s.color !== color) { this.show.view.setColor(color); this.show.view.nudge(0.35); s.color = color; }
      s.x = pos[0]; s.y = pos[1]; s.z = pos[2]; s.yaw = yaw;
      return;
    }
    const t = await this.load(carId);
    if (!t || token !== this.showToken) return;
    this.show?.view.dispose();
    const view = new CarView(t, this.stage, color, false, null);
    const state: CarState = {
      index: -1, carId, color, isPlayer: true, isGhost: false, name: '', x: pos[0], y: pos[1], z: pos[2], yaw, pitch: 0, roll: 0, vx: 0, vy: 0, vz: 0,
      speed: 0, slip: 0, steer: 0.35, throttle: 0, brake: 0, grounded: true, onRoad: true, drifting: false, driftDir: 0, driftCharge: 0, driftLevel: 0,
      boost: 0, lap: 1, s: 0, progress: 0, rank: 1, finished: false, finishTime: 0, lapTimes: [], wrongWay: false, respawn: 0,
    };
    view.dropT = 0.55;
    this.show = { view, state, id: carId };
    this.stage.dynamicRoot.add(view.root);
    view.update(state, 0);
  }

  clear(): void {
    this.raceToken++; this.showToken++;
    for (const v of this.views) v?.dispose();
    this.views.length = 0;
    this.show?.view.dispose(); this.show = null;
    for (const b of this.debris) for (const m of b.meshes) { m.mesh.removeFromParent(); m.mesh.dispose(); (m.mesh.material as THREE.Material).dispose(); }
    this.debris.length = 0;
    if (this.spot) this.spot.intensity = 0;
    this.shadows.mesh.visible = this.pools.mesh.visible = this.glows.mesh.visible = false;
    for (const r of rigs) if (r) r.active = false;
  }
}
