/**
 * Ghost codec: quantised second-order deltas + adaptive Golomb-Rice, URL-safe base64.
 * ~2 bytes per frame: a 30 s lap at 10 Hz is ≈ 0.9 KB of text.
 */
import type { GhostData, TrackId } from '../types.ts';
import { wrapAngle } from './path.ts';

const TRACKS: TrackId[] = ['workbench', 'kitchen', 'study'];
const QP = 100, QY = 50, QA = 512 / (Math.PI * 2); // 1 mm, 2 mm, 0.7°
const VERSION = 1, MAX_FRAMES = 4000;
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

class Bits {
  bytes: number[] = [];
  private cur = 0; private n = 0;
  put(v: number, bits: number) { for (let i = bits - 1; i >= 0; i--) { this.cur = (this.cur << 1) | ((v >>> i) & 1); if (++this.n === 8) { this.bytes.push(this.cur); this.cur = 0; this.n = 0; } } }
  end(): number[] { while (this.n) this.put(0, 1); return this.bytes; }
}
class Reader {
  private pos = 0;
  private readonly b: Uint8Array;
  constructor(b: Uint8Array) { this.b = b; }
  get(bits: number): number {
    let v = 0;
    for (let i = 0; i < bits; i++) {
      const by = this.pos >> 3;
      if (by >= this.b.length) throw new Error('eof');
      v = v * 2 + ((this.b[by] >> (7 - (this.pos & 7))) & 1); this.pos++;
    }
    return v;
  }
}
/** Rice parameter follows the running mean of the magnitudes. */
class Adapt {
  private m = 4;
  k(): number { let k = 0; while (k < 12 && (1 << (k + 1)) < this.m + 0.7) k++; return k; }
  add(u: number) { this.m += (u - this.m) * 0.12; }
}
const ESC = 14;
function putRice(w: Bits, a: Adapt, v: number) {
  const u = v >= 0 ? v * 2 : -v * 2 - 1, k = a.k(), q = u >>> k;
  if (q >= ESC) { w.put((1 << ESC) - 1, ESC); w.put(u, 20); } else { for (let i = 0; i < q; i++) w.put(1, 1); w.put(0, 1); w.put(u & ((1 << k) - 1), k); }
  a.add(Math.min(u, 4096));
}
function getRice(r: Reader, a: Adapt): number {
  const k = a.k(); let q = 0;
  while (q < ESC && r.get(1)) q++;
  const u = q >= ESC ? r.get(20) : q * (1 << k) + r.get(k);
  a.add(Math.min(u, 4096));
  return u & 1 ? -(u + 1) / 2 : u / 2;
}

function toB64(b: number[]): string {
  let s = '';
  for (let i = 0; i < b.length; i += 3) {
    const v = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    s += B64[v >> 18] + B64[(v >> 12) & 63];
    if (i + 1 < b.length) s += B64[(v >> 6) & 63];
    if (i + 2 < b.length) s += B64[v & 63];
  }
  return s;
}
function fromB64(s: string): Uint8Array {
  const out: number[] = []; let v = 0, n = 0;
  for (const c of s) {
    const i = B64.indexOf(c === '+' ? '-' : c === '/' ? '_' : c);
    if (c === '=') continue;
    if (i < 0) throw new Error('char');
    v = ((v << 6) | i) & 0xffffff; n += 6;
    if (n >= 8) { n -= 8; out.push((v >> n) & 255); }
  }
  return new Uint8Array(out);
}

export function encodeGhost(g: GhostData): string {
  const w = new Bits();
  const n = Math.min(MAX_FRAMES, Math.floor(g.data.length / 4));
  const str = (s: string, max: number) => {
    const chars = [...s]; let b = new TextEncoder().encode(s);
    while (b.length > max) { chars.pop(); b = new TextEncoder().encode(chars.join('')); }
    w.put(b.length, 5); for (const x of b) w.put(x, 8);
  };
  w.put(VERSION, 4);
  w.put(Math.max(0, TRACKS.indexOf(g.track)), 4);
  str(g.carId, 31); str(g.name, 31);
  w.put(parseInt(g.color.replace('#', '').slice(0, 6), 16) || 0, 24);
  w.put(Math.round(Math.min(g.time, 16000) * 1000), 24);
  w.put(Math.round(g.hz), 6); w.put(n, 12);
  const q = [QP, QY, QP, QA];
  for (let c = 0; c < 4; c++) {
    const a = new Adapt(); let p1 = 0, p2 = 0, prev = 0, acc = 0;
    for (let i = 0; i < n; i++) {
      let raw = g.data[i * 4 + c];
      if (c === 3) { acc = i ? acc + wrapAngle(raw - prev) : raw; prev = raw; raw = acc; }
      const v = Math.round(raw * q[c]);
      const pred = c === 1 ? p1 : i > 1 ? 2 * p1 - p2 : p1;
      putRice(w, a, v - pred);
      p2 = p1; p1 = v;
    }
  }
  const b = w.end();
  let h = 7; for (const x of b) h = (h * 31 + x) & 0xffff;
  b.push(h >> 8, h & 255);
  return toB64(b);
}

export function decodeGhost(s: string): GhostData | null {
  try {
    const all = fromB64(s.trim());
    if (all.length < 16) return null;
    const b = all.subarray(0, all.length - 2);
    let h = 7; for (const x of b) h = (h * 31 + x) & 0xffff;
    if (h !== ((all[all.length - 2] << 8) | all[all.length - 1])) return null;
    const r = new Reader(b);
    if (r.get(4) !== VERSION) return null;
    const track = TRACKS[r.get(4)];
    if (!track) return null;
    const str = () => { const l = r.get(5), u = new Uint8Array(l); for (let i = 0; i < l; i++) u[i] = r.get(8); return new TextDecoder().decode(u); };
    const carId = str(), name = str();
    const color = '#' + r.get(24).toString(16).padStart(6, '0');
    const time = r.get(24) / 1000, hz = r.get(6), n = r.get(12);
    if (!hz || n < 2 || n > MAX_FRAMES || !(time > 0)) return null;
    const data = new Float32Array(n * 4), q = [QP, QY, QP, QA];
    for (let c = 0; c < 4; c++) {
      const a = new Adapt(); let p1 = 0, p2 = 0;
      for (let i = 0; i < n; i++) {
        const v = getRice(r, a) + (c === 1 ? p1 : i > 1 ? 2 * p1 - p2 : p1);
        data[i * 4 + c] = c === 3 ? wrapAngle(v / q[c]) : v / q[c];
        p2 = p1; p1 = v;
      }
    }
    return { track, carId, color, name, time, hz, data };
  } catch { return null; }
}

/** Cubic Hermite playback. `out` = x, y, z, yaw, vx, vy, vz. */
export function sampleGhost(g: GhostData, t: number, out: number[]): void {
  const n = g.data.length / 4, d = g.data;
  const u = Math.max(0, Math.min(n - 1.0001, t * g.hz)), i = Math.floor(u), f = u - i;
  const i0 = Math.max(0, i - 1) * 4, i1 = i * 4, i2 = Math.min(n - 1, i + 1) * 4, i3 = Math.min(n - 1, i + 2) * 4;
  const f2 = f * f, f3 = f2 * f;
  for (let c = 0; c < 4; c++) {
    let a = d[i0 + c], b = d[i1 + c], e = d[i2 + c], g2 = d[i3 + c];
    if (c === 3) { a = b + wrapAngle(a - b); e = b + wrapAngle(e - b); g2 = e + wrapAngle(g2 - e); }
    // respawn teleports must not be smeared
    if (c !== 3 && Math.abs(e - b) * g.hz > 14) { out[c] = f < 0.5 ? b : e; out[4 + c] = 0; continue; }
    const m1 = (e - a) / 2, m2 = (g2 - b) / 2;
    out[c] = (2 * f3 - 3 * f2 + 1) * b + (f3 - 2 * f2 + f) * m1 + (-2 * f3 + 3 * f2) * e + (f3 - f2) * m2;
    if (c < 3) out[4 + c] = ((6 * f2 - 6 * f) * b + (3 * f2 - 4 * f + 1) * m1 + (-6 * f2 + 6 * f) * e + (3 * f2 - 2 * f) * m2) * g.hz;
  }
  out[3] = wrapAngle(out[3]);
}
