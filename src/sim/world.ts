/** Static collision world (2D convex hulls with a height range), ramps and rapier-driven debris. */
import RAPIER from '@dimforge/rapier3d-compat';
import type { DebrisState, PropManifest, TrackDef, V2, V3 } from '../types.ts';
import { T } from './tuning.ts';

export interface Hull { pts: V2[]; nx: number[]; nz: number[]; x: number; z: number; r: number; y0: number; y1: number; asset: string; index: number }
export interface Slab { x: number; z: number; sin: number; cos: number; hl: number; hw: number; h: number }

const RAD = Math.PI / 180;

export function convexHull(p: V2[]): V2[] {
  const a = p.map((q) => [q[0], q[1]] as V2).sort((u, v) => u[0] - v[0] || u[1] - v[1]);
  if (a.length < 3) return a;
  const cr = (o: V2, u: V2, v: V2) => (u[0] - o[0]) * (v[1] - o[1]) - (u[1] - o[1]) * (v[0] - o[0]);
  const half = (src: V2[]) => { const h: V2[] = []; for (const q of src) { while (h.length > 1 && cr(h[h.length - 2], h[h.length - 1], q) <= 1e-9) h.pop(); h.push(q); } h.pop(); return h; };
  return [...half(a), ...half(a.slice().reverse())]; // counter-clockwise in (x, z)
}

/** Three.js Euler 'XYZ' followed by a yaw. */
function rotate(p: V3, rot: V3 | undefined, yaw: number): V3 {
  let [x, y, z] = p;
  if (rot) {
    const [a, b, c] = [rot[0] * RAD, rot[1] * RAD, rot[2] * RAD];
    [x, y] = [x * Math.cos(c) - y * Math.sin(c), x * Math.sin(c) + y * Math.cos(c)];
    [x, z] = [x * Math.cos(b) + z * Math.sin(b), -x * Math.sin(b) + z * Math.cos(b)];
    [y, z] = [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
  }
  const s = Math.sin(yaw), k = Math.cos(yaw);
  return [x * k + z * s, y, -x * s + z * k];
}

export function makeHull(pts: V2[], y0: number, y1: number, asset: string, index: number): Hull | null {
  const h = convexHull(pts);
  if (h.length < 3) return null;
  let x = 0, z = 0;
  for (const p of h) { x += p[0]; z += p[1]; }
  x /= h.length; z /= h.length;
  let r = 0; const nx: number[] = [], nz: number[] = [];
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length];
    r = Math.max(r, Math.hypot(a[0] - x, a[1] - z));
    const ex = b[0] - a[0], ez = b[1] - a[1], l = Math.hypot(ex, ez) || 1;
    nx.push(ez / l); nz.push(-ex / l); // outward for CCW
  }
  return { pts: h, nx, nz, x, z, r, y0, y1, asset, index };
}

/** Signed distance from a point to a hull; the outward normal is written to `n`. */
export function hullDistance(h: Hull, x: number, z: number, n: { x: number; z: number }): number {
  let best = -Infinity, bi = 0;
  const m = h.pts.length;
  for (let i = 0; i < m; i++) {
    const d = (x - h.pts[i][0]) * h.nx[i] + (z - h.pts[i][1]) * h.nz[i];
    if (d > best) { best = d; bi = i; }
  }
  if (best <= 0) { n.x = h.nx[bi]; n.z = h.nz[bi]; return best; }
  let bd = Infinity;
  for (let i = 0; i < m; i++) {
    const a = h.pts[i], b = h.pts[(i + 1) % m];
    const ex = b[0] - a[0], ez = b[1] - a[1];
    const f = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1)));
    const dx = x - a[0] - ex * f, dz = z - a[1] - ez * f, d = Math.hypot(dx, dz);
    if (d < bd) { bd = d; if (d > 1e-6) { n.x = dx / d; n.z = dz / d; } else { n.x = h.nx[i]; n.z = h.nz[i]; } }
  }
  return bd;
}

interface Body { b: RAPIER.RigidBody; r: number; h: number; mass: number; cool: number; prev: Float64Array; cur: Float64Array; gone: boolean }
export interface KinematicCar { x: number; y: number; z: number; yaw: number; pitch: number; vx: number; vz: number; solid: boolean }

let ready: Promise<void> | null = null;
export const initPhysics = (): Promise<void> => (ready ??= RAPIER.init());

export class World {
  readonly hulls: Hull[] = [];
  readonly slabs: Slab[] = [];
  readonly debris: DebrisState[] = [];
  readonly hw: number; readonly hd: number;
  readonly missing: string[] = [];
  private readonly bodies: Body[] = [];
  private readonly world: RAPIER.World;
  private readonly carBodies: RAPIER.RigidBody[] = [];
  private freed = false;

  constructor(def: TrackDef, manifest: PropManifest, cars: number) {
    this.hw = def.table.w / 2; this.hd = def.table.d / 2;
    const w = (this.world = new RAPIER.World({ x: 0, y: -32, z: 0 }));
    w.timestep = 1 / 60;
    w.integrationParameters.lengthUnit = 0.3;

    w.createCollider(RAPIER.ColliderDesc.cuboid(this.hw, 1, this.hd).setTranslation(0, -1, 0).setFriction(0.7));

    def.props.forEach((p, index) => {
      if (p.collider === 'none') return;
      const info = manifest[p.asset];
      if (!info || !info.hull || info.hull.length < 3) { this.missing.push(p.asset); return; }
      const sc = p.scale ?? 1, yaw = (p.rotY ?? 0) * RAD, pts: V2[] = [];
      let y0 = Infinity, y1 = -Infinity;
      for (const q of info.hull) for (const y of [0, info.size[1]]) {
        const v = rotate([q[0] * sc, y * sc, q[1] * sc], p.rot, yaw);
        pts.push([v[0] + p.pos[0], v[2] + p.pos[2]]);
        y0 = Math.min(y0, v[1]); y1 = Math.max(y1, v[1]);
      }
      const h = makeHull(pts, y0 + p.pos[1], y1 + p.pos[1], p.asset, index);
      if (!h || h.y1 < 0.045) return;              // paper-flat things are driven over
      if (h.y0 < T.carHeight) this.hulls.push(h);
      const f: number[] = [];
      for (const q of h.pts) f.push(q[0], h.y0, q[1], q[0], h.y1, q[1]);
      const c = RAPIER.ColliderDesc.convexHull(new Float32Array(f));
      if (c) w.createCollider(c.setFriction(0.5));
    });

    for (const r of def.ramps) {
      const a = r.rotY * RAD, s = Math.sin(a), k = Math.cos(a), hl = r.length / 2, hw = r.width / 2;
      this.slabs.push({ x: r.pos[0], z: r.pos[1], sin: s, cos: k, hl, hw, h: r.height });
      const f: number[] = [];
      for (const [u, v, y] of [[-hl, -hw, 0], [-hl, hw, 0], [hl, -hw, 0], [hl, hw, 0], [hl, -hw, r.height], [hl, hw, r.height]])
        f.push(r.pos[0] + u * s + v * k, y, r.pos[1] + u * k - v * s);
      const c = RAPIER.ColliderDesc.convexHull(new Float32Array(f));
      if (c) w.createCollider(c.setFriction(0.6));
    }

    for (const d of def.dynamics) {
      const info = manifest[d.asset];
      if (!info) { this.missing.push(d.asset); continue; }
      const sc = d.scale ?? 1, hx = (info.size[0] * sc) / 2, hy = (info.size[1] * sc) / 2, hz = (info.size[2] * sc) / 2;
      const yaw = (d.rotY ?? 0) * RAD;
      const b = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(d.pos[0], d.pos[1] + 0.002, d.pos[2])
        .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }).setLinearDamping(0.35).setAngularDamping(0.8).setCcdEnabled(true));
      const f: number[] = [];
      for (const q of info.hull ?? []) f.push(q[0] * sc, 0, q[1] * sc, q[0] * sc, hy * 2, q[1] * sc);
      const mass = d.mass ?? Math.max(0.01, Math.min(1, hx * hy * hz * 8 * 6));
      const desc = (f.length >= 18 ? RAPIER.ColliderDesc.convexHull(new Float32Array(f)) : null) ?? RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(0, hy, 0);
      w.createCollider(desc.setMass(mass).setFriction(0.55).setRestitution(0.25), b);
      b.sleep();
      const st: DebrisState = { asset: d.asset, scale: sc, x: d.pos[0], y: d.pos[1], z: d.pos[2], qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2), awake: false };
      const cur = Float64Array.of(st.x, st.y, st.z, st.qx, st.qy, st.qz, st.qw);
      this.debris.push(st);
      this.bodies.push({ b, r: Math.hypot(hx, hz) * 0.85, h: hy * 2, mass, cool: 0, prev: cur.slice(), cur, gone: false });
    }

    for (let i = 0; i < cars; i++) {
      const b = w.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -50 - i, 0));
      w.createCollider(RAPIER.ColliderDesc.cuboid(T.radius * 0.95, 0.12, 0.31).setFriction(0.3).setRestitution(0.2), b);
      this.carBodies.push(b);
    }
  }

  slabHeight(s: Slab, x: number, z: number): number {
    const dx = x - s.x, dz = z - s.z, u = dx * s.sin + dz * s.cos, v = dx * s.cos - dz * s.sin;
    if (Math.abs(u) > s.hl || Math.abs(v) > s.hw) return 0;
    return (s.h * (u + s.hl)) / (2 * s.hl);
  }

  heightAt(x: number, z: number): number {
    if (Math.abs(x) > this.hw || Math.abs(z) > this.hd) return -Infinity;
    let h = 0;
    for (const s of this.slabs) { const q = this.slabHeight(s, x, z); if (q > h) h = q; }
    return h;
  }

  /** Advance debris by 1/60 s. `knock` is called when a car hits a body. */
  stepDebris(cars: KinematicCar[], knock: (car: number, asset: string, x: number, y: number, z: number, impulse: number, mass: number) => void): void {
    if (this.freed || !this.bodies.length) return;
    cars.forEach((c, i) => {
      const b = this.carBodies[i];
      if (!b) return;
      if (!c.solid) { b.setTranslation({ x: 0, y: -50 - i, z: 0 }, false); return; }
      const t = b.translation(), next = { x: c.x, y: c.y + 0.135, z: c.z };
      if (Math.hypot(t.x - next.x, t.y - next.y, t.z - next.z) > 0.5) b.setTranslation(next, false); else b.setNextKinematicTranslation(next);
      const sy = Math.sin(c.yaw / 2), cy = Math.cos(c.yaw / 2), sp = Math.sin(c.pitch / 2), cp = Math.cos(c.pitch / 2);
      b.setNextKinematicRotation({ x: cy * sp, y: sy * cp, z: -sy * sp, w: cy * cp });
      const v = Math.hypot(c.vx, c.vz);
      if (v < 0.6) return;
      for (let j = 0; j < this.bodies.length; j++) {
        const o = this.bodies[j];
        if (o.gone || o.cool > 0) continue;
        const dx = o.cur[0] - c.x, dz = o.cur[2] - c.z;
        if (dx * dx + dz * dz > 1 || o.cur[1] > c.y + 0.3 || o.cur[1] + o.h < c.y - 0.02) continue;
        const s = Math.sin(c.yaw), k = Math.cos(c.yaw), u = dx * s + dz * k, r = dx * k - dz * s;
        if (Math.abs(u) > 0.34 + o.r || Math.abs(r) > 0.17 + o.r) continue;
        const l = Math.hypot(dx, dz) || 1, lv = o.b.linvel(), app = ((c.vx - lv.x) * dx + (c.vz - lv.z) * dz) / l;
        if (app < 0.5) continue;
        o.cool = 0.45;
        // a little theatre: pop it up and away
        const m = o.mass, side = Math.sign(c.vx * dz - c.vz * dx) || 1;
        const kx = (c.vx / v) * 0.75 - (c.vz / v) * side * 0.5, kz = (c.vz / v) * 0.75 + (c.vx / v) * side * 0.5;
        o.b.applyImpulse({ x: kx * app * m * 0.7, y: m * (0.7 + app * 0.42), z: kz * app * m * 0.7 }, true);
        o.b.applyTorqueImpulse({ x: kz * m * app * 0.012, y: side * m * app * 0.008, z: -kx * m * app * 0.012 }, true);
        knock(i, this.debris[j].asset, o.cur[0], o.cur[1] + o.h / 2, o.cur[2], app * Math.sqrt(m), m);
      }
    });
    this.world.step();
    this.bodies.forEach((o, i) => {
      if (o.cool > 0) o.cool -= 1 / 60;
      if (o.gone) return;
      const t = o.b.translation(), q = o.b.rotation(), st = this.debris[i];
      o.prev.set(o.cur);
      o.cur[0] = t.x; o.cur[1] = t.y; o.cur[2] = t.z; o.cur[3] = q.x; o.cur[4] = q.y; o.cur[5] = q.z; o.cur[6] = q.w;
      st.awake = !o.b.isSleeping();
      if (t.y < -9) { o.gone = true; o.b.setEnabled(false); st.awake = false; }
    });
  }

  interpolate(f: number): void {
    this.bodies.forEach((o, i) => {
      const s = this.debris[i], a = o.prev, b = o.cur;
      if (!s.awake && a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && s.x === b[0] && s.y === b[1]) return;
      s.x = a[0] + (b[0] - a[0]) * f; s.y = a[1] + (b[1] - a[1]) * f; s.z = a[2] + (b[2] - a[2]) * f;
      const sg = a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6] < 0 ? -1 : 1;
      let x = a[3] + (b[3] * sg - a[3]) * f, y = a[4] + (b[4] * sg - a[4]) * f, z = a[5] + (b[5] * sg - a[5]) * f, w = a[6] + (b[6] * sg - a[6]) * f;
      const l = Math.hypot(x, y, z, w) || 1; x /= l; y /= l; z /= l; w /= l;
      s.qx = x; s.qy = y; s.qz = z; s.qw = w;
    });
  }

  dispose(): void { if (!this.freed) { this.freed = true; this.world.free(); } }
}
