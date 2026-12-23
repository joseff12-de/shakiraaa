/** Internal car state + the arcade handling model (one fixed step). No knowledge of race rules. */
import type { GameEvent, GridSlot, InputState } from '../types.ts';
import { T, type CarParams } from './tuning.ts';
import { wrapAngle } from './path.ts';
import type { World } from './world.ts';

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

export class Car {
  x = 0; y = 0; z = 0; yaw = 0; pitch = 0; roll = 0;
  vx = 0; vy = 0; vz = 0; yawRate = 0;
  steer = 0; throttle = 0; brake = 0;
  grounded = true; onRoad = true; airTime = 0; hop = 0;
  drifting = false; driftDir: -1 | 0 | 1 = 0; charge = 0; level: 0 | 1 | 2 | 3 = 0; driftTime = 0; beta = 0;
  driftHeld = false; wantDrift = false; gripLoss = 0;
  boostT = 0; boostMax = 1; boostK = 0;
  draft = 0; drafting = false; padCool = 0;
  contact = 0;                       // seconds since touching a wall counts down from 0.15
  hitCool = 0; hitCarCool = 0;
  // race bookkeeping
  s = 0; lateral = 0; dist = 0; prog = 0; laps = 0; lapStart = 0; safeS = 0; offCourse = 0;
  rank = 1; finished = false; finishTime = 0; lapTimes: number[] = [];
  wrong = 0; wrongWay = false; respawn = 0; falling = false; noCollide = 0; resetHeld = false;
  stuckT = 0; stuckS = 0;
  guide = 0;                         // extra yaw rate from the steering assist (player only)
  speedScale = 1;                    // AI skill / rubber band
  readonly prev = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  readonly index: number; readonly slot: GridSlot; readonly p: CarParams;
  constructor(index: number, slot: GridSlot, p: CarParams) { this.index = index; this.slot = slot; this.p = p; }

  get speed(): number { return this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw); }
  /** Lateral speed, + = sliding to the car's right. */
  get slip(): number { return -this.vx * Math.cos(this.yaw) + this.vz * Math.sin(this.yaw); }
  save(): void { const p = this.prev; p.x = this.x; p.y = this.y; p.z = this.z; p.yaw = this.yaw; p.pitch = this.pitch; p.roll = this.roll; }

  boost(time: number, k: number): void {
    if (time * k >= this.boostT * this.boostK) { this.boostT = time; this.boostMax = time; this.boostK = k; }
  }
  endDrift(emit: (e: GameEvent) => void, reward: boolean): void {
    if (!this.drifting) return;
    const lv = reward ? this.level : 0;
    this.drifting = false; this.driftDir = 0; this.level = 0; this.charge = 0; this.driftTime = 0; this.gripLoss = T.exitGripTime;
    emit({ type: 'driftEnd', car: this.index, level: lv });
    if (lv) { this.boost(T.driftBoost[lv], 0.8 + lv * 0.0667); emit({ type: 'boost', car: this.index, source: 'drift', level: lv }); }
  }
}

/** Largest path turn rate with normal grip at speed v. */
export const maxTurn = (p: CarParams, v: number): number => v / (p.rBase + p.rSpeed * v);
/** Path turn rate in a drift; `inn` = steer * driftDir. */
export const driftTurn = (p: CarParams, v: number, inn: number): number => maxTurn(p, v) * (1 + (inn > 0 ? p.driftIn : T.driftOut) * inn);

export function driveCar(c: Car, inp: InputState, w: World, dt: number, emit: (e: GameEvent) => void): void {
  const p = c.p;
  const steer = (c.steer = clamp(inp.steer, -1, 1)), thr = (c.throttle = clamp(inp.throttle, 0, 1)), brk = (c.brake = clamp(inp.brake, 0, 1));
  const handling = c.grounded || c.hop > 0;
  let sin = Math.sin(c.yaw), cos = Math.cos(c.yaw);
  let vf = c.vx * sin + c.vz * cos, vr = -c.vx * cos + c.vz * sin;
  let V = Math.hypot(vf, vr);

  // --- boost + top speed
  if (c.boostT > 0) { c.boostT -= dt; if (c.boostT <= 0) c.boostK = 0; }
  if (c.padCool > 0) c.padCool -= dt;
  let vt = p.vmax * c.speedScale * (c.drafting ? 1 + T.draftSpeed : 1);
  if (!c.onRoad) vt *= T.offRoad;
  if (c.drifting) vt *= p.driftSpeed; else vt *= 1 - T.scrub * steer * steer;
  const boosting = c.boostT > 0;
  if (boosting) vt = p.vmax * (1 + (T.boostSpeed - 1) * c.boostK) * (c.onRoad ? 1 : 0.94);

  // --- drift button
  const press = inp.drift && !c.driftHeld;
  c.driftHeld = inp.drift;
  if (press && c.grounded && vf > T.driftMinSpeed) { c.vy = Math.max(c.vy, 0) + T.hop; c.grounded = false; c.hop = 0.3; c.wantDrift = true; }
  if (!inp.drift) c.wantDrift = false;
  if (!c.drifting && c.wantDrift && handling && vf > T.driftMinSpeed && Math.abs(steer) > (c.hop > 0 ? T.driftSteer : 0.35)) {
    c.drifting = true; c.driftDir = steer > 0 ? 1 : -1; c.charge = 0; c.level = 0; c.driftTime = 0;
    c.beta = clamp(wrapAngle(Math.atan2(c.vx, c.vz) - c.yaw) * c.driftDir, -0.3, 0.7);
    emit({ type: 'driftStart', car: c.index });
  }
  if (c.drifting && (!inp.drift || V < T.driftExitSpeed || vf < 0)) c.endDrift(emit, !inp.drift && V >= T.driftExitSpeed);

  // --- longitudinal
  const push = (v: number): number => {
    if (!c.grounded && c.hop <= 0) return v - Math.min(v, 0.25 * dt);
    if (boosting && brk < 0.5) return v < vt ? Math.min(vt, v + T.boostAccel * dt) : v - Math.min(v - vt, T.overspeedBleed * dt);
    if (brk > 0.05) return v - T.brake * brk * dt;
    if (v > vt * Math.max(thr, 0.02)) return v - Math.min(v - vt * thr, (thr > 0.5 ? T.overspeedBleed : T.coast) * dt);
    const f = v / vt;
    return Math.min(vt * thr, v + p.accel * (1 - 0.72 * f * Math.sqrt(f)) * Math.max(0.35, thr) * dt);
  };

  if (c.drifting && handling) {
    // travel direction is steered directly, the body hangs off it at a slip angle
    c.driftTime += dt;
    const inn = steer * c.driftDir, ease = Math.min(1, 0.35 + c.driftTime * 3.2);
    let dir = Math.atan2(c.vx, c.vz);
    const rate = driftTurn(p, V, inn) * ease;
    dir -= c.driftDir * rate * dt;
    V = Math.max(0, push(V));
    const target = T.driftAngle + (inn > 0 ? T.driftAngleIn : T.driftAngleOut) * inn;
    c.beta += (target - c.beta) * Math.min(1, T.driftEase * dt);
    const err = wrapAngle(dir - c.driftDir * c.beta - c.yaw);
    c.yawRate = clamp(-c.driftDir * rate + err * T.driftYaw, -7.5, 7.5);
    c.yaw = wrapAngle(c.yaw + c.yawRate * dt);
    c.vx = Math.sin(dir) * V; c.vz = Math.cos(dir) * V;
    if (c.grounded) {
      c.charge += (p.charge * (1 - T.chargeSteer * 0.5 + T.chargeSteer * clamp(inn, -0.6, 1)) * dt) / T.chargeLevels[Math.min(2, c.level)];
      if (c.level < 3 && c.charge >= 1) { c.level = (c.level + 1) as 1 | 2 | 3; c.charge = c.level === 3 ? 1 : 0; emit({ type: 'driftLevel', car: c.index, level: c.level as 1 | 2 | 3 }); }
      if (c.level === 3) c.charge = 1;
    }
  } else {
    // forward / reverse
    if (vf >= -0.05) {
      if (brk > 0.05 && vf < 0.15 && thr < 0.05) vf = -0.06;
      else vf = Math.max(brk > 0.05 ? -0.06 : 0, push(Math.max(0, vf)));
    } else if (thr > 0.05) vf = Math.min(0.01, vf + T.brake * dt);
    else if (brk > 0.05) vf = Math.max(-T.reverse, vf - T.reverseAccel * brk * dt);
    else vf = Math.min(0, vf + T.coast * 2 * dt);
    // sideways grip: turn the velocity towards the nose, keeping most of the speed
    if (handling) {
      if (c.gripLoss > 0) c.gripLoss -= dt;
      const k = c.gripLoss > 0 ? T.exitGrip + (T.lateralGrip - T.exitGrip) * (1 - c.gripLoss / T.exitGripTime) : T.lateralGrip;
      const nr = vr * Math.exp(-k * dt);
      vf = Math.sign(vf || 1) * Math.sqrt(vf * vf + (vr * vr - nr * nr) * T.lateralKeep);
      vr = nr;
    }
    c.vx = vf * sin - vr * cos; c.vz = vf * cos + vr * sin;
    const av = Math.abs(vf);
    let turn = maxTurn(p, av);
    if (av < 1.2 && (thr > 0.05 || brk > 0.05)) turn = Math.max(turn, T.pivot * (c.contact > 0 ? 1.4 : 0.8)); // toy cars pivot when nudging a wall
    const want = -steer * turn * (vf < -0.04 ? -1 : 1) * (handling ? 1 : 0.35) + c.guide;
    c.yawRate += (want - c.yawRate) * Math.min(1, T.yawResponse * dt * (handling ? 1 : 0.4));
    c.yaw = wrapAngle(c.yaw + c.yawRate * dt);
    c.beta *= 1 - Math.min(1, 6 * dt);
  }

  // --- integrate + ground
  const h0 = w.heightAt(c.x, c.z);
  c.x += c.vx * dt; c.z += c.vz * dt;
  const h1 = w.heightAt(c.x, c.z);
  if (c.hop > 0) c.hop -= dt;
  c.vy -= T.gravity * dt;
  const ny = c.y + c.vy * dt, was = c.grounded;
  if (ny <= h1 || (was && ny - h1 < 0.02 && h1 > -1)) {
    const slope = h0 > -1 && h1 - h0 < 0.05 && h0 - h1 < 0.05 ? (h1 - h0) / dt : 0;
    if (!was) {
      const imp = slope - c.vy;
      if (c.airTime > 0.22 && imp > 0.7) emit({ type: 'land', car: c.index, impulse: imp });
      c.hop = 0;
    }
    c.y = h1; c.vy = slope; c.grounded = true; c.airTime = 0;
  } else {
    if (was && c.hop <= 0 && h1 > -1 && c.y - h1 > 0.08) emit({ type: 'jump', car: c.index });
    c.y = ny; c.grounded = false; c.airTime += dt;
  }

  // --- body attitude. rotation.x = pitch (+ = nose down), rotation.z = roll, order YXZ
  sin = Math.sin(c.yaw); cos = Math.cos(c.yaw);
  let tp: number, tr: number, rate: number;
  if (c.grounded) {
    const a = 0.2, b = 0.13, g = (x: number, z: number) => { const h = w.heightAt(x, z); return h > c.y - 0.12 ? Math.min(h, c.y + 0.12) : Math.max(c.y - 0.12, h); };
    const hf = g(c.x + sin * a, c.z + cos * a), hb = g(c.x - sin * a, c.z - cos * a);
    const hl = g(c.x + cos * b, c.z - sin * b), hr = g(c.x - cos * b, c.z + sin * b);
    tp = Math.atan2(hb - hf, 2 * a); tr = Math.atan2(hl - hr, 2 * b); rate = 22;
  } else if (c.hop > 0) { tp = -0.05; tr = 0; rate = 10; }
  else { tp = clamp(Math.atan2(-c.vy, Math.max(2, V)) * 0.55, -0.35, 0.5); tr = 0; rate = 5; }
  c.pitch += (tp - c.pitch) * Math.min(1, rate * dt); c.roll += (tr - c.roll) * Math.min(1, rate * dt);
}
