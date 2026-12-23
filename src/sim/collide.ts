/** Car vs world and car vs car. Two circles per car, velocity projection with sliding. */
import type { GameEvent } from '../types.ts';
import { T } from './tuning.ts';
import { wrapAngle } from './path.ts';
import { hullDistance, type World } from './world.ts';
import type { Car } from './car.ts';

type Emit = (e: GameEvent) => void;
const n = { x: 0, z: 0 };

function resolve(c: Car, e: number, nx: number, nz: number, pen: number, dt: number, emit: Emit): void {
  pen = Math.min(pen, 0.07);
  c.x += nx * pen; c.z += nz * pen;
  const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
  c.yaw += (fz * e * nx - fx * e * nz) * pen * 9;
  c.contact = 0.15;
  const vn = c.vx * nx + c.vz * nz;
  if (vn < 0) {
    const imp = -vn, V = Math.hypot(c.vx, c.vz);
    const rest = imp > 0.9 ? T.wallBounce : 0;
    c.vx -= nx * vn * (1 + rest); c.vz -= nz * vn * (1 + rest);
    const f = 1 - Math.min(0.3, (T.wallFriction * imp) / (V + 0.2));
    c.vx *= f; c.vz *= f;
    if (imp > 0.55 && c.hitCool <= 0) {
      c.hitCool = 0.22;
      emit({ type: 'hit', car: c.index, other: -1, x: c.x - nx * T.radius + fx * e, y: c.y + 0.12, z: c.z - nz * T.radius + fz * e, nx, nz, impulse: imp });
    }
    if (imp > T.driftBreak) c.endDrift(emit, false);
  }
  // glancing contact: let the nose follow the wall so the car slides off instead of grinding
  let tx = -nz, tz = nx;
  if (tx * fx + tz * fz < 0) { tx = -tx; tz = -tz; }
  const a = wrapAngle(Math.atan2(tx, tz) - c.yaw), into = -(fx * nx + fz * nz) * Math.sign(e);
  if (e > 0 && into > 0 && Math.abs(a) < 1.35) c.yaw = wrapAngle(c.yaw + a * Math.min(1, T.wallAlign * dt));
}

export function collideWalls(c: Car, w: World, dt: number, emit: Emit): void {
  const R = T.radius;
  for (let pass = 0; pass < 2; pass++) for (const e of [T.axle, -T.axle]) {
    for (const h of w.hulls) {
      const px = c.x + Math.sin(c.yaw) * e, pz = c.z + Math.cos(c.yaw) * e;
      const dx = px - h.x, dz = pz - h.z, r = h.r + R;
      if (dx * dx + dz * dz > r * r || c.y > h.y1 - 0.04 || c.y + T.carHeight < h.y0) continue;
      const d = hullDistance(h, px, pz, n);
      if (d < R) resolve(c, e, n.x, n.z, R - d, dt, emit);
    }
    for (const s of w.slabs) {
      const px = c.x + Math.sin(c.yaw) * e, pz = c.z + Math.cos(c.yaw) * e;
      const dx = px - s.x, dz = pz - s.z, u = dx * s.sin + dz * s.cos, v = dx * s.cos - dz * s.sin;
      if (Math.abs(u) > s.hl + R || Math.abs(v) > s.hw + R) continue;
      const cu = Math.max(-s.hl, Math.min(s.hl, u)), cv = Math.max(-s.hw, Math.min(s.hw, v));
      const slope = s.h / (2 * s.hl), top = slope * (cu + s.hl);
      if (top < c.y + T.stepUp + slope * 0.2) continue;
      let nu = 0, nv = 0, pen: number;
      if (cu !== u || cv !== v) {
        const d = Math.hypot(u - cu, v - cv);
        if (d >= R) continue;
        nu = (u - cu) / (d || 1); nv = (v - cv) / (d || 1); pen = R - d;
      } else if (s.hl - u < s.hw - Math.abs(v)) { nu = 1; pen = s.hl - u + R; } else { nv = Math.sign(v) || 1; pen = s.hw - Math.abs(v) + R; }
      resolve(c, e, nu * s.sin + nv * s.cos, nu * s.cos - nv * s.sin, pen, dt, emit);
    }
  }
}

export function collideCars(a: Car, b: Car, emit: Emit): void {
  const dx = b.x - a.x, dz = b.z - a.z;
  if (dx * dx + dz * dz > 0.42 || Math.abs(a.y - b.y) > 0.2) return;
  let best = 0, nx = 0, nz = 0, ea = 0, eb = 0;
  const D = T.radius * 2;
  for (const i of [T.axle, -T.axle]) for (const j of [T.axle, -T.axle]) {
    const x = b.x + Math.sin(b.yaw) * j - a.x - Math.sin(a.yaw) * i, z = b.z + Math.cos(b.yaw) * j - a.z - Math.cos(a.yaw) * i;
    const d = Math.hypot(x, z);
    if (d < D && D - d > best) { best = D - d; nx = d > 1e-5 ? x / d : 1; nz = d > 1e-5 ? z / d : 0; ea = i; eb = j; }
  }
  if (!best) return;
  const ma = a.p.mass * (a.boostT > 0 ? 1.35 : 1), mb = b.p.mass * (b.boostT > 0 ? 1.35 : 1), k = 1 / (ma + mb);
  const pen = Math.min(best, 0.05);
  a.x -= nx * pen * mb * k; a.z -= nz * pen * mb * k; b.x += nx * pen * ma * k; b.z += nz * pen * ma * k;
  const vn = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
  if (vn >= 0) return;
  const j = -vn * (1 + T.carBounce) * k;
  a.vx -= nx * j * mb; a.vz -= nz * j * mb; b.vx += nx * j * ma; b.vz += nz * j * ma;
  const tw = (c: Car, e: number, s: number, m: number) => { c.yaw += Math.max(-0.05, Math.min(0.05, (Math.cos(c.yaw) * e * nx - Math.sin(c.yaw) * e * nz) * s * j * m * 0.25)); };
  tw(a, ea, -1, mb); tw(b, eb, 1, ma);
  if (-vn > 0.45 && (a.hitCarCool <= 0 || b.hitCarCool <= 0)) {
    a.hitCarCool = b.hitCarCool = 0.3;
    emit({ type: 'hit', car: a.index, other: b.index, x: a.x + nx * T.radius + Math.sin(a.yaw) * ea, y: Math.max(a.y, b.y) + 0.12, z: a.z + nz * T.radius + Math.cos(a.yaw) * ea, nx: -nx, nz: -nz, impulse: -vn });
  }
  if (-vn > 2.4) { a.endDrift(emit, false); b.endDrift(emit, false); }
}
