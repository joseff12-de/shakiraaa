/** What exists beyond the table edge: blurred room, floor far below, legs, the window frame that cuts the key light, dust in the beam. */
import * as THREE from 'three';
import type { TrackDef } from '../types';
import { NOISE, SHADOW, U } from './materials';

export const FLOOR_Y = -7.4;
/** Same numbers as GOBO in tools/bake.py: opening on the target plane. */
const GOBO = { window: { w: 15, h: 20, bar: 0.7, cols: 2, rows: 3 }, blinds: { w: 17, h: 20, bar: 0.55, cols: 1, rows: 16 } };

export interface Room { group: THREE.Group; gobo: THREE.Group | null; dust: THREE.Points; update(cam: THREE.PerspectiveCamera, dt: number, px: number): void; dispose(): void }

export function buildRoom(def: TrackDef, env: THREE.Texture, dustCount: number): Room {
  const group = new THREE.Group(); group.name = 'room'; const junk: { dispose(): void }[] = []; const add = (g: THREE.BufferGeometry, m: THREE.Material) => { junk.push(g, m); const o = new THREE.Mesh(g, m); o.layers.set(1); group.add(o); return o; };
  const bg = def.lights.env.background / Math.max(def.lights.env.intensity, 1e-3);
  const sky = add(new THREE.SphereGeometry(120, 32, 20), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, toneMapped: false, uniforms: { t: { value: env }, k: { value: bg } },
    vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix*modelViewMatrix*vec4(position, 1.); gl_Position = p.xyww; gl_Position.z = p.w*.99999; }',
    fragmentShader: 'varying vec3 d; uniform samplerCube t; uniform float k; void main(){ vec3 n = normalize(d); vec3 c = vec3(0); for (int i = 0; i < 6; i++) { float a = float(i)*1.0472; vec3 o = vec3(cos(a), sin(a*1.7)*.6, sin(a))*.035; c += min(textureLod(t, normalize(n + o), 1.6).rgb, vec3(9.)); } c /= 6.; gl_FragColor = vec4(c*k*mix(.25, 1., smoothstep(-.55, .12, n.y)), 1.); }' }));
  sky.frustumCulled = false; sky.renderOrder = -10; sky.name = 'sky';
  const warm = new THREE.Color(def.lights.key.color);
  const floor = add(new THREE.PlaneGeometry(150, 150), new THREE.ShaderMaterial({ uniforms: { k: { value: def.lights.env.background }, w: { value: warm }, sz: { value: new THREE.Vector2(def.table.w, def.table.d) } },
    vertexShader: 'varying vec3 p; void main(){ p = (modelMatrix*vec4(position, 1.)).xyz; gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.); }',
    fragmentShader: `${NOISE} varying vec3 p; uniform float k; uniform vec3 w; uniform vec2 sz; void main(){ float pl = floor(p.x/1.6); vec2 q = vec2(p.x*2.2, p.z*.28 + pl*3.7); float g = sFbm(q*3.)*.7 + sH(vec2(pl, floor(p.z/14. + pl*.37)))*.5; float gap = smoothstep(.0, .06, abs(fract(p.x/1.6) - .5)*-1. + .5);
      vec3 c = mix(vec3(.055, .032, .018), vec3(.13, .078, .044), g)*mix(.35, 1., gap); float r = length(p.xz)/46.; vec2 b = abs(p.xz) - sz*.5; float under = smoothstep(-2., 9., max(b.x, b.y)); gl_FragColor = vec4(c*(vec3(.7, .8, 1.)*k*.5 + w*.10*exp(-r*r*3.))*mix(.18, 1., under)*exp(-r*1.1), 1.); }` }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = FLOOR_Y; floor.name = 'floor';
  const legM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.012, 0.008, 0.005) }), legG = new THREE.BoxGeometry(0.9, -FLOOR_Y, 0.9);
  for (const x of [-1, 1]) for (const z of [-1, 1]) add(legG, legM).position.set(x * (def.table.w / 2 - 1.2), FLOOR_Y / 2 - def.table.thick / 2, z * (def.table.d / 2 - 1.2));

  let gobo: THREE.Group | null = null; const key = def.lights.key;
  if (key.gobo) {
    const g = GOBO[key.gobo], p = new THREE.Vector3(...key.pos), t = new THREE.Vector3(...(key.target ?? [0, 0, 0])), D = p.distanceTo(t), dir = p.clone().sub(t).normalize();
    const back = key.type === 'sun' ? 16 : D * 0.5, s = key.type === 'sun' ? 1 : (D - back) / D; gobo = new THREE.Group(); gobo.position.copy(t).addScaledVector(dir, back); gobo.lookAt(p.clone().add(dir)); gobo.scale.setScalar(s);
    const m = new THREE.MeshBasicMaterial({ color: 0 }); junk.push(m); const box = (w: number, h: number, x: number, y: number) => { const b = new THREE.BoxGeometry(w, h, 0.25); junk.push(b); const o = new THREE.Mesh(b, m); o.position.set(x, y, 0); gobo!.add(o); };
    const big = 60; for (const q of [-1, 1]) { box(big, big, q * (g.w / 2 + big / 2 - g.bar / 2), 0); box(g.w + 2, big, 0, q * (g.h / 2 + big / 2 - g.bar / 2)); }
    for (let i = 1; i < g.cols; i++) box(g.bar, g.h, -g.w / 2 + g.w * i / g.cols, 0); for (let i = 1; i < g.rows; i++) box(g.w, g.bar, 0, -g.h / 2 + g.h * i / g.rows);
  }

  // dust: wraps around the camera, only visible where the key light actually gets through
  const n = Math.max(1, dustCount), pos = new Float32Array(n * 3), sd = new Float32Array(n); for (let i = 0; i < n; i++) { pos[i * 3] = Math.random(); pos[i * 3 + 1] = Math.random(); pos[i * 3 + 2] = Math.random(); sd[i] = Math.random(); }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); dg.setAttribute('s', new THREE.BufferAttribute(sd, 1));
  const u = { uC: { value: new THREE.Vector3() }, uT: { value: 0 }, uP: { value: 500 }, uE: { value: new THREE.Color(def.lights.env.background * 0.2, def.lights.env.background * 0.2, def.lights.env.background * 0.22) } };
  const dm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...U, ...u },
    vertexShader: `${SHADOW} attribute float s; uniform vec3 uC, uE; uniform float uT, uP; varying vec3 vC; const vec3 B = vec3(11., 5., 11.);
      void main(){ vec3 d = vec3(sin(uT*.13 + s*40.)*.35 + uT*.03, sin(uT*.17 + s*70.)*.3 - uT*.012, cos(uT*.11 + s*90.)*.35); vec3 p = mod(position*B + d - uC + B*.5, B) - B*.5 + uC; p.y = mod(position.y*B.y + d.y, B.y) + .04;
        vec4 mv = viewMatrix*vec4(p, 1.); gl_Position = projectionMatrix*mv; float z = max(-mv.z, .05); vec3 L = sNF.z > .5 ? sKeyAxis : normalize(sKeyPos - p); vec3 V = normalize(cameraPosition - p); float ph = .35 + 2.4*pow(max(dot(-V, L), 0.), 5.);
        float size = (.004 + .007*fract(s*17.3))*uP/z; float cl = min(size, 14.); vec3 e = sNF.z > .5 ? sKeyCol*.32 : sKeyCol*smoothstep(sKeyCone.x, sKeyCone.y, dot(L, sKeyAxis))/max(dot(sKeyPos - p, sKeyPos - p), 1.)*.32;
        vC = (e*sOne(p)*ph + uE)*.55*smoothstep(.25, .8, z)*smoothstep(8., 4., z)*min(1., size*size)*(.5 + .5*sin(uT*(.6 + s) + s*50.)); gl_PointSize = max(cl, 1.); }`,
    fragmentShader: 'varying vec3 vC; void main(){ float r = length(gl_PointCoord - .5)*2.; gl_FragColor = vec4(vC*smoothstep(1., .35, r), 1.); }' });
  junk.push(dg, dm); const dust = new THREE.Points(dg, dm); dust.layers.set(1); dust.frustumCulled = false; dust.renderOrder = 20; dust.visible = dustCount > 0; group.add(dust);
  return { group, gobo, dust, update(cam, dt, px) { u.uT.value += dt; u.uC.value.copy(cam.position); u.uP.value = px * cam.projectionMatrix.elements[5] * 0.5; sky.position.copy(cam.position); }, dispose() { junk.forEach((j) => j.dispose()); } };
}
