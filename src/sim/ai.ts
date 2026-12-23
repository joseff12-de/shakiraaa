/** Opponent driver. Produces the same InputState a player would; the only liberty is a small top-speed scale. */
import type { InputState } from '../types.ts';
import { T } from './tuning.ts';
import { maxTurn, type Car } from './car.ts';
import { wrapAngle, type RoadPath } from './path.ts';
import type { RacingLine } from './line.ts';

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const rngFrom = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

export class Driver {
  readonly out: InputState = { steer: 0, throttle: 0, brake: 0, drift: false, reset: false, lookBack: false };
  readonly startSkill: number;
  recoveries = 0;
  private readonly bias: number;
  private readonly wobble: number;
  private readonly bold: number;
  private readonly rnd: () => number;
  private readonly path: RoadPath;
  private readonly line: RacingLine;
  private readonly diff: 0 | 1 | 2;
  private avoid = 0; private side = 0;
  private slipUp = 0; private slipSide = 0;
  private skipCorner = 0; private lateRelease = 0; private hold = 0;
  private band = 1;
  private back = 0; private backSteer = 0; private tries = 0; private mark = 0; private markT = 0; private calm = 0;
  private t: number;

  constructor(path: RoadPath, line: RacingLine, diff: 0 | 1 | 2, rnd: () => number) {
    this.path = path; this.line = line; this.diff = diff; this.rnd = rnd;
    this.bias = (rnd() - 0.5) * 0.5; this.wobble = 0.05 + rnd() * 0.09; this.bold = 0.95 + rnd() * 0.07;
    this.t = rnd() * 50; this.startSkill = rnd();
  }

  reset(c: Car): void { this.back = 0; this.tries = 0; this.mark = c.prog; this.markT = 0; this.hold = 0; this.avoid = 0; this.out.drift = false; }

  /** `lead` = player progress − own progress (0 when there is nobody to band to). */
  think(c: Car, cars: readonly Car[], lead: number, dt: number): InputState {
    const { path, line, out, diff } = this;
    this.t += dt;
    out.reset = false;
    const V = Math.hypot(c.vx, c.vz), L = path.length;

    // skill + soft rubber band, drifting over seconds so that it never reads as a cheat
    const band = 1 + T.ai.band * clamp(lead / T.ai.bandDist, -1, 1);
    this.band += (band - this.band) * Math.min(1, dt * 0.5);
    c.speedScale = T.ai.speed[diff] * this.band;

    // --- mistakes
    if (this.slipUp > 0) this.slipUp -= dt;
    else if (this.rnd() < T.ai.mistakes[diff] * dt) { this.slipUp = 0.5 + this.rnd() * 0.5; this.slipSide = (this.rnd() - 0.5) * 0.8; }
    const slip = this.slipUp > 0 ? this.slipSide : 0;

    // --- traffic: every neighbour takes away a lane, the line is squeezed into what is left
    let cLo = -9, cHi = 9, lift = 1, block = 0, passing = false;
    const here = c.lateral, LANE = 0.43;
    for (const o of cars) {
      if (o === c || o.respawn > 0 || o.noCollide > 0) continue;
      let ds = o.s - c.s; if (ds > L / 2) ds -= L; else if (ds < -L / 2) ds += L;
      if (ds < -0.75 || ds > 3.2) continue;
      const gap = o.lateral - here, close = V - Math.hypot(o.vx, o.vz);
      if (Math.abs(ds) < 0.7 && Math.abs(gap) > 0.2) { // alongside
        if (gap > 0) cHi = Math.min(cHi, o.lateral - LANE); else cLo = Math.max(cLo, o.lateral + LANE);
      } else if (ds > 0 && ds < 1 + Math.max(0, close) * 0.9 && Math.abs(gap) < LANE && close > -0.3) {
        const [lo, hi] = line.bounds(o.s);
        const right = hi - o.lateral, left = o.lateral - lo;
        passing = true;
        if (!this.side) this.side = right > 0.38 && (gap < 0 || left < 0.38) ? 1 : left > 0.38 ? -1 : right > left ? 1 : -1;
        if (this.side > 0) cLo = Math.max(cLo, o.lateral + LANE); else cHi = Math.min(cHi, o.lateral - LANE);
        // no ramming: ease off until there is a lane
        const room = ds - 0.66, ttc = room / Math.max(0.05, close);
        if (Math.abs(gap) < 0.33 && close > 0.1) { if (ttc < 0.45) lift = 0; if (ttc < 0.22) block = 0.6; }
      }
    }
    if (!passing) this.side = 0;

    // --- pure pursuit of the line
    const Ld = 0.5 + 0.165 * V, ts = c.s + Ld;
    const [lo, hi] = line.bounds(ts);
    const straight = clamp(1 - Math.abs(line.curvature(ts)) * 1.6, 0.35, 1);
    const base = line.offset(ts) + (this.bias + Math.sin(this.t * 0.7) * this.wobble) * straight + slip;
    const wantAvoid = (cLo <= cHi ? clamp(base, cLo, cHi) : (cLo + cHi) / 2) - base;
    this.avoid += clamp(wantAvoid - this.avoid, -3 * dt, 3 * dt);
    const lat = clamp(base + this.avoid, lo, hi);
    const q = path.at(ts), tx = q.x - q.tz * lat - c.x, tz = q.z + q.tx * lat - c.z;
    const dir = V > 0.8 && c.speed > 0 ? Math.atan2(c.vx, c.vz) : c.yaw;
    const ref = c.drifting ? dir : c.yaw + 0.35 * wrapAngle(dir - c.yaw);
    const al = -wrapAngle(Math.atan2(tx, tz) - ref); // + = target is to the right
    const kap = (2 * Math.sin(clamp(al, -1.57, 1.57))) / Math.max(0.35, Math.hypot(tx, tz));
    const rel = (kap * V) / Math.max(0.05, maxTurn(c.p, V));

    // --- corner ahead: bend angle over the next stretch
    let bend = 0, soon = 0;
    for (let d = 0.2; d < 2.7; d += 0.25) { const k = line.curvature(c.s + d) * 0.25; bend += k; if (d < 1.15) soon += k; }
    const willDrift = this.skipCorner <= 0;
    if (this.skipCorner > 0 && Math.abs(bend) < 0.3) this.skipCorner -= dt;

    // --- speed plan
    let vmax = 99;
    const tight = willDrift ? 1 + c.p.driftIn * 0.88 : 0.93;
    for (let d = 0.1; d < 3.6; d += 0.3) {
      const k = Math.abs(line.curvature(c.s + d));
      if (k < 0.12) continue;
      const vc = Math.max(1.6, ((tight / k - c.p.rBase) / c.p.rSpeed) * T.ai.corner[diff] * this.bold);
      vmax = Math.min(vmax, Math.sqrt(vc * vc + 2 * 6.5 * d));
    }
    let thr = V > vmax ? 0 : 1, brk = V > vmax + 0.35 ? clamp((V - vmax) * 0.8, 0.2, 1) : 0;
    if (Math.abs(al) > 0.75 && V > 2.4) { thr = Math.min(thr, 0.2); if (V > 3.4 && !c.drifting) brk = Math.max(brk, 0.5); }
    if (this.slipUp > 0 && Math.abs(this.slipSide) > 0.3) thr = Math.min(thr, 0.6);

    // --- drift
    if (c.drifting) {
      const d = c.driftDir;
      brk = brk > 0.6 ? brk * 0.5 : 0;
      const rest = soon * d, done = rest < 0.16 || (rest < 0.3 && rel * d < 0.45);
      if (rel * d < 1 - T.driftOut * 1.05) this.hold += dt; else this.hold = Math.max(0, this.hold - dt);
      if ((done && c.driftTime > 0.3) || this.hold > 0.22) {
        this.lateRelease -= dt;
        // wait a moment if the next charge level is a breath away and there is room
        if (this.lateRelease <= 0 && !(c.charge > 0.7 && c.level < 3 && this.hold < 0.2 && rest > 0)) { out.drift = false; this.hold = 0; }
      }
    } else if (out.drift) {
      if (c.hop <= 0) out.drift = false; // the hop did not turn into a slide
    } else if (V > 3 && c.grounded && Math.abs(bend) > 0.72 && Math.abs(soon) > 0.2 && soon * bend > 0 && rel * bend > 0 && Math.abs(rel) > 0.4 && out.steer * bend > 0 && Math.abs(out.steer) > 0.3 && c.contact <= 0) {
      if (this.skipCorner <= 0) {
        if (this.rnd() < T.ai.drift[diff]) { out.drift = true; this.hold = 0; this.lateRelease = this.rnd() < 0.15 * (2 - diff) ? 0.12 : 0; } else this.skipCorner = 0.25;
      }
    }
    let steer: number;
    if (c.drifting) { const r = rel * c.driftDir; steer = clamp(r >= 1 ? (r - 1) / c.p.driftIn : (r - 1) / T.driftOut, -1, 1) * c.driftDir; }
    else if (out.drift) steer = Math.sign(bend) * Math.max(0.6, Math.abs(rel));
    else steer = Math.abs(al) > 1.5 ? Math.sign(al) : clamp(rel * 1.05, -1, 1);
    const rate = 11 * dt;
    out.steer += clamp(clamp(steer, -1, 1) - out.steer, -rate, rate);
    out.throttle = thr * lift; out.brake = Math.max(brk, block);

    // --- recovery: back up with opposite lock, then ask for a respawn
    this.markT += dt;
    if (c.prog - this.mark > 0.3) { this.mark = c.prog; this.markT = 0; this.calm += 0.3; if (this.calm > 3) this.tries = 0; }
    if (this.back > 0) {
      this.back -= dt;
      out.throttle = 0; out.brake = 1; out.drift = false; out.steer = this.backSteer;
      if (this.back <= 0) { this.markT = 0; this.mark = c.prog; }
    } else if (this.markT > 0.8) {
      this.markT = 0; this.mark = c.prog; this.calm = 0; this.recoveries++;
      if (++this.tries > 3) { this.tries = 0; out.reset = true; } else { this.back = 0.45 + 0.15 * this.tries; this.backSteer = -Math.sign(al || 1); }
    }
    return out;
  }
}
