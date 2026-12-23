/** Racing line for the AI: minimum-curvature path inside the free corridor of the road + speed plan helpers. */
import type { TrackDef, V2 } from '../types.ts';
import type { RoadPath } from './path.ts';
import { wrapAngle } from './path.ts';
import { hullDistance, type World } from './world.ts';

export interface Gap { s: number; width: number; x: number; z: number; assets: string[] }

export class RacingLine {
  readonly n: number; readonly ds: number;
  readonly lo: Float64Array; readonly hi: Float64Array;   // corridor for the car centre, lateral
  readonly off: Float64Array;                             // lateral offset of the line
  readonly x: Float64Array; readonly z: Float64Array;
  readonly k: Float64Array;                               // curvature, + = right
  /** Places where the road is too narrow for a car (level bugs). */
  readonly pinches: Gap[] = [];

  constructor(path: RoadPath, world: World, def: TrackDef, usePads: boolean) {
    const n = (this.n = Math.max(24, Math.round(path.length / 0.4)));
    const ds = (this.ds = path.length / n);
    const half = path.width / 2 - 0.2, step = 0.05, need = 0.235;
    const m = Math.floor(half / step), nn = { x: 0, z: 0 };
    const P: { x: number; z: number; rx: number; rz: number; yaw: number }[] = [];
    const cand: [number, number][][] = [];
    for (let i = 0; i < n; i++) {
      const p = path.at(i * ds), rx = -p.tz, rz = p.tx;
      P.push({ x: p.x, z: p.z, rx, rz, yaw: Math.atan2(p.tx, p.tz) });
      const runs: [number, number][] = []; let a = NaN;
      const hits = new Set<string>();
      for (let q = -m; q <= m + 1; q++) {
        const o = q * step;
        let free = q <= m;
        if (free) {
          const x = p.x + rx * o, z = p.z + rz * o;
          if (Math.abs(x) > world.hw - 0.25 || Math.abs(z) > world.hd - 0.25) free = false;
          if (free) for (const h of world.hulls) {
            if ((x - h.x) ** 2 + (z - h.z) ** 2 > (h.r + 0.5) ** 2) continue;
            if (hullDistance(h, x, z, nn) < need) { free = false; hits.add(h.asset); break; }
          }
          // stay clear of the sides and the back of ramps
          if (free) for (const r of world.slabs) {
            const dx = x - r.x, dz = z - r.z, u = dx * r.sin + dz * r.cos, v = Math.abs(dx * r.cos - dz * r.sin);
            const along = r.sin * p.tx + r.cos * p.tz;
            if (u > -r.hl - 0.7 && u < r.hl + 0.25) {
              if (along > 0.6 ? v > r.hw - 0.2 && v < r.hw + 0.25 : v < r.hw + 0.25) { free = false; hits.add('ramp'); }
            }
          }
        }
        if (free && Number.isNaN(a)) a = o;
        if (!free && !Number.isNaN(a)) { runs.push([a, (q - 1) * step]); a = NaN; }
      }
      const widest = runs.reduce((w, r) => Math.max(w, r[1] - r[0]), -1);
      if (widest < 0.25) this.pinches.push({ s: i * ds, width: Math.max(0, widest) + 0.47, x: p.x, z: p.z, assets: [...hits] });
      cand.push(runs.length ? runs : [[-0.05, 0.05]]);
    }
    // choose one free interval per node, two laps of Viterbi for continuity
    let cost = cand[0].map(() => 0);
    const back: number[][] = [];
    for (let i = 1; i <= 2 * n; i++) {
      const A = cand[(i - 1) % n], B = cand[i % n], bk: number[] = [], nc: number[] = [];
      B.forEach((b, j) => {
        let best = Infinity, bi = 0;
        A.forEach((a, k) => {
          const ov = Math.min(a[1], b[1]) - Math.max(a[0], b[0]);
          const c = cost[k] + (ov > 0.1 ? 0 : 20 + (0.1 - ov) * 60);
          if (c < best) { best = c; bi = k; }
        });
        bk[j] = bi; nc[j] = best + 1 / (0.15 + b[1] - b[0]);
      });
      back[i] = bk; cost = nc;
    }
    let j = cost.indexOf(Math.min(...cost));
    const pick = new Array<number>(n);
    for (let i = 2 * n; i > 0; i--) { if (i <= 2 * n - 1 && i >= n - 0) pick[i % n] = j; j = back[i][j]; }
    for (let i = 0; i < n; i++) if (pick[i] === undefined) pick[i] = 0;
    const lo = (this.lo = new Float64Array(n)), hi = (this.hi = new Float64Array(n));
    for (let i = 0; i < n; i++) { lo[i] = cand[i][pick[i]][0]; hi[i] = cand[i][pick[i]][1]; }

    const L = lo.slice(), H = hi.slice();
    const squeeze = (s: number, lat: number, w: number, reach: number) => {
      const c = Math.round(s / ds), r = Math.ceil(reach / ds);
      for (let q = -r; q <= r; q++) {
        const i = (((c + q) % n) + n) % n;
        const a = Math.max(L[i], Math.min(H[i], lat - w)), b = Math.min(H[i], Math.max(L[i], lat + w));
        if (b >= a) { L[i] = a; H[i] = b; }
      }
    };
    for (const r of world.slabs) {
      const p = path.nearest(r.x, r.z);
      const t = path.at(p.s);
      if (p.dist < path.width / 2 + r.hw && r.sin * t.tx + r.cos * t.tz > 0.6) squeeze(p.s, p.lateral, Math.max(0.05, r.hw - 0.3), r.hl + 0.6);
    }
    if (usePads) for (const b of def.boosts) {
      const p = path.nearest(b.pos[0], b.pos[1]);
      if (p.dist < path.width / 2) squeeze(p.s, p.lateral, 0.22, 0.4);
    }

    // minimum curvature: relax the discrete bending energy, coarse to fine
    const o = (this.off = new Float64Array(n));
    for (let i = 0; i < n; i++) o[i] = (L[i] + H[i]) / 2;
    const X = (this.x = new Float64Array(n)), Z = (this.z = new Float64Array(n));
    const put = (i: number) => { X[i] = P[i].x + P[i].rx * o[i]; Z[i] = P[i].z + P[i].rz * o[i]; };
    for (let i = 0; i < n; i++) put(i);
    for (const hop of [6, 3, 2, 1]) for (let it = 0; it < 500; it++) for (let i = 0; i < n; i++) {
      const a = (i - 2 * hop + 2 * n) % n, b = (i - hop + n) % n, c = (i + hop) % n, d = (i + 2 * hop) % n;
      const gx = X[a] - 4 * X[b] + 6 * X[i] - 4 * X[c] + X[d], gz = Z[a] - 4 * Z[b] + 6 * Z[i] - 4 * Z[c] + Z[d];
      // a bit of string tension keeps the line short
      const sx = X[b] + X[c] - 2 * X[i], sz = Z[b] + Z[c] - 2 * Z[i];
      const g = (-(gx * P[i].rx + gz * P[i].rz) + 0.35 * (sx * P[i].rx + sz * P[i].rz)) * 0.14;
      o[i] = Math.max(L[i], Math.min(H[i], o[i] + g));
      put(i);
    }
    const k = (this.k = new Float64Array(n));
    for (let i = 0; i < n; i++) {
      const b = (i - 1 + n) % n, c = (i + 1) % n;
      const y0 = Math.atan2(X[i] - X[b], Z[i] - Z[b]), y1 = Math.atan2(X[c] - X[i], Z[c] - Z[i]);
      k[i] = -wrapAngle(y1 - y0) / (0.5 * (Math.hypot(X[c] - X[i], Z[c] - Z[i]) + Math.hypot(X[i] - X[b], Z[i] - Z[b])) || ds);
    }
    const ks = k.slice();
    for (let i = 0; i < n; i++) k[i] = (ks[(i - 1 + n) % n] + 2 * ks[i] + ks[(i + 1) % n]) / 4;
  }

  private lerp(a: Float64Array, s: number): number {
    let u = (s / this.ds) % this.n; if (u < 0) u += this.n;
    const i = Math.floor(u) % this.n, f = u - Math.floor(u);
    return a[i] + (a[(i + 1) % this.n] - a[i]) * f;
  }
  offset(s: number): number { return this.lerp(this.off, s); }
  curvature(s: number): number { return this.lerp(this.k, s); }
  bounds(s: number): V2 { return [this.lerp(this.lo, s), this.lerp(this.hi, s)]; }
}
