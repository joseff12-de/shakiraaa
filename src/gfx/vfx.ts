/**
 * Effects for a photoreal macro world: tyre marks, table dust, hot metal sparks, lighter-flame boost, paint chips, foil, paper confetti.
 * Everything is pooled and instanced: 5 draw calls (marks, dust, sparks, flames, scraps), no per-frame allocation.
 */
import * as THREE from 'three';
import type { CarState, GameEvent, Race } from '../types';
import { rigs, type CarRig, type StageLike } from './cars';
import { SHADOW, U } from './materials';

const MAX_CARS = 10;
const TAU = Math.PI * 2;
const G = 13; // same as the sim
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

// fast deterministic-enough noise source, no Math.random calls in hot paths
let seed = 0x2f6e2b1;
const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
const srnd = () => rnd() * 2 - 1;

// ------------------------------------------------------------------ procedural puff atlas

/** 2x2 atlas of wispy puffs. RG = normal, B = inner occlusion, A = density (kept soft: the shader erodes it over life). */
function puffAtlas(cell: number): THREE.DataTexture {
  const P = new Float32Array(256 * 256);
  for (let i = 0; i < P.length; i++) P[i] = rnd();
  const vn = (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = P[(yi & 255) * 256 + (xi & 255)], b = P[(yi & 255) * 256 + ((xi + 1) & 255)], c = P[((yi + 1) & 255) * 256 + (xi & 255)], d = P[((yi + 1) & 255) * 256 + ((xi + 1) & 255)];
    return mix(mix(a, b, u), mix(c, d, u), v);
  };
  const fbm = (x: number, y: number, o: number) => { let s = 0, a = 0.5; for (let i = 0; i < o; i++) { s += a * vn(x, y); x = x * 2.03 + 17.3; y = y * 2.03 + 9.1; a *= 0.52; } return s; };
  const ridge = (x: number, y: number, o: number) => { let s = 0, a = 0.5; for (let i = 0; i < o; i++) { s += a * (1 - Math.abs(vn(x, y) * 2 - 1)); x = x * 2.1 + 5.7; y = y * 2.1 + 31.9; a *= 0.5; } return s; };
  const size = cell * 2, D = new Float32Array(size * size), out = new Uint8Array(size * size * 4);
  for (let k = 0; k < 4; k++) {
    const ox = (k & 1) * cell, oy = (k >> 1) * cell, s = 11 + k * 37.7;
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const u = (x / (cell - 1)) * 2 - 1, v = (y / (cell - 1)) * 2 - 1;
      const wx = fbm(u * 1.6 + s, v * 1.6 + 3, 3) - 0.48, wy = fbm(u * 1.6 + 8, v * 1.6 + s, 3) - 0.48;
      const px = u + wx * 1.1, py = v + wy * 1.1, r = Math.hypot(px * (1 + 0.25 * (k & 1)), py);
      const lump = fbm(px * 2.4 + s, py * 2.4 + s, 5), wisp = ridge(px * 1.9 + s * 2, py * 1.9 + s, 5);
      let d = clamp(1.05 - r * 1.25, 0, 1);
      d = d * (0.25 + 1.0 * lump + 0.75 * (wisp - 0.55));
      const edge = clamp((1 - Math.max(Math.abs(u), Math.abs(v))) * 5, 0, 1);
      D[(oy + y) * size + ox + x] = clamp(d * 1.45, 0, 1) * edge * edge * (3 - 2 * edge);
    }
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, g = (dx: number, dy: number) => D[clamp(y + dy, 0, size - 1) * size + clamp(x + dx, 0, size - 1)];
    const e = 3, gx = (g(-e, 0) - g(e, 0)) * 3.2 + (g(-9, 0) - g(9, 0)) * 1.6, gy = (g(0, -e) - g(0, e)) * 3.2 + (g(0, -9) - g(0, 9)) * 1.6, l = Math.hypot(gx, gy, 1);
    const occ = clamp(1 - (g(0, 10) + g(6, 7) + g(-6, 7) + g(0, 18)) * 0.17, 0, 1);
    out[i * 4] = (gx / l * 0.5 + 0.5) * 255; out[i * 4 + 1] = (gy / l * 0.5 + 0.5) * 255; out[i * 4 + 2] = occ * 255; out[i * 4 + 3] = D[i] * 255;
  }
  const t = new THREE.DataTexture(out, size, size, THREE.RGBAFormat);
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

// ------------------------------------------------------------------ instancing helpers

interface Range { start: number; count: number }
class Attr {
  readonly a: Float32Array; readonly attr: THREE.InstancedBufferAttribute; private r: Range = { start: 0, count: 0 };
  constructor(g: THREE.InstancedBufferGeometry, name: string, readonly n: number, max: number) {
    this.a = new Float32Array(max * n);
    this.attr = new THREE.InstancedBufferAttribute(this.a, n); this.attr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute(name, this.attr);
  }
  /** Upload the first `count` items only. */
  flush(count: number) {
    if (count <= 0) return;
    this.r.start = 0; this.r.count = count * this.n;
    this.attr.updateRanges.length = 0; this.attr.updateRanges.push(this.r); this.attr.needsUpdate = true;
  }
}

function quadGeo(rows = 1): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry(), p: number[] = [], ix: number[] = [];
  for (let i = 0; i <= rows; i++) { const y = (i / rows) * 2 - 1; p.push(-1, y, 0, 1, y, 0); }
  for (let i = 0; i < rows; i++) { const a = i * 2; ix.push(a, a + 1, a + 3, a, a + 3, a + 2); }
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); g.setIndex(ix); g.instanceCount = 0;
  return g;
}

function mesh(g: THREE.BufferGeometry, m: THREE.Material, order: number, name: string): THREE.Mesh {
  const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = order; o.name = name; o.visible = false; o.castShadow = o.receiveShadow = false;
  return o;
}

const OUT = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
const NOISE = /* glsl */`
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vns(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }`;

// ------------------------------------------------------------------ tyre marks

const SEGS = 3000;
class Marks {
  readonly mesh: THREE.Mesh; readonly time = { value: 0 };
  private pos = new Float32Array(SEGS * 12); private dat = new Float32Array(SEGS * 16);
  private pa: THREE.BufferAttribute; private da: THREE.BufferAttribute; private geo = new THREE.BufferGeometry();
  private head = 0; private used = 0; private first = 0; private added = 0;
  private r: Range[] = [{ start: 0, count: 0 }, { start: 0, count: 0 }, { start: 0, count: 0 }, { start: 0, count: 0 }];
  /** per car*4 wheels: x, z, lx, lz, rx, rz, along, alpha; alpha < 0 = no open ribbon */
  private w = new Float32Array(MAX_CARS * 4 * 8).fill(-1);
  constructor() {
    this.pa = new THREE.BufferAttribute(this.pos, 3); this.da = new THREE.BufferAttribute(this.dat, 4);
    this.pa.setUsage(THREE.DynamicDrawUsage); this.da.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', this.pa); this.geo.setAttribute('aD', this.da);
    const ix = new Uint32Array(SEGS * 6);
    for (let i = 0; i < SEGS; i++) { const a = i * 4, o = i * 6; ix[o] = a; ix[o + 1] = a + 1; ix[o + 2] = a + 3; ix[o + 3] = a; ix[o + 4] = a + 3; ix[o + 5] = a + 2; }
    this.geo.setIndex(new THREE.BufferAttribute(ix, 1)); this.geo.setDrawRange(0, 0);
    this.mesh = mesh(this.geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -5, uniforms: { uT: this.time },
      vertexShader: 'attribute vec4 aD; varying vec4 v; void main(){ v = aD; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec4 v; uniform float uT; ${NOISE}
        void main(){ float x = abs(v.x);
          float edge = 1. - smoothstep(.62, 1., x + (vns(vec2(v.y*26., v.x*2.)) - .5)*.34);
          float streak = vns(vec2(v.x*7.5 + 3., v.y*2.2))*.62 + vns(vec2(v.x*19., v.y*7.))*.38;
          float grain = vns(v.yx*vec2(120., 9.) + vec2(v.y*37., v.x*22.));
          float skip = smoothstep(.12, .62, vns(vec2(v.y*3.3, floor(v.x*1.5))) + v.z*.9);
          float shoulder = .72 + .38*smoothstep(.25, .75, x);
          float fade = 1. - smoothstep(26., 48., uT - v.w);
          float a = v.z*edge*shoulder*skip*mix(.35, 1.1, streak)*mix(.7, 1.05, grain)*fade;
          if (a < .004) discard; gl_FragColor = vec4(vec3(.010, .0085, .0075), min(a, .85)); }`,
    }), 4, 'tyre-marks');
  }
  /** Extend the ribbon of one wheel. alpha 0 closes it. */
  put(id: number, x: number, z: number, dx: number, dz: number, half: number, alpha: number, race: Race) {
    const w = this.w, o = id * 8;
    if (alpha <= 0.01) { w[o + 7] = -1; return; }
    const y = race.heightAt(x, z);
    if (!Number.isFinite(y)) { w[o + 7] = -1; return; }
    const open = w[o + 7] >= 0, mx = x - w[o], mz = z - w[o + 1], d = Math.hypot(mx, mz);
    if (open && d < 0.028) return;
    if (open && d > 0.6) { w[o + 7] = -1; return; }
    // ribbon runs along the motion; before there is any, along the wheel direction
    let tx = dx, tz = dz; if (open) { tx = mx / d; tz = mz / d; }
    // a wheel sliding sideways scrubs a wider line
    const wid = half * (1 + 0.55 * Math.abs(tx * dz - tz * dx)), lx = x + tz * wid, lz = z - tx * wid, rx = x - tz * wid, rz = z + tx * wid;
    if (open) {
      const i = this.head, p = i * 12, q = i * 16, a0 = w[o + 6], a1 = a0 + d, P = this.pos, D = this.dat, e = 0.004;
      const put = (k: number, X: number, Z: number) => { const h = race.heightAt(X, Z); P[p + k * 3] = X; P[p + k * 3 + 1] = (Number.isFinite(h) && Math.abs(h - y) < 0.1 ? h : y) + e; P[p + k * 3 + 2] = Z; };
      put(0, w[o + 2], w[o + 3]); put(1, w[o + 4], w[o + 5]); put(2, lx, lz); put(3, rx, rz);
      for (let k = 0; k < 4; k++) { D[q + k * 4] = k & 1 ? 1 : -1; D[q + k * 4 + 1] = k < 2 ? a0 : a1; D[q + k * 4 + 2] = k < 2 ? w[o + 7] : alpha; D[q + k * 4 + 3] = this.time.value; }
      if (!this.added) this.first = i;
      this.added = Math.min(SEGS, this.added + 1); this.head = (i + 1) % SEGS; this.used = Math.min(SEGS, this.used + 1);
      w[o + 6] = a1; w[o + 7] = alpha;
    } else { w[o + 6] = id * 7.3 + (this.time.value % 50); w[o + 7] = 0; }
    w[o] = x; w[o + 1] = z; w[o + 2] = lx; w[o + 3] = lz; w[o + 4] = rx; w[o + 5] = rz;
  }
  flush() {
    if (!this.added) return;
    const n1 = Math.min(this.added, SEGS - this.first), n2 = this.added - n1, r = this.r;
    r[0].start = this.first * 12; r[0].count = n1 * 12; r[1].start = this.first * 16; r[1].count = n1 * 16;
    this.pa.updateRanges.push(r[0]); this.da.updateRanges.push(r[1]);
    if (n2 > 0) { r[2].start = 0; r[2].count = n2 * 12; r[3].start = 0; r[3].count = n2 * 16; this.pa.updateRanges.push(r[2]); this.da.updateRanges.push(r[3]); }
    this.pa.needsUpdate = this.da.needsUpdate = true; this.added = 0;
    this.geo.setDrawRange(0, this.used * 6); this.mesh.visible = true;
  }
  clear() { this.head = this.used = this.added = 0; this.w.fill(-1); this.geo.setDrawRange(0, 0); this.mesh.visible = false; }
}

// ------------------------------------------------------------------ dust

const DUST = 420;
class Dust {
  readonly mesh: THREE.Mesh; n = 0;
  private geo = quadGeo(); private aPos: Attr; private aA: Attr; private aB: Attr;
  // x y z size | vx vy vz grow | rot rotV alpha life | age variant drag erode | r g b ground
  private s = new Float32Array(DUST * 20);
  constructor() {
    this.aPos = new Attr(this.geo, 'iPos', 4, DUST); this.aA = new Attr(this.geo, 'iA', 4, DUST); this.aB = new Attr(this.geo, 'iB', 4, DUST);
    this.mesh = mesh(this.geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { ...U, uPuff: { value: puffAtlas(192) } } as Record<string, THREE.IUniform>,
      vertexShader: `attribute vec4 iPos, iA, iB; varying vec2 vUv; varying vec3 vKey, vAmb, vL, vTint; varying vec4 vS; uniform sampler2D sLM; uniform vec4 sTbl;
        ${SHADOW}
        void main(){ vec3 p = iPos.xyz; float c = cos(iA.x), s = sin(iA.x);
          vec3 R = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), V = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]), F = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
          vec3 X = R*c + V*s, Y = V*c - R*s; vec3 w = p + (X*position.x + Y*position.y)*iPos.w;
          vec2 cell = vec2(mod(iA.w, 2.), floor(iA.w*.5)); vUv = (cell + .5 + position.xy*.49)*.5;
          vec4 mv = viewMatrix * vec4(w, 1.); gl_Position = projectionMatrix * mv;
          vS = vec4(iA.y*smoothstep(.12, .7, -mv.z), iA.z, w.y - iB.w, iPos.w); vTint = iB.rgb;
          vAmb = textureLod(sLM, p.xz*sTbl.zw + .5, 2.).rgb;
          float vis = (sOne(p + vec3(0., .02, 0.)) + sOne(w + vec3(0., .05, 0.)) + sOne(p + (X*position.x*.4 + vec3(0., .1, 0.))))/3.;
          vKey = sKeyE(p)*vis; vec3 L = sNF.z > .5 ? sKeyAxis : normalize(sKeyPos - p); vL = vec3(dot(L, X), dot(L, Y), dot(L, F)); }`,
      fragmentShader: `uniform sampler2D uPuff; varying vec2 vUv; varying vec3 vKey, vAmb, vL, vTint; varying vec4 vS;
        void main(){ vec4 t = texture2D(uPuff, vUv); vec3 n = vec3(t.rg*2. - 1., 0.); n.z = sqrt(max(0., 1. - dot(n.xy, n.xy)));
          float d = smoothstep(vS.y, vS.y + .42, t.a); float a = d*vS.x*smoothstep(-.004, .03 + vS.w*.35, vS.z);
          if (a < .003) discard;
          float wrap = dot(n, vL)*.5 + .5; float thin = 1. - d*.6;
          vec3 c = vTint*(vAmb*mix(.7, 1.05, t.b) + vKey*(mix(.28, 1.15, wrap*wrap)*mix(.65, 1., t.b) + .55*pow(max(-vL.z, 0.), 3.)*thin));
          gl_FragColor = vec4(c, a);${OUT}}`,
    }), 24, 'dust');
  }
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, grow: number, alpha: number, life: number, r = 0.8, g = 0.73, b = 0.63, ground = 0, drag = 3) {
    const i = this.n < DUST ? this.n++ : (rnd() * DUST) | 0, o = i * 20, s = this.s;
    s[o] = x; s[o + 1] = y; s[o + 2] = z; s[o + 3] = size; s[o + 4] = vx; s[o + 5] = vy; s[o + 6] = vz; s[o + 7] = grow;
    s[o + 8] = rnd() * TAU; s[o + 9] = srnd() * 0.9; s[o + 10] = alpha; s[o + 11] = life; s[o + 12] = 0; s[o + 13] = (rnd() * 4) | 0; s[o + 14] = drag; s[o + 15] = 0.02 + rnd() * 0.1;
    s[o + 16] = r; s[o + 17] = g; s[o + 18] = b; s[o + 19] = ground;
  }
  update(dt: number) {
    const s = this.s, P = this.aPos.a, A = this.aA.a, B = this.aB.a;
    for (let i = 0; i < this.n; i++) {
      let o = i * 20;
      s[o + 12] += dt;
      if (s[o + 12] >= s[o + 11]) { this.n--; if (i < this.n) s.copyWithin(o, this.n * 20, this.n * 20 + 20); i--; continue; }
      const t = s[o + 12] / s[o + 11], k = Math.exp(-s[o + 14] * dt);
      s[o + 4] *= k; s[o + 6] *= k; s[o + 5] = s[o + 5] * k - 0.035 * dt;
      s[o] += s[o + 4] * dt; s[o + 1] = Math.max(s[o + 19] + 0.005, s[o + 1] + s[o + 5] * dt); s[o + 2] += s[o + 6] * dt; s[o + 8] += s[o + 9] * dt * (1 - t * 0.7);
      const j = i * 4, q = 1 - Math.pow(1 - t, 2.4);
      P[j] = s[o]; P[j + 1] = s[o + 1]; P[j + 2] = s[o + 2]; P[j + 3] = s[o + 3] + s[o + 7] * q;
      A[j] = s[o + 8]; A[j + 1] = s[o + 10] * Math.min(1, t * 9) * Math.pow(1 - t, 1.35); A[j + 2] = s[o + 15] + t * t * 0.42; A[j + 3] = s[o + 13];
      B[j] = s[o + 16]; B[j + 1] = s[o + 17]; B[j + 2] = s[o + 18]; B[j + 3] = s[o + 19];
    }
    this.geo.instanceCount = this.n; this.mesh.visible = this.n > 0; this.aPos.flush(this.n); this.aA.flush(this.n); this.aB.flush(this.n);
  }
}

// ------------------------------------------------------------------ sparks (also airborne lint streaks)

const SPARKS = 520;
class Sparks {
  readonly mesh: THREE.Mesh; n = 0; readonly px = { value: 0.002 };
  private geo = quadGeo(); private aP: Attr; private aV: Attr; private aC: Attr;
  // x y z width | vx vy vz kind | age life heat bounce | r g b seed      kind 0 = spark, 1 = lint streak (static in the air)
  private s = new Float32Array(SPARKS * 16);
  constructor() {
    this.aP = new Attr(this.geo, 'iPos', 4, SPARKS); this.aV = new Attr(this.geo, 'iTail', 4, SPARKS); this.aC = new Attr(this.geo, 'iCol', 4, SPARKS);
    this.mesh = mesh(this.geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uPx: this.px },
      vertexShader: /* glsl */`attribute vec4 iPos, iTail, iCol; uniform float uPx; varying vec2 vP; varying vec4 vC; varying float vR;
        void main(){ vec3 a = (viewMatrix*vec4(iPos.xyz, 1.)).xyz, b = (viewMatrix*vec4(iPos.xyz - iTail.xyz, 1.)).xyz;
          b.z = min(b.z, -.04); if (a.z > -.05) { gl_Position = vec4(2., 2., 2., 1.); return; }
          vec2 d = a.xy/-a.z - b.xy/-b.z; float L = length(d); vec2 t = L > 1e-5 ? d/L : vec2(0., 1.), n = vec2(-t.y, t.x);
          float k = position.y*.5 + .5; vec3 p = mix(b, a, k); float w = max(iPos.w, uPx*-p.z);
          float len = L*-p.z; vR = w/(w + len*.5); p.xy += n*position.x*w + t*position.y*w;
          vP = position.xy; vC = vec4(iCol.rgb, iCol.a*min(1., iPos.w/w)); gl_Position = projectionMatrix*vec4(p, 1.); }`,
      fragmentShader: `varying vec2 vP; varying vec4 vC; varying float vR;
        void main(){ float k = vP.y*.5 + .5; float x = abs(vP.x)/mix(.35, 1., smoothstep(0., .85, k)); float core = exp(-x*x*5.);
          float along = mix(pow(k, 1.6), 1., vR)*smoothstep(1., 1. - vR*.9 - .02, k)*smoothstep(0., vR*.9 + .02, k);
          gl_FragColor = vec4(vC.rgb*(core*along*vC.a), 1.);${OUT}}`,
    }), 26, 'sparks');
  }
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, width: number, life: number, r: number, g: number, b: number, kind = 0) {
    const i = this.n < SPARKS ? this.n++ : (rnd() * SPARKS) | 0, o = i * 16, s = this.s;
    s[o] = x; s[o + 1] = y; s[o + 2] = z; s[o + 3] = width; s[o + 4] = vx; s[o + 5] = vy; s[o + 6] = vz; s[o + 7] = kind; s[o + 8] = 0; s[o + 9] = life; s[o + 10] = 1; s[o + 11] = 0.3 + rnd() * 0.3;
    s[o + 12] = r; s[o + 13] = g; s[o + 14] = b; s[o + 15] = rnd() * TAU;
  }
  update(dt: number, race: Race, cvx: number, cvy: number, cvz: number) {
    const s = this.s, P = this.aP.a, T = this.aV.a, C = this.aC.a, sh = 1 / 38;
    for (let i = 0; i < this.n; i++) {
      const o = i * 16; s[o + 8] += dt;
      if (s[o + 8] >= s[o + 9]) { this.n--; if (i < this.n) s.copyWithin(o, this.n * 16, this.n * 16 + 16); i--; continue; }
      const t = s[o + 8] / s[o + 9], j = i * 4, lint = s[o + 7] > 0.5;
      let cr = s[o + 12], cg = s[o + 13], cb = s[o + 14], a: number;
      if (!lint) {
        const k = Math.exp(-1.1 * dt); s[o + 4] *= k; s[o + 6] *= k; s[o + 5] = s[o + 5] * k - G * 0.8 * dt;
        s[o] += s[o + 4] * dt; s[o + 1] += s[o + 5] * dt; s[o + 2] += s[o + 6] * dt;
        if (s[o + 5] < 0 && s[o + 1] < 0.6) {
          const h = race.heightAt(s[o], s[o + 2]) + 0.006;
          if (s[o + 1] < h && s[o + 1] > h - 0.25) { s[o + 1] = h; s[o + 5] *= -s[o + 11]; s[o + 4] = s[o + 4] * 0.72 + srnd() * 0.35; s[o + 6] = s[o + 6] * 0.72 + srnd() * 0.35; s[o + 8] += s[o + 9] * 0.06; }
        }
        // cools: green and blue die first, with a short crackle at the end
        const c = t * t; cg *= 1 - 0.62 * c; cb *= 1 - 0.88 * c;
        a = (1 - t * t * t) * (t > 0.6 ? 0.55 + 0.45 * Math.sin(s[o + 15] + s[o + 8] * 140) : 1);
      } else a = Math.sin(Math.min(1, t) * Math.PI);
      P[j] = s[o]; P[j + 1] = s[o + 1]; P[j + 2] = s[o + 2]; P[j + 3] = s[o + 3];
      // streak = motion relative to the (panning) camera during the exposure
      const rel = lint ? 1 : 0.55;
      T[j] = (s[o + 4] - cvx * rel) * sh; T[j + 1] = (s[o + 5] - cvy * rel) * sh; T[j + 2] = (s[o + 6] - cvz * rel) * sh; T[j + 3] = 0;
      C[j] = cr; C[j + 1] = cg; C[j + 2] = cb; C[j + 3] = a;
    }
    this.geo.instanceCount = this.n; this.mesh.visible = this.n > 0; this.aP.flush(this.n); this.aV.flush(this.n); this.aC.flush(this.n);
  }
}

// ------------------------------------------------------------------ flames, halos, light spilled on the table

const FLAMES = 96;
class Flames {
  readonly mesh: THREE.Mesh; n = 0; readonly time = { value: 0 };
  private geo = quadGeo(6); private aP: Attr; private aD: Attr; private aC: Attr;
  constructor() {
    this.aP = new Attr(this.geo, 'iPos', 4, FLAMES); this.aD = new Attr(this.geo, 'iDir', 4, FLAMES); this.aC = new Attr(this.geo, 'iCol', 4, FLAMES);
    this.mesh = mesh(this.geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uT: this.time },
      vertexShader: /* glsl */`attribute vec4 iPos, iDir, iCol; varying vec2 vP; varying vec4 vC; varying float vSeed;
        void main(){ vP = position.xy; vC = iCol; vSeed = iDir.w; float k = position.y*.5 + .5; vec3 v;
          if (iCol.a < .5) { // flame: bends upwards as hot gas does
            float L = length(iDir.xyz); vec3 a = (viewMatrix*vec4(iPos.xyz, 1.)).xyz, e = (viewMatrix*vec4(iPos.xyz + iDir.xyz + vec3(0., L*.42, 0.), 1.)).xyz;
            vec2 d = e.xy - a.xy; d += vec2(0., 1e-4); d = normalize(d);
            v = (viewMatrix*vec4(iPos.xyz + iDir.xyz*k + vec3(0., L*.42*k*k, 0.), 1.)).xyz; v.xy += vec2(-d.y, d.x)*position.x*iPos.w; v.xy += d*(k - .3)*iPos.w*.7; v += normalize(-v)*.01; }
          else if (iCol.a < 1.5) { v = (viewMatrix*vec4(iPos.xyz, 1.)).xyz; v += normalize(-v)*.05; v.xy += position.xy*iPos.w; }
          else v = (viewMatrix*vec4(iPos.xyz + vec3(position.x, 0., position.y)*iPos.w, 1.)).xyz;
          gl_Position = projectionMatrix*vec4(v, 1.); }`,
      fragmentShader: `varying vec2 vP; varying vec4 vC; varying float vSeed; uniform float uT; ${NOISE}
        void main(){ vec3 c;
          if (vC.a < .5) { float t = vP.y*.5 + .5; float n = vns(vec2(vP.x*1.6 + vSeed*13., t*2.6 - uT*11.)), m = vns(vec2(vP.x*4. - vSeed*7., t*6. - uT*19.));
            float x = vP.x + (n - .5)*1.1*t + (m - .5)*.35*t; float tip = t*(.86 + .5*(n - .5) + .25*(m - .5));
            float w = mix(.26, .62, smoothstep(0., .34, tip))*sqrt(max(0., 1. - smoothstep(.3, 1., tip))); float q = abs(x)/max(w, .001);
            float body = smoothstep(1., .35, q)*step(.002, w), core = smoothstep(.75, .0, q)*smoothstep(.82, .12, tip);
            vec3 hot = mix(vec3(1., .34, .055), vec3(1., .66, .24), core); c = hot*body*(.55 + 2.6*core);
            c += vec3(.10, .24, .85)*smoothstep(.3, .02, t)*smoothstep(1.2, .3, q)*.8; c *= vC.rgb; c *= smoothstep(0., .05, t)*smoothstep(1., .8, abs(vP.x)); }
          else { float r = length(vP); c = vC.rgb*(vC.a < 1.5 ? exp(-r*r*7.)*.75 + .25*exp(-r*4.) : exp(-r*r*5.))*smoothstep(1., .6, r); }
          gl_FragColor = vec4(c, 1.);${OUT}}`,
    }), 25, 'flames');
  }
  begin() { this.n = 0; }
  put(type: 0 | 1 | 2, x: number, y: number, z: number, size: number, dx: number, dy: number, dz: number, sd: number, r: number, g: number, b: number) {
    if (this.n >= FLAMES) return;
    const j = this.n++ * 4, P = this.aP.a, D = this.aD.a, C = this.aC.a;
    P[j] = x; P[j + 1] = y; P[j + 2] = z; P[j + 3] = size; D[j] = dx; D[j + 1] = dy; D[j + 2] = dz; D[j + 3] = sd; C[j] = r; C[j + 1] = g; C[j + 2] = b; C[j + 3] = type;
  }
  end() { this.geo.instanceCount = this.n; this.mesh.visible = this.n > 0; this.aP.flush(this.n); this.aD.flush(this.n); this.aC.flush(this.n); }
}

// ------------------------------------------------------------------ scraps: confetti, paint chips, wood splinters, foil

const SCRAPS = 900;
const PAPER = ['#d9cdb4', '#b5402c', '#c98f2b', '#2f6f6a', '#26406b', '#d8a7a0', '#e6e1d3', '#6d7f3f'].map((h) => new THREE.Color(h));
const enum Kind { Paper, Chip, Foil }
class Scraps {
  readonly mesh: THREE.InstancedMesh; n = 0;
  // 0 x y z | 3 vx vy vz | 6 qx qy qz qw | 10 wx wy wz | 13 sx sz | 15 r g b | 18 kind age life rest(0 air, 0..1 settling, 2 asleep) | 22 phase yawRest ground bend
  private s = new Float32Array(SCRAPS * 26); private live = 0; private rm: Range = { start: 0, count: 0 }; private rc: Range = { start: 0, count: 0 };
  readonly key = new THREE.Vector3(0, 1, 0);
  constructor(stage: StageLike) {
    const g = new THREE.BufferGeometry(), p: number[] = [], nn: number[] = [], uv: number[] = [], ix: number[] = [];
    for (let i = 0; i <= 3; i++) { const u = i / 3 - 0.5, y = 0.16 * (1 - u * u * 4) - 0.05, s = 1.28 * u; for (const v of [-0.5, 0.5]) { p.push(v, y, u); const l = Math.hypot(1, s); nn.push(0, 1 / l, s / l); uv.push(v + 0.5, u + 0.5); } }
    for (let i = 0; i < 3; i++) { const a = i * 2; ix.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix);
    const m = stage.makeDynamicMaterial(new THREE.MeshStandardMaterial({ name: 'scrap', color: '#ffffff', roughness: 0.72, metalness: 0, side: THREE.DoubleSide }));
    this.mesh = new THREE.InstancedMesh(g, m, SCRAPS); this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(SCRAPS * 3).fill(1), 3); this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0; this.mesh.visible = false; this.mesh.frustumCulled = false; this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.name = 'scraps';
  }
  add(kind: Kind, x: number, y: number, z: number, vx: number, vy: number, vz: number, w: number, l: number, r: number, g: number, b: number, life: number) {
    let i: number;
    if (this.n < SCRAPS) i = this.n++; else { i = (rnd() * SCRAPS) | 0; if (kind !== Kind.Paper && this.s[i * 26 + 18] === Kind.Paper) return; }
    const o = i * 26, s = this.s;
    s[o] = x; s[o + 1] = y; s[o + 2] = z; s[o + 3] = vx; s[o + 4] = vy; s[o + 5] = vz;
    let a = srnd(), c = srnd(), d = srnd(), e = srnd(); const q = Math.hypot(a, c, d, e) || 1; a /= q; c /= q; d /= q; e /= q;
    s[o + 6] = a; s[o + 7] = c; s[o + 8] = d; s[o + 9] = e; const sp = kind === Kind.Paper ? 11 : 26; s[o + 10] = srnd() * sp; s[o + 11] = srnd() * sp * 0.5; s[o + 12] = srnd() * sp;
    s[o + 13] = w; s[o + 14] = l; s[o + 15] = r; s[o + 16] = g; s[o + 17] = b; s[o + 18] = kind; s[o + 19] = 0; s[o + 20] = life; s[o + 21] = 0; s[o + 22] = rnd() * TAU; s[o + 23] = rnd() * TAU; s[o + 24] = 0; s[o + 25] = 0.4 + rnd() * 0.9;
    this.live = 1;
  }
  /** Air pushed by passing cars lifts paper that already landed. */
  wake(x: number, z: number, vx: number, vz: number, speed: number, dt: number) {
    if (speed < 1.5) return;
    const s = this.s, R = 0.34;
    for (let i = 0; i < this.n; i++) {
      const o = i * 26; if (s[o + 21] < 2) continue;
      const dx = s[o] - x, dz = s[o + 2] - z, d2 = dx * dx + dz * dz;
      if (d2 > R * R || rnd() > dt * speed * 5) continue;
      const k = 1 - Math.sqrt(d2) / R; s[o + 21] = 0; s[o + 3] = vx * (0.2 + 0.4 * k) + dx * 3 + srnd() * 0.4; s[o + 4] = (0.5 + rnd() * 1.1) * (0.4 + speed * 0.14); s[o + 5] = vz * (0.2 + 0.4 * k) + dz * 3 + srnd() * 0.4;
      s[o + 10] = srnd() * 14; s[o + 11] = srnd() * 7; s[o + 12] = srnd() * 14; this.live = 1;
    }
  }
  update(dt: number, race: Race, cam: THREE.Vector3) {
    if (!this.live) return;
    const s = this.s, M = this.mesh.instanceMatrix.array as Float32Array, C = this.mesh.instanceColor!.array as Float32Array;
    let awake = 0;
    for (let i = 0; i < this.n; i++) {
      const o = i * 26, kind = s[o + 18]; s[o + 19] += dt;
      if (s[o + 19] >= s[o + 20]) { this.n--; if (i < this.n) s.copyWithin(o, this.n * 26, this.n * 26 + 26); i--; awake = 1; continue; }
      const paper = kind === Kind.Paper, left = s[o + 20] - s[o + 19];
      if (s[o + 21] < 2) {
        awake = 1;
        if (s[o + 21] === 0) { // airborne
          const ph = (s[o + 22] += dt * (paper ? 6.5 : 0));
          if (paper || kind === Kind.Foil) {
            // paper reaches terminal velocity quickly and slides sideways along its tilt
            const k = Math.exp(-(paper ? 3.1 : 2.4) * dt); s[o + 3] *= k; s[o + 5] *= k; s[o + 4] = (s[o + 4] + 0.95) * k - 0.95 - (paper ? 0 : 0.3 * dt);
            const sw = paper ? 1.5 : 0.5; s[o + 3] += Math.cos(ph + s[o + 23]) * sw * dt; s[o + 5] += Math.sin(ph * 0.83 + s[o + 23] * 2) * sw * dt; s[o + 4] += Math.sin(ph * 2) * 0.9 * dt * (paper ? 1 : 0);
          } else s[o + 4] -= G * 0.75 * dt;
          s[o] += s[o + 3] * dt; s[o + 1] += s[o + 4] * dt; s[o + 2] += s[o + 5] * dt;
          // integrate orientation
          const wx = s[o + 10] * dt * 0.5, wy = s[o + 11] * dt * 0.5, wz = s[o + 12] * dt * 0.5; let a = s[o + 6], b = s[o + 7], c = s[o + 8], d = s[o + 9];
          const na = a + d * wx + b * wz - c * wy, nb = b + d * wy + c * wx - a * wz, nc = c + d * wz + a * wy - b * wx, nd = d - a * wx - b * wy - c * wz, l = 1 / Math.hypot(na, nb, nc, nd);
          s[o + 6] = na * l; s[o + 7] = nb * l; s[o + 8] = nc * l; s[o + 9] = nd * l;
          if (s[o + 4] < 0 && s[o + 1] < 0.8) {
            const h = race.heightAt(s[o], s[o + 2]);
            if (h > -1 && s[o + 1] <= h + 0.008) {
              s[o + 1] = h + 0.005 + rnd() * 0.004; s[o + 24] = s[o + 1];
              if (!paper && s[o + 4] < -0.7) { s[o + 4] *= -0.35; s[o + 3] *= 0.6; s[o + 5] *= 0.6; }
              else { s[o + 21] = 0.01; s[o + 3] *= paper ? 0.35 : 0.5; s[o + 5] *= paper ? 0.35 : 0.5; }
            } else if (s[o + 1] < -6) s[o + 19] = s[o + 20];
          }
        } else { // sliding to rest, turning flat
          s[o + 21] += dt * 5; const k = Math.exp(-9 * dt); s[o + 3] *= k; s[o + 5] *= k; s[o] += s[o + 3] * dt; s[o + 2] += s[o + 5] * dt;
          const ya = s[o + 23] * 0.5, tx = (s[o + 25] - 0.8) * 0.09, tq1 = Math.sin(ya), tq3 = Math.cos(ya), f = 1 - Math.exp(-16 * dt), sg = s[o + 7] * tq1 + s[o + 9] * tq3 < 0 ? -1 : 1;
          s[o + 6] = mix(s[o + 6], tx * sg, f); s[o + 7] = mix(s[o + 7], tq1 * sg, f); s[o + 8] = mix(s[o + 8], tx * 0.6 * sg, f); s[o + 9] = mix(s[o + 9], tq3 * sg, f);
          const l = 1 / Math.hypot(s[o + 6], s[o + 7], s[o + 8], s[o + 9]); s[o + 6] *= l; s[o + 7] *= l; s[o + 8] *= l; s[o + 9] *= l;
          if (s[o + 21] >= 2) s[o + 21] = 2;
        }
      } else if (left < 0.6) awake = 1;
      const q0 = s[o + 6], q1 = s[o + 7], q2 = s[o + 8], q3 = s[o + 9], sh = Math.min(1, left * 2), sx = s[o + 13] * sh, sz = s[o + 14] * sh, sy = sz * s[o + 25], m = i * 16;
      const xx = q0 * q0, yy = q1 * q1, zz = q2 * q2, xy = q0 * q1, xz = q0 * q2, yz = q1 * q2, wx2 = q3 * q0, wy2 = q3 * q1, wz2 = q3 * q2;
      M[m] = (1 - 2 * (yy + zz)) * sx; M[m + 1] = 2 * (xy + wz2) * sx; M[m + 2] = 2 * (xz - wy2) * sx; M[m + 3] = 0;
      const ux = 2 * (xy - wz2), uy = 1 - 2 * (xx + zz), uz = 2 * (yz + wx2); M[m + 4] = ux * sy; M[m + 5] = uy * sy; M[m + 6] = uz * sy; M[m + 7] = 0;
      M[m + 8] = 2 * (xz + wy2) * sz; M[m + 9] = 2 * (yz - wx2) * sz; M[m + 10] = (1 - 2 * (xx + yy)) * sz; M[m + 11] = 0; M[m + 12] = s[o]; M[m + 13] = s[o + 1]; M[m + 14] = s[o + 2]; M[m + 15] = 1;
      let gl = 1;
      if (kind === Kind.Foil) { // specular flash: half vector between key light and lens
        let vx = cam.x - s[o], vy = cam.y - s[o + 1], vz = cam.z - s[o + 2]; const vl = 1 / (Math.hypot(vx, vy, vz) || 1); vx = vx * vl + this.key.x; vy = vy * vl + this.key.y; vz = vz * vl + this.key.z; const hl = 1 / (Math.hypot(vx, vy, vz) || 1);
        const nh = Math.abs(ux * vx + uy * vy + uz * vz) * hl; gl = 0.35 + 26 * Math.pow(nh, 60);
      }
      const c = i * 3; C[c] = s[o + 15] * gl; C[c + 1] = s[o + 16] * gl; C[c + 2] = s[o + 17] * gl;
    }
    this.live = awake; this.mesh.count = this.n; this.mesh.visible = this.n > 0;
    if (this.n) {
      this.rm.start = 0; this.rm.count = this.n * 16; this.rc.start = 0; this.rc.count = this.n * 3; const im = this.mesh.instanceMatrix, ic = this.mesh.instanceColor!;
      im.updateRanges.length = 0; im.updateRanges.push(this.rm); ic.updateRanges.length = 0; ic.updateRanges.push(this.rc); im.needsUpdate = ic.needsUpdate = true;
    }
  }
  clear() { this.n = 0; this.live = 0; this.mesh.count = 0; this.mesh.visible = false; }
}

// ------------------------------------------------------------------ public API

const LEVEL = [[1, 0.84, 0.58], [1, 0.84, 0.58], [1, 0.5, 0.13], [0.62, 0.8, 1.25]] as const; // warm white, amber, blue-white
const _c = new THREE.Color();

export class Vfx {
  private marks = new Marks(); private dust = new Dust(); private sparks = new Sparks(); private flames = new Flames(); private scraps: Scraps;
  private acc = new Float32Array(MAX_CARS * 4); // dust, sparks, flame sparks, ground dust
  private flame = new Float32Array(MAX_CARS); private burst = new Float32Array(MAX_CARS); private glow = new Float32Array(MAX_CARS); private prevResp = new Float32Array(MAX_CARS);
  private flash = new Float32Array(8 * 5); private flashI = 0; // x y z size ttl
  private cam = new THREE.Vector3(); private cv = new THREE.Vector3(); private camInit = false; private t = 0; private lint = 0;
  private amb = new THREE.Color(0.2, 0.17, 0.15); private ambT = 0;
  private party = 0; private partyT = 0; private px = 0; private pz = 0; private ptx = 0; private ptz = 1; private half = 0.85;

  constructor(private stage: StageLike) {
    this.scraps = new Scraps(stage);
    stage.dynamicRoot.add(this.marks.mesh, this.dust.mesh, this.sparks.mesh, this.flames.mesh, this.scraps.mesh);
  }

  setRace(race: Race): void {
    this.clear();
    const s = race.path.at(0), k = race.def.lights.key; this.px = s.x; this.pz = s.z; this.ptx = s.tx; this.ptz = s.tz; this.half = race.def.road.width / 2;
    this.scraps.key.set(k.pos[0], k.pos[1], k.pos[2]).normalize();
  }

  clear(): void {
    this.marks.clear(); this.scraps.clear(); this.dust.n = this.sparks.n = this.flames.n = 0; this.dust.mesh.visible = this.sparks.mesh.visible = this.flames.mesh.visible = false;
    this.acc.fill(0); this.flame.fill(0); this.burst.fill(0); this.glow.fill(0); this.flash.fill(0); this.prevResp.fill(0); this.party = 0; this.camInit = false;
  }

  onEvent(e: GameEvent, race: Race): void {
    if (!('car' in e)) return;
    const c = race.cars[e.car], r = rigs[e.car];
    if (!c || c.isGhost) return;
    switch (e.type) {
      case 'hit': {
        const k = clamp(e.impulse / 4, 0, 1), y = Math.max(e.y, c.y + 0.03), metal = e.other >= 0;
        if (k < 0.04) return;
        this.spray(e.x, y + 0.03, e.z, e.nx, e.nz, Math.round((metal ? 26 : 12) * k + 2), 1.2 + 2.6 * k, 0, c.vx * 0.35, c.vz * 0.35);
        for (let i = 0, n = Math.round(12 * k); i < n; i++) {
          const wood = !metal && i % 2 === 0; if (wood) _c.setRGB(0.34, 0.22, 0.12); else this.paint(metal && i % 2 ? race.cars[e.other] : c);
          const s = 0.007 + rnd() * 0.013 * (0.5 + k); this.scraps.add(Kind.Chip, e.x, y + 0.04, e.z, e.nx * (0.5 + rnd()) * 1.4 * k + srnd() * 0.9 + c.vx * 0.3, 0.8 + rnd() * 2.2 * k, e.nz * (0.5 + rnd()) * 1.4 * k + srnd() * 0.9 + c.vz * 0.3, s, s * (0.8 + rnd() * 1.4), _c.r, _c.g, _c.b, 3.5 + rnd() * 3);
        }
        for (let i = 0, n = Math.round(2 + 6 * k); i < n; i++) this.dust.add(e.x + srnd() * 0.05, y * 0.6 + 0.02, e.z + srnd() * 0.05, e.nx * k * 1.2 + srnd() * 0.5, 0.15 + rnd() * 0.35, e.nz * k * 1.2 + srnd() * 0.5, 0.05, 0.16 + 0.16 * k, 0.16 + 0.2 * k, 0.6 + rnd() * 0.5, 0.8, 0.73, 0.63, c.y);
        if (k > 0.35) this.flashAt(e.x, y + 0.05, e.z, 0.1 + 0.16 * k);
        break;
      }
      case 'knock': {
        const k = clamp(e.impulse / 4, 0.05, 1);
        for (let i = 0, n = 1 + Math.round(4 * k); i < n; i++) this.dust.add(e.x + srnd() * 0.05, 0.03, e.z + srnd() * 0.05, srnd() * 0.5 + c.vx * 0.12, 0.12 + rnd() * 0.2, srnd() * 0.5 + c.vz * 0.12, 0.04, 0.13 + 0.12 * k, 0.12 + 0.14 * k, 0.5 + rnd() * 0.4);
        if (k > 0.3) this.spray(e.x, c.y + 0.07, e.z, -c.vx * 0.1, -c.vz * 0.1, 3, 1.4, 0, c.vx * 0.5, c.vz * 0.5);
        break;
      }
      case 'land': this.ring(c, clamp(e.impulse / 4.5, 0.12, 1)); if (e.impulse > 2.2 && r?.active) for (let w = 2; w < 4; w++) this.spray(r.wheels[w].x, r.wheels[w].y + 0.01, r.wheels[w].z, 0, 0, 7, 1.1, 0, c.vx * 0.55, c.vz * 0.55); break;
      case 'driftLevel': if (r?.active) for (let w = 2; w < 4; w++) this.spray(r.wheels[w].x, r.wheels[w].y + 0.012, r.wheels[w].z, -Math.sin(c.yaw), -Math.cos(c.yaw), 9 + e.level * 3, 1.9, e.level, c.vx * 0.5, c.vz * 0.5); this.glow[e.car] = 1; break;
      case 'boost': {
        this.burst[e.car] = 1;
        const bx = -Math.sin(c.yaw), bz = -Math.cos(c.yaw), n = r?.exhaust.length ?? 0;
        for (let i = 0; i < n; i++) { const p = r!.exhaust[i]; this.spray(p.x, p.y, p.z, bx, bz, 9 + e.level * 3, 2.1, 0, c.vx * 0.5, c.vz * 0.5); }
        for (let i = 0; i < 5; i++) this.dust.add(c.x + bx * 0.36 + srnd() * 0.08, c.y + 0.03, c.z + bz * 0.36 + srnd() * 0.08, bx * (0.5 + rnd()) + srnd() * 0.3, 0.1 + rnd() * 0.2, bz * (0.5 + rnd()) + srnd() * 0.3, 0.05, 0.22, 0.22, 0.6 + rnd() * 0.4, 0.8, 0.73, 0.63, c.y);
        if (e.source === 'pad') for (let i = 0; i < 46; i++) {
          const a = srnd() * 0.13, q = srnd() * 0.3, x = c.x + Math.cos(c.yaw) * a - bx * q, z = c.z - Math.sin(c.yaw) * a - bz * q, hot = rnd() < 0.72, s = 0.007 + rnd() * 0.013;
          this.scraps.add(Kind.Foil, x, c.y + 0.02 + rnd() * 0.06, z, c.vx * (0.35 + rnd() * 0.4) + srnd() * 0.8, 0.6 + rnd() * 1.7, c.vz * (0.35 + rnd() * 0.4) + srnd() * 0.8, s, s * (1 + rnd()), hot ? 0.95 : 0.85, hot ? 0.42 : 0.83, hot ? 0.13 : 0.78, 1.6 + rnd() * 1.8);
        }
        break;
      }
      case 'finish': if (c.isPlayer) { this.party = 1; this.partyT = 0; } else this.popper(rnd() < 0.5 ? 1 : -1, 26, 0.8); break;
      case 'respawn': break;
    }
  }

  update(race: Race, dt: number): void {
    dt = Math.min(dt, 0.05); this.t += dt; this.marks.time.value = this.t; this.flames.time.value = this.t;
    const cam = this.stage.camera, cp = cam.position;
    if (dt > 1e-5) {
      if (!this.camInit) { this.cam.copy(cp); this.camInit = true; }
      const f = 1 - Math.exp(-18 * dt), vx = (cp.x - this.cam.x) / dt, vy = (cp.y - this.cam.y) / dt, vz = (cp.z - this.cam.z) / dt;
      if (Math.hypot(vx, vy, vz) < 14) { this.cv.x += (vx - this.cv.x) * f; this.cv.y += (vy - this.cv.y) * f; this.cv.z += (vz - this.cv.z) * f; } else this.cv.set(0, 0, 0);
      this.cam.copy(cp);
    }
    this.sparks.px.value = 1.5 / (cam.projectionMatrix.elements[5] * Math.max(1, this.stage.renderer.domElement.height)); // ~0.75 px half width
    this.flames.begin();
    for (const c of race.cars) {
      const r = rigs[c.index];
      if (c.isGhost || !r || !r.active || c.index >= MAX_CARS) continue;
      const far = Math.hypot(c.x - cp.x, c.z - cp.z), lod = c.isPlayer ? 1 : clamp(1.25 - far / 9, 0.12, 0.8);
      this.car(c, r, dt, lod, race);
    }
    for (let i = 0; i < 8; i++) { const o = i * 5, f = this.flash; if (f[o + 4] > 0) { const k = f[o + 4] / 0.09; this.flames.put(1, f[o], f[o + 1], f[o + 2], f[o + 3], 0, 0, 0, 0, 3.2 * k, 2.1 * k, 1.1 * k); f[o + 4] -= dt; } }
    if (this.party > 0) this.celebrate(dt);
    this.streaks(race.cars[0], dt);
    this.marks.flush(); this.dust.update(dt); this.sparks.update(dt, race, this.cv.x, this.cv.y, this.cv.z); this.flames.end(); this.scraps.update(dt, race, cp);
  }

  // ---------------------------------------------------------------- per car

  private car(c: CarState, r: CarRig, dt: number, lod: number, race: Race) {
    const i = c.index, a = i * 4, acc = this.acc, V = Math.hypot(c.vx, c.vz), fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), side = Math.abs(c.vx * fz - c.vz * fx);
    const down = c.grounded && c.respawn <= 0;
    // --- rubber
    let rear = 0, front = 0;
    if (down) {
      if (c.drifting) { rear = 0.3 + 0.13 * c.driftLevel; front = 0.13; }
      else if (side > 0.7) rear = clamp((side - 0.7) * 0.28, 0, 0.35);
      if (c.brake > 0.4 && c.speed > 1.2) { rear = Math.max(rear, 0.3 * c.brake); front = Math.max(front, 0.26 * c.brake); }
      if (this.burst[i] > 0.3 && V < 7) rear = Math.max(rear, 0.42 * this.burst[i]);
      if (c.throttle > 0.6 && c.speed > 0.15 && c.speed < 1.6) rear = Math.max(rear, 0.3 * (1 - c.speed / 1.6));
    }
    for (let w = 0; w < 4; w++) { const p = r.wheels[w]; this.marks.put(i * 4 + w, p.x, p.z, fx, fz, r.tyreWidth * 0.5, w < 2 ? front : rear, race); }
    // --- dust
    let rate = 0;
    if (down) { if (c.drifting) rate = 34 + c.driftLevel * 5; else if (rear > 0.12) rate = 22; else if (V > 1) rate = c.onRoad ? 1.5 : 13; }
    acc[a] += rate * lod * dt;
    while (acc[a] >= 1) {
      acc[a]--; const p = r.wheels[2 + ((rnd() * 2) | 0)], heavy = c.drifting || rear > 0.12, k = heavy ? 1 : 0.6, lag = rnd() * dt;
      const kick = c.drifting ? -c.driftDir * 0.35 : 0; // thrown to the outside of the slide
      this.dust.add(p.x - c.vx * lag + srnd() * 0.02, p.y + 0.012, p.z - c.vz * lag + srnd() * 0.02, c.vx * 0.2 - fx * 0.35 + fz * kick * -1 + srnd() * 0.22, 0.1 + rnd() * 0.24 * k, c.vz * 0.2 - fz * 0.35 + fx * kick + srnd() * 0.22, 0.028 + rnd() * 0.02, (0.11 + rnd() * 0.13) * k, (0.17 + rnd() * 0.13) * (heavy ? 1 : 0.55), 0.55 + rnd() * 0.65, 0.8, 0.73, 0.63, p.y, 2.6);
    }
    // --- drift sparks
    const lv = down && c.drifting ? c.driftLevel : 0;
    this.glow[i] = Math.max(0, this.glow[i] - dt * 3.5);
    if (lv > 0) {
      acc[a + 1] += (lv === 1 ? 46 : lv === 2 ? 74 : 100) * lod * dt; const L = LEVEL[lv];
      while (acc[a + 1] >= 1) { acc[a + 1]--; const p = r.wheels[2 + ((rnd() * 2) | 0)], hot = 5 + rnd() * 6; this.one(p.x + srnd() * 0.012, p.y + 0.01, p.z + srnd() * 0.012, c.vx * (0.3 + rnd() * 0.45) - fx * (0.4 + rnd() * 1.5) + srnd() * 0.75, 0.35 + rnd() * rnd() * 2.6, c.vz * (0.3 + rnd() * 0.45) - fz * (0.4 + rnd() * 1.5) + srnd() * 0.75, 0.0022 + rnd() * 0.0028, 0.16 + rnd() * 0.42, L[0] * hot, L[1] * hot, L[2] * hot); }
      const fl = (0.75 + 0.25 * Math.sin(this.t * 61 + i) * Math.sin(this.t * 37)) * (1 + this.glow[i] * 2.2);
      for (let w = 2; w < 4; w++) { const p = r.wheels[w]; this.flames.put(1, p.x - fx * 0.02, p.y + 0.02, p.z - fz * 0.02, 0.06 + 0.012 * lv, 0, 0, 0, 0, L[0] * fl * 1.1, L[1] * fl * 1.1, L[2] * fl * 1.1); this.flames.put(2, p.x - fx * 0.05, p.y + 0.008, p.z - fz * 0.05, 0.2 + 0.03 * lv, 0, 0, 0, 0, L[0] * fl * 0.16, L[1] * fl * 0.12, L[2] * fl * 0.09); }
    } else acc[a + 1] = 0;
    // --- boost flame
    const want = c.respawn > 0 ? 0 : c.boost > 0.02 ? 0.45 + 0.55 * Math.min(1, c.boost) : 0;
    this.flame[i] += (want - this.flame[i]) * (1 - Math.exp(-(want > this.flame[i] ? 26 : 9) * dt)); this.burst[i] = Math.max(0, this.burst[i] - dt * 3.2);
    const fl = this.flame[i];
    if (fl > 0.03) {
      const n = r.exhaust.length, b = this.burst[i];
      for (let k = 0; k < n; k++) {
        const p = r.exhaust[k], s1 = Math.sin(this.t * 53 + k * 2.1 + i) * Math.sin(this.t * 31.7 + k), s2 = Math.sin(this.t * 89 + k * 1.3), fk = 0.82 + 0.14 * s1 + 0.07 * s2, len = (0.1 + 0.085 * fl + 0.1 * b) * fk * Math.min(1, fl * 1.7);
        // the slipstream drags the flame behind the car
        const dx = r.back.x * len + r.up.x * s2 * 0.006, dy = r.back.y * len + 0.006 * s1, dz = r.back.z * len + r.up.z * s2 * 0.006, h = fl * fk * (n > 1 ? 0.8 : 1);
        this.flames.put(0, p.x + r.back.x * 0.004, p.y, p.z + r.back.z * 0.004, 0.036 + 0.014 * fl + 0.016 * b, dx, dy, dz, i * 3.1 + k * 1.7, 3.4 * h, 3.4 * h, 3.4 * h);
        this.flames.put(1, p.x + r.back.x * 0.05, p.y + 0.015, p.z + r.back.z * 0.05, 0.15 + 0.08 * b, 0, 0, 0, 0, 0.62 * h, 0.25 * h, 0.07 * h);
      }
      const e = r.exhaust[0] ?? r.wheels[2], gy = race.heightAt(e.x + r.back.x * 0.1, e.z + r.back.z * 0.1), nh = clamp(1 - (c.y - gy) * 2, 0, 1);
      if (nh > 0) this.flames.put(2, c.x + r.back.x * 0.42, gy + 0.008, c.z + r.back.z * 0.42, 0.36 + 0.1 * b, 0, 0, 0, 0, 0.30 * fl * nh, 0.115 * fl * nh, 0.03 * fl * nh);
      acc[a + 2] += 24 * fl * lod * dt;
      while (acc[a + 2] >= 1 && n) { acc[a + 2]--; const p = r.exhaust[(rnd() * n) | 0], hot = 3 + rnd() * 5; this.one(p.x, p.y, p.z, c.vx * 0.55 + r.back.x * (0.8 + rnd() * 1.6) + srnd() * 0.35, 0.2 + rnd() * 1.1, c.vz * 0.55 + r.back.z * (0.8 + rnd() * 1.6) + srnd() * 0.35, 0.002 + rnd() * 0.0018, 0.12 + rnd() * 0.3, hot, hot * 0.52, hot * 0.16); }
    }
    // --- set down after a respawn; wake through the confetti
    if (this.prevResp[i] > 0 && c.respawn <= 0) this.ring(c, 0.16);
    this.prevResp[i] = c.respawn;
    if (this.scraps.n && down) this.scraps.wake(c.x, c.z, c.vx, c.vz, V, dt);
  }

  // ---------------------------------------------------------------- emitters

  private one(x: number, y: number, z: number, vx: number, vy: number, vz: number, w: number, life: number, r: number, g: number, b: number) { this.sparks.add(x, y, z, vx, vy, vz, w, life, r, g, b); }

  private spray(x: number, y: number, z: number, nx: number, nz: number, n: number, speed: number, level: number, vx: number, vz: number) {
    const L = LEVEL[level] ?? LEVEL[1];
    for (let i = 0; i < n; i++) {
      const a = rnd() * TAU, u = Math.sqrt(rnd()), s = speed * (0.35 + rnd() * 0.9), hot = 5 + rnd() * 8, d = level ? 0 : rnd() * 0.3;
      this.one(x, y, z, vx + (nx * 0.8 + Math.cos(a) * u * 0.8) * s, (0.2 + rnd() * 0.9) * s, vz + (nz * 0.8 + Math.sin(a) * u * 0.8) * s, 0.0022 + rnd() * 0.0032, 0.18 + rnd() * 0.5, L[0] * hot, (L[1] - d) * hot, Math.max(0.05, L[2] - d * 1.6) * hot);
    }
  }

  private ring(c: CarState, k: number) {
    const n = 9 + Math.round(13 * k), off = rnd() * TAU;
    for (let i = 0; i < n; i++) {
      const a = off + (i / n) * TAU + srnd() * 0.2, x = Math.cos(a), z = Math.sin(a), s = (0.7 + rnd() * 0.6) * (0.6 + 1.3 * k);
      this.dust.add(c.x + x * 0.15, c.y + 0.015, c.z + z * 0.17, x * s + c.vx * 0.3, 0.05 + rnd() * 0.16, z * s + c.vz * 0.3, 0.035, 0.12 + 0.16 * k + rnd() * 0.06, 0.13 + 0.22 * k, 0.5 + rnd() * 0.45, 0.8, 0.73, 0.63, c.y, 4.2);
    }
  }

  private flashAt(x: number, y: number, z: number, s: number) { const o = (this.flashI++ & 7) * 5, f = this.flash; f[o] = x; f[o + 1] = y; f[o + 2] = z; f[o + 3] = s; f[o + 4] = 0.09; }

  private paint(c: CarState) { if (c.carId === 'heirloom') _c.setRGB(0.42, 0.05, 0.03); else _c.set(c.color); }

  // ---------------------------------------------------------------- finish

  private popper(side: number, n: number, power: number) {
    const x = this.px + this.ptz * side * (this.half + 0.1), z = this.pz - this.ptx * side * (this.half + 0.1);
    for (let i = 0; i < n; i++) {
      const p = (0.45 + rnd() * 0.75) * power, a = -side * (0.5 + rnd() * 1.7), f = srnd() * 1.5 + 0.7;
      this.sheet(x + srnd() * 0.05, 0.12, z + srnd() * 0.05, (this.ptz * a + this.ptx * f) * p * 1.6, (4 + rnd() * 5.2) * p, (-this.ptx * a + this.ptz * f) * p * 1.6);
    }
  }
  private sheet(x: number, y: number, z: number, vx: number, vy: number, vz: number) {
    const c = PAPER[(rnd() * PAPER.length) | 0], w = 0.028 + rnd() * 0.022, v = 0.85 + rnd() * 0.25;
    this.scraps.add(Kind.Paper, x, y, z, vx, vy, vz, w, w * (1.1 + rnd() * 0.9), c.r * v, c.g * v, c.b * v, 1e9);
  }
  private celebrate(dt: number) {
    const t0 = this.partyT; this.partyT += dt; const at = (t: number) => t0 <= t && this.partyT > t;
    if (at(0)) { this.popper(1, 90, 1); this.popper(-1, 90, 1); }
    if (at(0.38)) { this.popper(1, 60, 1.15); this.popper(-1, 60, 0.85); }
    if (at(0.9)) { this.popper(-1, 50, 1.2); this.popper(1, 40, 0.95); }
    // late pieces drifting down from above the lamp
    if (this.partyT > 0.5 && this.partyT < 3.4) {
      this.lint += dt * 55;
      while (this.lint >= 1) { this.lint--; const l = srnd() * 1.6, f = srnd() * 2.6 + 1.2; this.sheet(this.px + this.ptz * l + this.ptx * f, 2.3 + rnd() * 0.5, this.pz - this.ptx * l + this.ptz * f, srnd() * 0.4, -0.3, srnd() * 0.4); }
    }
    if (this.partyT > 3.4) this.party = 0;
  }

  /** Lint and dust hanging in the air near the lens: at speed the exposure turns it into faint streaks at the edge of frame. */
  private streaks(c: CarState | undefined, dt: number) {
    if (!c || dt <= 0) return;
    const cv = this.cv, V = cv.length(), k = clamp((V - 4.2) / 3, 0, 1) * 0.5 + c.boost * 0.6 * clamp(V / 5, 0, 1);
    if (k < 0.03) return;
    this.acc[3] += k * 60 * dt; this.ambT -= dt;
    if (this.ambT <= 0) { this.ambT = 0.4; this.amb.copy(this.stage.ambientAt(c.x, c.z)); }
    const e = this.stage.camera.matrixWorld.elements, P = this.stage.camera.projectionMatrix.elements;
    while (this.acc[3] >= 1) {
      this.acc[3]--;
      const d = 1.1 + rnd() * 1.8, a = rnd() * TAU, q = 0.75 + rnd() * 0.5, x = (Math.cos(a) * q * d) / P[0], y = (Math.max(-0.5, Math.sin(a)) * q * d) / P[5];
      const wx = e[12] + e[0] * x + e[4] * y - e[8] * d, wy = e[13] + e[1] * x + e[5] * y - e[9] * d, wz = e[14] + e[2] * x + e[6] * y - e[10] * d;
      if (wy < 0.05) continue;
      const amb = this.amb, b = 0.5 + 0.5 * rnd();
      this.sparks.add(wx, wy, wz, 0, 0, 0, 0.0016 + rnd() * 0.0016, 0.16 + rnd() * 0.16, (0.05 + amb.r * 0.8) * b, (0.045 + amb.g * 0.8) * b, (0.04 + amb.b * 0.8) * b, 1);
    }
  }
}
