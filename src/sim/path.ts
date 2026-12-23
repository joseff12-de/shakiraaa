/**
 * Centreline of the taped road. Same curve as three.js `new CatmullRomCurve3(pts, true, 'centripetal')`,
 * resampled to uniform arc length.
 *
 * Sign convention (used everywhere in the sim): RIGHT of the driving direction is positive.
 *   lateral > 0 = right of the centreline, curvature > 0 = the road bends right.
 */
import type { PathSample, TrackDef, TrackPath, V2 } from '../types.ts';

const TAU = Math.PI * 2;
export const wrapAngle = (a: number): number => {
  a = (a + Math.PI) % TAU;
  return a < 0 ? a + Math.PI : a - Math.PI;
};

/** three.js CatmullRomCurve3.getPoint for a closed centripetal curve in the XZ plane. */
export function catmullPoint(pts: readonly V2[], t: number): V2 {
  const l = pts.length;
  const p = l * t;
  const i = Math.floor(p);
  const w = p - i;
  const ix = (((i % l) + l) % l);
  const p0 = pts[(ix - 1 + l) % l], p1 = pts[ix], p2 = pts[(ix + 1) % l], p3 = pts[(ix + 2) % l];
  const d = (a: V2, b: V2) => Math.pow((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2, 0.25);
  let d0 = d(p0, p1), d1 = d(p1, p2), d2 = d(p2, p3);
  if (d1 < 1e-4) d1 = 1;
  if (d0 < 1e-4) d0 = d1;
  if (d2 < 1e-4) d2 = d1;
  const f = (x0: number, x1: number, x2: number, x3: number) => {
    const t1 = ((x1 - x0) / d0 - (x2 - x0) / (d0 + d1) + (x2 - x1) / d1) * d1;
    const t2 = ((x2 - x1) / d1 - (x3 - x1) / (d1 + d2) + (x3 - x2) / d2) * d1;
    const c2 = -3 * x1 + 3 * x2 - 2 * t1 - t2, c3 = 2 * x1 - 2 * x2 + t1 + t2;
    return x1 + t1 * w + c2 * w * w + c3 * w * w * w;
  };
  return [f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])];
}

export class RoadPath implements TrackPath {
  readonly length: number;
  readonly width: number;
  /** Uniform samples: spacing `ds`, `n` samples, sample n == sample 0. */
  readonly n: number;
  readonly ds: number;
  private readonly px: Float64Array;
  private readonly pz: Float64Array;
  private readonly tx: Float64Array;
  private readonly tz: Float64Array;
  private readonly k: Float64Array;

  constructor(road: TrackDef['road']) {
    const pts = road.points;
    this.width = road.width;
    // dense table
    const m = pts.length * 96;
    const ax = new Float64Array(m + 1), az = new Float64Array(m + 1), al = new Float64Array(m + 1);
    for (let i = 0; i <= m; i++) {
      const p = catmullPoint(pts, i === m ? 0 : i / m);
      ax[i] = p[0]; az[i] = p[1];
      if (i) al[i] = al[i - 1] + Math.hypot(ax[i] - ax[i - 1], az[i] - az[i - 1]);
    }
    const L = al[m];
    this.length = L;
    const n = Math.max(16, Math.round(L / 0.1));
    this.n = n; this.ds = L / n;
    const px = (this.px = new Float64Array(n)), pz = (this.pz = new Float64Array(n));
    let j = 0;
    for (let i = 0; i < n; i++) {
      const s = i * this.ds;
      while (j < m - 1 && al[j + 1] < s) j++;
      const f = (s - al[j]) / Math.max(1e-9, al[j + 1] - al[j]);
      px[i] = ax[j] + (ax[j + 1] - ax[j]) * f;
      pz[i] = az[j] + (az[j + 1] - az[j]) * f;
    }
    const tx = (this.tx = new Float64Array(n)), tz = (this.tz = new Float64Array(n));
    for (let i = 0; i < n; i++) {
      const a = (i + 1) % n, b = (i - 1 + n) % n;
      const dx = px[a] - px[b], dz = pz[a] - pz[b], q = Math.hypot(dx, dz) || 1;
      tx[i] = dx / q; tz[i] = dz / q;
    }
    // curvature over ±0.3 u (raw Catmull-Rom curvature is discontinuous at the control points)
    const k = (this.k = new Float64Array(n));
    const w = 3;
    for (let i = 0; i < n; i++) {
      const a = (i + w) % n, b = (i - w + n) % n;
      k[i] = -wrapAngle(Math.atan2(tx[a], tz[a]) - Math.atan2(tx[b], tz[b])) / (2 * w * this.ds);
    }
  }

  at(s: number): PathSample {
    const { n } = this;
    let u = (s / this.ds) % n;
    if (u < 0) u += n;
    const i = Math.min(n - 1, Math.floor(u)), j = (i + 1) % n, f = u - i;
    const tx = this.tx[i] + (this.tx[j] - this.tx[i]) * f, tz = this.tz[i] + (this.tz[j] - this.tz[i]) * f;
    const q = Math.hypot(tx, tz) || 1;
    return {
      x: this.px[i] + (this.px[j] - this.px[i]) * f,
      z: this.pz[i] + (this.pz[j] - this.pz[i]) * f,
      tx: tx / q, tz: tz / q,
      curvature: this.k[i] + (this.k[j] - this.k[i]) * f,
    };
  }

  /** With a hint only ±3 u around it are searched, so parallel road sections never steal the result. */
  nearest(x: number, z: number, hintS?: number): { s: number; lateral: number; dist: number } {
    const { n, px, pz } = this;
    let best = 0, bd = Infinity;
    if (hintS !== undefined) {
      const c = Math.round(hintS / this.ds), r = Math.ceil(3 / this.ds);
      for (let q = -r; q <= r; q++) {
        const i = (((c + q) % n) + n) % n;
        const d = (px[i] - x) ** 2 + (pz[i] - z) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
    } else {
      for (let i = 0; i < n; i += 4) {
        const d = (px[i] - x) ** 2 + (pz[i] - z) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
      const c = best;
      for (let q = -4; q <= 4; q++) {
        const i = (c + q + n) % n;
        const d = (px[i] - x) ** 2 + (pz[i] - z) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
    }
    // refine on the two adjacent segments
    let rs = best * this.ds, rl = 0, rd = Infinity;
    for (const i of [(best - 1 + n) % n, best]) {
      const j = (i + 1) % n;
      const ex = px[j] - px[i], ez = pz[j] - pz[i], ee = ex * ex + ez * ez || 1;
      const f = Math.max(0, Math.min(1, ((x - px[i]) * ex + (z - pz[i]) * ez) / ee));
      const dx = x - (px[i] + ex * f), dz = z - (pz[i] + ez * f), d = Math.hypot(dx, dz);
      if (d < rd) {
        rd = d;
        rs = (i + f) * this.ds;
        rl = (dx * -ez + dz * ex) >= 0 ? d : -d; // right = (-tz, tx)
      }
    }
    if (rs >= this.length) rs -= this.length;
    return { s: rs, lateral: rl, dist: rd };
  }
}

export const createPath = (def: TrackDef): RoadPath => new RoadPath(def.road);
