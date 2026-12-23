/** Everything a child would lay on the table to make a circuit: masking tape, marker ink, foil boost strips, ruler/book/board ramps. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Ramp, TrackDef } from '../types';
import { createPath } from '../sim/path';
import { patch } from './materials';

export function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
type P2 = [number, number];
const TAPE_W = 0.2, SKIRT = 0.05;

function canvas(w: number, h: number) { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!; g.lineCap = 'round'; g.lineJoin = 'round'; return { c, g }; }
function tex(c: HTMLCanvasElement, srgb = true, flip = false) { const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.flipY = flip; t.anisotropy = 8; return t; }
/** Marker stroke with hand wobble and pooled ends. */
function stroke(g: CanvasRenderingContext2D, pts: P2[], w: number, r: () => number, alpha = 0.92) {
  const p: P2[] = []; for (let i = 0; i < pts.length - 1; i++) { const n = Math.max(2, Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) / 14 | 0); for (let k = 0; k < n; k++) p.push([pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k / n + (r() - 0.5) * w * 0.16, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k / n + (r() - 0.5) * w * 0.16]); }
  p.push(pts[pts.length - 1]); g.strokeStyle = `rgba(255,255,255,${alpha})`;
  for (let i = 0; i < p.length - 1; i++) { g.lineWidth = w * (0.88 + r() * 0.2); g.beginPath(); g.moveTo(...p[i]); g.lineTo(...p[i + 1]); g.stroke(); }
}
/** Ink atlas: 16 rows x 128px, one row = one tape width. White = ink. */
function inkAtlas() {
  const { c, g } = canvas(2048, 2048), r = rng(77); g.fillStyle = '#000'; g.fillRect(0, 0, 2048, 2048);
  const row = (i: number, f: (y: number) => void) => { g.save(); g.beginPath(); g.rect(0, i * 128 + 2, 2048, 124); g.clip(); f(i * 128 + 64); g.restore(); };
  row(1, (y) => { for (let x = 60; x < 960; x += 170) stroke(g, [[x, y + r() * 10], [x + 95, y + r() * 10 - 5]], 15, r); });
  const arrow = (x: number, y: number, s: number) => { stroke(g, [[x, y], [x + s, y - 2]], 13, r); stroke(g, [[x + s - 36, y - 32], [x + s + 4, y - 1], [x + s - 38, y + 30]], 13, r); };
  row(2, (y) => { arrow(70, y, 200); arrow(370, y + 3, 190); arrow(660, y - 2, 210); });
  row(3, (y) => { for (let k = 0; k < 5; k++) { const x = 80 + k * 150; stroke(g, [[x, y - 34], [x + 50, y], [x, y + 34]], 14, r); } });
  row(4, (y) => { const p: P2[] = []; for (let k = 0; k < 16; k++) p.push([60 + k * 54, y + (k % 2 ? 28 : -28)]); stroke(g, p, 11, r); });
  row(5, (y) => { for (let k = 0; k < 4; k++) { const cx = 120 + k * 210, p: P2[] = []; for (let j = 0; j <= 5; j++) { const a = -Math.PI / 2 + j * 4 * Math.PI / 5; p.push([cx + Math.cos(a) * 44, y + 4 + Math.sin(a) * 44]); } stroke(g, p, 8, r); } });
  row(6, (y) => { for (let k = 0; k < 9; k++) { const x = 70 + k * 34 + (k > 4 ? 40 : 0); if (k % 5 === 4) stroke(g, [[x - 150, y + 26], [x - 6, y - 26]], 9, r); else stroke(g, [[x, y - 34], [x + 4, y + 32]], 9, r); } });
  row(7, (y) => { for (let x = 50; x < 960; x += 58) stroke(g, [[x, y + 40], [x + 34, y - 40]], 10, r); });
  for (let k = 0; k < 3; k++) row(8 + k, (y) => { for (let i = 0; i < 16; i++) if ((i + k) % 2 === 0) { // scribbled chequers
    const x = i * 128; g.fillStyle = 'rgba(255,255,255,.72)'; g.beginPath(); g.moveTo(x + 4 + r() * 8, y - 60); g.lineTo(x + 124 - r() * 7, y - 61); g.lineTo(x + 122 - r() * 6, y + 60); g.lineTo(x + 5 + r() * 7, y + 61); g.fill();
    for (let j = 0; j < 13; j++) stroke(g, [[x + 8 + j * 9, y - 56 + r() * 8], [x + 10 + j * 9 + r() * 5, y + 56 - r() * 8]], 9, r, 0.5); } });
  return tex(c, false);
}

interface Piece { pts: P2[]; w: number; ink: number; inkOff: number; layer: number; seed: number }
/** Ribbon strips with a transparent skirt (drawn contact shadow); all pieces merge into one draw call. */
function ribbons(pieces: Piece[]): THREE.BufferGeometry {
  const pos: number[] = [], a: number[] = [], b: number[] = [], idx: number[] = [];
  for (const pc of pieces) {
    const cum = [0]; for (let i = 1; i < pc.pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pc.pts[i][0] - pc.pts[i - 1][0], pc.pts[i][1] - pc.pts[i - 1][1]));
    const L = cum[cum.length - 1], N = Math.max(3, Math.ceil(L / 0.09)), hw = pc.w / 2 + SKIRT, base = pos.length / 3; let k = 0;
    for (let i = 0; i <= N; i++) {
      const u = -SKIRT + (L + 2 * SKIRT) * i / N, uc = Math.min(Math.max(u, 0), L); while (k < pc.pts.length - 2 && cum[k + 1] < uc) k++;
      const A = pc.pts[k], B = pc.pts[k + 1], sl = cum[k + 1] - cum[k] || 1, t = (uc - cum[k]) / sl, tx = (B[0] - A[0]) / sl, tz = (B[1] - A[1]) / sl, ex = u - uc;
      const x = A[0] + (B[0] - A[0]) * t + tx * ex, z = A[1] + (B[1] - A[1]) * t + tz * ex;
      for (let j = 0; j < 2; j++) { const v = (j * 2 - 1) * hw; pos.push(x + tz * v, 0.0035 + pc.layer * 0.0022, z - tx * v); a.push(u, v, pc.seed, L); b.push(tx, tz, pc.ink, pc.inkOff); }
      if (i) { const o = base + i * 2; idx.push(o - 2, o, o - 1, o - 1, o, o + 1); }
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aT', new THREE.Float32BufferAttribute(a, 4)); g.setAttribute('aI', new THREE.Float32BufferAttribute(b, 4));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(idx); g.computeBoundingSphere(); return g;
}

const RIBBON_V = 'attribute vec4 aT, aI; varying vec4 vT, vI;';
const TAPE_F = /* glsl */`
varying vec4 vT, vI; uniform sampler2D uInk; uniform float uHW;
float tCrepe(vec2 q, float s){ float w = sN(vec2(q.x*46. + sN(q*vec2(9., 14.) + s)*2.6, q.y*11. + s)); float f = sN(vec2(q.x*150., q.y*36.) + s*3.); float wr = smoothstep(.62, .9, sN(vec2(q.x*2.1 + q.y*3. + s*5., s*7.))); return w*.6 + f*.25 + wr*1.6*sN(q*vec2(30., 8.) + s); }
float tTear(float v, float s){ return (sN(vec2(v*17., s*31.)) - .5)*.05 + (sN(vec2(v*70., s*13.)) - .5)*.018 + (sH(vec2(s, 4.)) - .5)*v*.35; }`;
const TAPE_MAP = /* glsl */`
vec2 q = vT.xy; float seed = vT.z; float dE = min(q.x - tTear(q.y, seed), vT.w - tTear(q.y, seed + 9.) - q.x); float dS = uHW - abs(q.y) + (sN(vec2(q.x*13., seed)) - .5)*.004; float dT = min(dE, dS);
float body = smoothstep(-.0025, .0025, dT); float skirt = .42*exp(-max(-dT, 0.)*58.)*smoothstep(.05, .035, -dT);
float cr = tCrepe(q, seed); float fib = sN(vec2(q.x*24., q.y*230.) + seed) * .5 + sN(vec2(q.x*8., q.y*90.))*.5;
vec3 tp = diffuse*(.80 + .16*fib + .10*cr)*(.9 + .2*sH(vec2(seed, 1.))); tp *= mix(vec3(1.), vec3(.80, .72, .60), smoothstep(.45, .85, sFbm(q*2.3 + seed*9.))*.4 + .35*smoothstep(.012, .0, dT));
tp = mix(tp, tp*vec3(1.12, 1.1, 1.04), smoothstep(.03, .0, dE)*.8);
float ink = 0.; if (vI.z > .5) { vec2 iu = vec2((q.x - vI.w)/(16.*2.*uHW), 0.); if (iu.x > 0. && iu.x < 1.) { iu.y = (vI.z + .5 + clamp(q.y/(2.*uHW), -.49, .49))/16.; ink = texture2D(uInk, iu).r*(.82 + .18*sN(q*vec2(90., 60.))); } }
tp = mix(tp, vec3(.018, .017, .022), ink*.93);
diffuseColor = vec4(mix(vec3(.006), tp, body), max(body*.965, skirt)); if (diffuseColor.a < .01) discard;`;
const TAPE_N = /* glsl */`
{ float e = .0035; float hx = tCrepe(q + vec2(e, 0.), seed), hy = tCrepe(q + vec2(0., e), seed); float bev = smoothstep(.007, .0, dS)*sign(q.y)*.55;
 float gx = (hx - cr)/e*.0034, gy = (hy - cr)/e*.0034; vec2 T = normalize(vI.xy); vec3 wn = vec3(-gx*T.x, 1., -gx*T.y) + (bev - gy)*vec3(T.y, 0., -T.x);
 normal = normalize((viewMatrix*vec4(normalize(wn), 0.)).xyz); }`;

export interface RoadBuild { group: THREE.Group; mask: THREE.Texture; dispose(): void }

export function buildRoad(def: TrackDef, wood: { diff: THREE.Texture; nor: THREE.Texture; rough: THREE.Texture } | null): RoadBuild {
  const group = new THREE.Group(); group.name = 'road'; const junk: { dispose(): void }[] = [];
  const path = createPath(def), r = rng(def.id.length * 977 + 5), half = def.road.width / 2;
  const pieces: Piece[] = [];
  for (const side of [-1, 1]) {
    const e: P2[] = [], n = Math.ceil(path.length / 0.05); for (let i = 0; i < n; i++) { const p = path.at(i / n * path.length); e.push([p.x + p.tz * half * side, p.z - p.tx * half * side]); }
    const at = (i: number) => e[((i % n) + n) % n]; let i = side > 0 ? 0 : 9, k = 0; const end = i + n;
    while (i < end) {
      const c = Math.abs(path.at(i / n * path.length).curvature), R = 1 / Math.max(c, 0.02); let len = Math.min(3.8, Math.max(0.55, Math.sqrt(8 * R * 0.045))) * (0.75 + r() * 0.5); let cnt = Math.max(6, Math.round(len / 0.05)); if (i + cnt > end - 8) cnt = end - i + 3;
      const j0 = i - 2, j1 = i + cnt, A = at(j0), B = at(j1), o0 = (r() - 0.5) * 0.03, o1 = (r() - 0.5) * 0.03, pts: P2[] = []; const nx = B[1] - A[1], nz = -(B[0] - A[0]), nl = Math.hypot(nx, nz) || 1;
      for (let j = j0; j <= j1; j++) { const t = (j - j0) / (j1 - j0), Q = at(j), o = o0 + (o1 - o0) * t; pts.push([THREE.MathUtils.lerp(A[0] + (B[0] - A[0]) * t, Q[0], 0.8) + nx / nl * o, THREE.MathUtils.lerp(A[1] + (B[1] - A[1]) * t, Q[1], 0.8) + nz / nl * o]); }
      const real = cnt * 0.05, ink = real > 1.2 && r() < 0.42 ? [1, 2, 2, 3, 3, 4, 5, 6, 7][Math.floor(r() * 9)] : 0;
      pieces.push({ pts, w: TAPE_W, ink, inkOff: 0.15 + r() * Math.max(0, real - 1.6), layer: k++ % 2, seed: r() * 40 + 1 }); i += cnt - Math.round(r() * 2);
    }
  }
  // start / finish: three strips across the lane, chequers scribbled in marker
  const s0 = path.at(0), across: P2 = [s0.tz, -s0.tx];
  for (let k = 0; k < 3; k++) { const o = (k - 1) * (TAPE_W - 0.004), ext = half + 0.13 + r() * 0.08, sk = (r() - 0.5) * 0.02; const P = (t: number): P2 => [s0.x + s0.tx * (o + sk * t) + across[0] * t * ext, s0.z + s0.tz * (o + sk * t) + across[1] * t * ext]; pieces.push({ pts: [P(-1), P(0), P(1)], w: TAPE_W, ink: 8 + k, inkOff: 0.03, layer: 2.2 + k * 0.4, seed: r() * 40 + 1 }); }
  const ink = inkAtlas(); junk.push(ink);
  const tapeM = patch(new THREE.MeshStandardMaterial({ color: def.road.tape, roughness: 0.66, metalness: 0, transparent: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), 'surface', {
    key: 'tape', uniforms: { uInk: { value: ink }, uHW: { value: TAPE_W / 2 } }, vertexPars: RIBBON_V, vertexMain: 'vT = aT; vI = aI;', fragPars: TAPE_F, map: TAPE_MAP, normal: TAPE_N, rough: 'roughnessFactor = mix(roughnessFactor + .1*fib, .38, ink*.7);' });
  const tape = new THREE.Mesh(ribbons(pieces), tapeM); tape.layers.set(1); tape.renderOrder = 2; group.add(tape); junk.push(tape.geometry, tapeM);

  // boost pads: three strips of coloured foil tape
  if (def.boosts.length) {
    const fp: Piece[] = []; const FW = 0.94;
    for (const bp of def.boosts) { const y = THREE.MathUtils.degToRad(bp.rotY), f: P2 = [Math.sin(y), Math.cos(y)], L = 1.25; fp.push({ pts: [[bp.pos[0] - f[0] * L / 2, bp.pos[1] - f[1] * L / 2], [bp.pos[0], bp.pos[1]], [bp.pos[0] + f[0] * L / 2, bp.pos[1] + f[1] * L / 2]], w: FW, ink: 1, inkOff: 0, layer: 3, seed: r() * 40 + 1 }); }
    const foilM = patch(new THREE.MeshStandardMaterial({ color: '#ff5a1f', roughness: 0.24, metalness: 0.88, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), 'surface', {
      key: 'foil', uniforms: { uInk: { value: ink }, uHW: { value: FW / 2 } }, vertexPars: RIBBON_V, vertexMain: 'vT = aT; vI = aI;', fragPars: TAPE_F + /* glsl */`
float fH(vec2 q, float s){ vec2 w = q + .06*vec2(sN(q*7. + s), sN(q*7. + s + 5.)); float a = abs(sN(w*vec2(9., 13.) + s) - .5), b = abs(sN(w*vec2(24., 19.) + s*2.) - .5); return a*1.3 + b*.6 + sN(q*2.4 + s)*1.2; }
float fSeg(vec2 p, vec2 a, vec2 b){ vec2 d = b - a; return length(p - a - d*clamp(dot(p - a, d)/dot(d, d), 0., 1.)); }`,
      map: /* glsl */`
vec2 q = vT.xy; float seed = vT.z; float sv = mod(q.y + uHW, uHW*2./3.) - uHW/3.; float lane = floor((q.y + uHW)/(uHW*2./3.));
float dE = min(q.x - tTear(q.y*1.7, seed + lane)*.7 - lane*.012, vT.w - tTear(q.y*1.7, seed + 9. + lane)*.7 - q.x); float dS = uHW - abs(q.y); float dT = min(dE, dS);
float body = smoothstep(-.003, .003, dT), skirt = .45*exp(-max(-dT, 0.)*55.)*smoothstep(.05, .035, -dT); float seam = smoothstep(.006, .001, uHW/3. - abs(sv));
float cr = fH(q, seed); float ink = 0.; for (int i = 0; i < 3; i++){ float cx = vT.w*.5 + (float(i) - 1.)*.33; float wob = (sN(q*18. + seed) - .5)*.02; float d = min(fSeg(q, vec2(cx - .13, -.27), vec2(cx + .11, 0.)), fSeg(q, vec2(cx + .11, 0.), vec2(cx - .13, .27))) + wob; ink = max(ink, smoothstep(.052, .044, d)); }
vec3 tp = mix(diffuse, diffuse*vec3(1.15, 1.7, 1.6), smoothstep(.3, 1.6, cr)*.5); tp *= 1. - .55*seam; tp = mix(tp, vec3(.012), ink*.95);
diffuseColor = vec4(mix(vec3(.006), tp, body), max(body, skirt)); if (diffuseColor.a < .01) discard;`,
      normal: /* glsl */`
{ float e = .006; float gx = (fH(q + vec2(e, 0.), seed) - cr)/e*.030, gy = (fH(q + vec2(0., e), seed) - cr)/e*.030; vec2 T = normalize(vI.xy); vec3 wn = vec3(-gx*T.x, 1., -gx*T.y) - gy*vec3(T.y, 0., -T.x); normal = normalize((viewMatrix*vec4(normalize(wn), 0.)).xyz); }
totalEmissiveRadiance += diffuse*body*(1. - ink)*(.05 + .05*smoothstep(.75, 1., sin(q.x*2.4 - sTime*3.2)));`,
      rough: 'roughnessFactor = mix(roughnessFactor + .12*sN(q*40.), .5, ink); ' });
    foilM.onBeforeCompile = ((f) => (s, rd) => { f(s, rd); s.fragmentShader = s.fragmentShader.replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= body*(1. - ink);'); })(foilM.onBeforeCompile);
    const foil = new THREE.Mesh(ribbons(fp), foilM); foil.layers.set(1); foil.renderOrder = 3; group.add(foil); junk.push(foil.geometry, foilM);
  }
  for (const rp of def.ramps) group.add(buildRamp(rp, wood, junk));

  // toy-tyre scuffs + wear mask, table UV space (r = scuff, g = polished lane)
  const mw = 2048, mh = Math.round(2048 * def.table.d / def.table.w), { c, g } = canvas(mw, mh), k = mw / def.table.w; g.fillStyle = '#000'; g.fillRect(0, 0, mw, mh); g.globalCompositeOperation = 'lighter';
  const X = (x: number) => (x + def.table.w / 2) * k, Z = (z: number) => (z + def.table.d / 2) * k;
  g.filter = 'blur(14px)'; g.strokeStyle = 'rgb(0,120,0)'; g.lineWidth = def.road.width * k * 0.7; g.beginPath(); for (let i = 0; i <= 400; i++) { const p = path.at(i / 400 * path.length); g[i ? 'lineTo' : 'moveTo'](X(p.x), Z(p.z)); } g.stroke(); g.filter = 'none'; g.lineCap = 'butt';
  for (let n = 0; n < 150; n++) {
    let s = r() * path.length; const p0 = path.at(s), curv = p0.curvature; if (Math.abs(curv) < 0.12 && r() < 0.6) continue;
    const L = 0.6 + r() * 2.6, o0 = (r() - 0.5) * def.road.width * 0.7, dr = -Math.sign(curv || 1) * (0.1 + r() * 0.3), a = 0.10 + r() * 0.28;
    for (const tw of [-0.12, 0.12]) { const N = 24; for (let i = 0; i < N; i++) { const t = i / N, q0 = path.at(s + L * t), q1 = path.at(s + L * (t + 1.05 / N)), o = o0 + dr * t * t + tw, v = Math.round(255 * a * Math.sin(Math.PI * Math.min(1, t * 1.15)) * (0.75 + r() * 0.25)); if (v < 1) continue; g.strokeStyle = `rgb(${v},0,0)`; g.lineWidth = k * 0.055; g.beginPath(); g.moveTo(X(q0.x + q0.tz * o), Z(q0.z - q0.tx * o)); g.lineTo(X(q1.x + q1.tz * o), Z(q1.z - q1.tx * o)); g.stroke(); } }
  }
  const mask = tex(c, false); junk.push(mask);
  return { group, mask, dispose() { junk.forEach((j) => j.dispose()); } };
}

function buildRamp(rp: Ramp, wood: { diff: THREE.Texture; nor: THREE.Texture; rough: THREE.Texture } | null, junk: { dispose(): void }[]): THREE.Group {
  const g = new THREE.Group(); g.position.set(rp.pos[0], 0, rp.pos[1]); g.rotation.y = THREE.MathUtils.degToRad(rp.rotY);
  const slope = Math.atan2(rp.height, rp.length), sl = Math.hypot(rp.height, rp.length), r = rng(31);
  const mat = (p: THREE.MeshStandardMaterialParameters, key = 'ramp') => { const m = patch(new THREE.MeshStandardMaterial(p), 'ramp', { key }); junk.push(m); return m; };
  const tilt = new THREE.Group(); tilt.rotation.x = -slope; tilt.position.y = rp.height / 2; g.add(tilt); // local y=0 is the drivable plane
  const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], x: number, y: number, z: number) => { junk.push(geo); const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };
  const box = (w: number, h: number, d: number, rad = 0.012) => { const b = new RoundedBoxGeometry(w, h, d, 3, Math.min(rad, h * 0.45)); const p = b.attributes.position, n = b.attributes.normal, uv = b.attributes.uv; for (let i = 0; i < p.count; i++) { const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i)); if (ay > ax && ay > az) uv.setXY(i, p.getX(i) / w + 0.5, p.getZ(i) / d + 0.5); else if (ax > az) uv.setXY(i, p.getY(i) / w + 0.02, p.getZ(i) / d + 0.5); else uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / d + 0.02); } return b; };
  const own = (t: THREE.Texture, rx: number, ry: number, rot = 0) => { const c = t.clone(); c.wrapS = c.wrapT = THREE.RepeatWrapping; c.repeat.set(rx, ry); c.rotation = rot; c.needsUpdate = true; junk.push(c); return c; };
  const woodM = (tint: string, rx = 0.3, ry = 0.5, rot = 0) => mat({ color: tint, roughness: wood ? 1 : 0.6, map: wood && own(wood.diff, rx, ry, rot), normalMap: wood && own(wood.nor, rx, ry, rot), roughnessMap: wood && own(wood.rough, rx, ry, rot) });
  if (rp.look === 'ruler') {
    const T = 0.05, { c, g: x } = canvas(1024, 2048), W = 1024, H = 2048;
    x.fillStyle = '#d9b06c'; x.fillRect(0, 0, W, H); for (let i = 0; i < 900; i++) { const px = r() * W; x.strokeStyle = `rgba(${r() < 0.5 ? '120,74,28' : '255,226,170'},${0.03 + r() * 0.09})`; x.lineWidth = 0.6 + r() * 3; x.beginPath(); x.moveTo(px, 0); x.bezierCurveTo(px + (r() - 0.5) * 26, H * 0.3, px + (r() - 0.5) * 26, H * 0.7, px + (r() - 0.5) * 14, H); x.stroke(); }
    const rulers = Math.max(1, Math.round(rp.width / 0.42)), rw = W / rulers; x.fillStyle = '#2a1a0c'; x.strokeStyle = '#2a1a0c'; x.textAlign = 'center'; x.textBaseline = 'middle'; const mm = H / (rp.length * 100);
    for (let q = 0; q < rulers; q++) { const ox = q * rw; for (let i = 6; i < rp.length * 100 - 4; i++) { const len = i % 10 === 0 ? 0.24 : i % 5 === 0 ? 0.17 : 0.1; x.lineWidth = i % 10 ? 2 : 3; x.globalAlpha = 0.72 + r() * 0.25; const yy = H - i * mm; x.beginPath(); x.moveTo(ox + 5, yy); x.lineTo(ox + rw * len, yy); x.stroke(); if (i % 10 === 0) { x.save(); x.translate(ox + rw * 0.4, yy); x.rotate(-Math.PI / 2); x.font = '600 46px Georgia, "Times New Roman", serif'; x.fillText(String(i / 10 + q * 3), 0, 0); x.restore(); } } }
    x.globalAlpha = 1; for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(50,28,10,${r() * 0.12})`; x.beginPath(); x.ellipse(r() * W, r() * H, 1 + r() * 7, 1 + r() * 24, r(), 0, 7); x.fill(); }
    const map = tex(c, true, false); junk.push(map); const m = mat({ map, roughness: 0.42, bumpMap: map, bumpScale: 0.6 }), brass = mat({ color: '#b98a3c', metalness: 1, roughness: 0.28 });
    const w = rp.width / rulers; for (let q = 0; q < rulers; q++) { const geo = box(w - 0.012, T, sl, 0.014), uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, (q + uv.getX(i)) / rulers); add(tilt, geo, m, -rp.width / 2 + w * (q + 0.5), -T / 2, 0); add(tilt, box(w - 0.008, T * 1.04, 0.03, 0.008), brass, -rp.width / 2 + w * (q + 0.5), -T / 2 + 0.0008, sl / 2 - 0.014); }
    const bh = rp.height - T - 0.02, blk = woodM('#c9a06a', 0.12, 0.12); add(g, box(rp.width * 0.86, bh, 0.34, 0.03), blk, 0.02, bh / 2, rp.length / 2 - 0.26);
  } else if (rp.look === 'book') {
    const T = Math.min(0.26, rp.height * 0.62), cv = 0.03, { c, g: x } = canvas(1024, 1024); x.fillStyle = '#5c1c1e'; x.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 1024; i += 3) { x.fillStyle = `rgba(0,0,0,${0.05 + r() * 0.08})`; x.fillRect(i, 0, 1, 1024); x.fillStyle = `rgba(255,190,170,${0.02 + r() * 0.05})`; x.fillRect(0, i, 1024, 1); }
    x.strokeStyle = '#c39a4e'; x.globalAlpha = 0.85; x.lineWidth = 7; x.strokeRect(62, 62, 900, 900); x.lineWidth = 2.5; x.strokeRect(84, 84, 856, 856); x.save(); x.translate(512, 512); for (let i = 0; i < 24; i++) { x.rotate(Math.PI / 12); x.beginPath(); x.ellipse(0, 105, 18, 74, 0, 0, 7); x.stroke(); } x.restore();
    for (const [a, b] of [[122, 122], [902, 122], [122, 902], [902, 902]]) { x.beginPath(); x.arc(a, b, 24, 0, 7); x.stroke(); x.beginPath(); x.arc(a, b, 11, 0, 7); x.stroke(); }
    x.globalAlpha = 1; for (let i = 0; i < 500; i++) { x.fillStyle = `rgba(214,170,140,${r() * 0.09})`; const e = r() < 0.6 ? (r() < 0.5 ? r() * 40 : 1024 - r() * 40) : r() * 1024; x.fillRect(e, r() * 1024, 1 + r() * 9, 1 + r() * 9); }
    const pg = canvas(256, 256); pg.g.fillStyle = '#e0d2b0'; pg.g.fillRect(0, 0, 256, 256); for (let i = 0; i < 256; i += 2) { pg.g.fillStyle = `rgba(90,62,30,${r() * 0.38})`; pg.g.fillRect(0, i, 256, 1); pg.g.fillRect(i, 0, 0, 256); }
    const map = tex(c), pt = tex(pg.c); pt.wrapS = pt.wrapT = THREE.RepeatWrapping; junk.push(map, pt); const cover = mat({ map, roughness: 0.62, bumpMap: map, bumpScale: 0.8 }), pages = mat({ map: pt, roughness: 0.85 }), plain = mat({ color: '#4d1719', roughness: 0.62 });
    const book = (p: THREE.Object3D, w: number, d: number, t: number, y: number, z: number, m1: THREE.Material, m2: THREE.Material) => { add(p, box(w, cv, d, 0.012), m1, 0, y - cv / 2, z); add(p, box(w - 0.07, t - 2 * cv, d - 0.09, 0.006), pages, 0.02, y - t / 2, z); add(p, box(w, cv, d, 0.012), m2, 0, y - t + cv / 2, z); add(p, box(cv, t, d, 0.013), m2, -w / 2 + cv / 2, y - t / 2, z); };
    book(tilt, rp.width, sl, T, 0, 0, cover, plain); const bh = Math.max(0.1, rp.height - T - 0.02), blue = mat({ color: '#20394a', roughness: 0.6 }); book(g, rp.width * 0.8, 0.62, bh, bh, rp.length / 2 - 0.42, blue, blue);
  } else {
    const T = 0.09, top = woodM('#e2bd8b', 0.35, 0.6), end = woodM('#a97a4a', 0.2, 0.2); add(tilt, box(rp.width, T, sl, 0.016), top, 0, -T / 2, 0);
    const screw = new THREE.CylinderGeometry(0.035, 0.035, 0.008, 20), sm = mat({ color: '#9a9a98', metalness: 1, roughness: 0.32 }); for (const a of [-1, 1]) for (const b of [-0.12, 0.38]) add(tilt, screw, sm, a * rp.width * 0.41, 0.0005, b * sl + sl * 0.06);
    const bh = rp.height - T - 0.015; add(g, box(rp.width * 0.9, bh, 0.24, 0.02), end, 0, bh / 2, rp.length / 2 - 0.16); add(g, box(rp.width * 0.9, bh * 0.45, 0.2, 0.02), end, 0, bh * 0.225, rp.length * 0.06);
  }
  return g;
}
export { mergeGeometries };
