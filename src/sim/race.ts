/**
 * SMALL HOURS race simulation. 120 Hz fixed step; `cars`/`debris` are interpolated for the current frame.
 *
 * Sign conventions of CarState: right is positive for `steer`, `driftDir`, `slip` and path `lateral`/`curvature`.
 * `pitch` > 0 = nose up, `roll` > 0 = +X (left) side up. Yaw grows to the left (towards +X at yaw 0).
 */
import type {
  CarState, DebrisState, GameEvent, GhostData, InputState, Mode, PropManifest, Race, RaceOptions, RacePhase, TrackDef,
} from '../types.ts';
import { CARS } from '../data/cars.ts';
import { T, carParams } from './tuning.ts';
import { RoadPath, wrapAngle } from './path.ts';
import { World, initPhysics } from './world.ts';
import { RacingLine } from './line.ts';
import { Car, driveCar } from './car.ts';
import { collideCars, collideWalls } from './collide.ts';
import { Driver, rngFrom } from './ai.ts';
import { sampleGhost } from './ghost.ts';

export { encodeGhost, decodeGhost } from './ghost.ts';

const H = 1 / T.hz;
const GHOST_HZ = 10;
const LEAD_IN = 0.9; // seconds between start() and "3"

export interface SimRace extends Race {
  /** Let the AI drive the player's car (playtests, attract mode). */
  autopilot: boolean;
  /** Diagnostics for tests and level design. */
  readonly debug: { line: RacingLine; world: World; recoveries(): number[] };
}

class RaceSim implements SimRace {
  readonly def: TrackDef; readonly path: RoadPath; readonly mode: Mode; readonly laps: number;
  readonly cars: CarState[] = [];
  readonly debris: DebrisState[];
  time = 0;
  phase: RacePhase = 'grid';
  autopilot = false;
  readonly debug: SimRace['debug'];

  private readonly world: World;
  private readonly sim: Car[] = [];
  private readonly drivers: Driver[] = [];
  private readonly order: Car[];
  private readonly rnd: () => number;
  private readonly diff: 0 | 1 | 2;
  private readonly line: RacingLine;
  private events: GameEvent[] = [];
  private acc = 0; private tick = 0;
  private clock = 0; private count = 4;         // countdown
  private pressAt = -1; private pressed = false;
  private overT = -1;
  private readonly ghost: GhostData | null;
  private ghostS = 0;
  private readonly gs: number[] = [0, 0, 0, 0, 0, 0, 0];
  private rec: number[] = [];
  private best: GhostData | null = null;
  private readonly emit = (e: GameEvent): void => { if (this.events.length < 400) this.events.push(e); };

  constructor(def: TrackDef, manifest: PropManifest, o: RaceOptions) {
    this.def = def; this.mode = o.mode; this.laps = Math.max(1, o.laps); this.diff = o.difficulty; this.ghost = o.ghost ?? null;
    this.path = new RoadPath(def.road);
    this.rnd = rngFrom(o.seed ?? 1);
    const world = (this.world = new World(def, manifest, o.grid.length));
    this.debris = world.debris;
    if (world.missing.length) console.warn('[sim] props without collision data:', [...new Set(world.missing)].join(', '));
    const line = (this.line = new RacingLine(this.path, world, def, true)), pure = new RacingLine(this.path, world, def, false);

    // grid: two staggered columns behind points[0]; the player starts towards the back
    const n = o.grid.length, seats = o.grid.map((_, i) => i);
    if (n > 1) { seats.shift(); seats.splice(Math.min(n - 1, [3, 4, 5][o.difficulty]), 0, 0); }
    const place: number[] = []; seats.forEach((car, pos) => { place[car] = pos; });
    o.grid.forEach((slot, i) => {
      const c = new Car(i, slot, carParams(CARS.find((k) => k.id === slot.carId)));
      const pos = place[i], back = 0.5 + pos * 0.44, p = this.path.at(-back), [lo, hi] = line.bounds(-back);
      const lat = n === 1 ? 0 : Math.max(lo, Math.min(hi, (pos % 2 ? 1 : -1) * Math.min(0.42, this.path.width / 2 - 0.3)));
      c.x = p.x - p.tz * lat; c.z = p.z + p.tx * lat; c.yaw = Math.atan2(p.tx, p.tz); c.y = Math.max(0, world.heightAt(c.x, c.z));
      c.s = this.path.length - back; c.prog = -back; c.safeS = c.s; c.lateral = lat; c.rank = pos + 1; c.driftHeld = true;
      c.save();
      this.sim.push(c);
      this.drivers.push(new Driver(this.path, this.rnd() < 0.65 || i === 0 ? line : pure, i === 0 ? 1 : o.difficulty, rngFrom(((o.seed ?? 1) * 977 + i * 7919) | 0)));
      this.cars.push({
        index: i, carId: slot.carId, color: slot.color, isPlayer: slot.isPlayer, isGhost: false, name: slot.name,
        x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, vx: 0, vy: 0, vz: 0, speed: 0, slip: 0, steer: 0, throttle: 0, brake: 0,
        grounded: true, onRoad: true, drifting: false, driftDir: 0, driftCharge: 0, driftLevel: 0, boost: 0,
        lap: 1, s: 0, progress: 0, rank: 1, finished: false, finishTime: 0, lapTimes: c.lapTimes, wrongWay: false, respawn: 0,
      });
    });
    this.order = seats.map((i) => this.sim[i]);
    if (this.ghost) this.cars.push({ ...this.cars[0], index: this.cars.length, carId: this.ghost.carId, color: this.ghost.color, name: this.ghost.name, isPlayer: false, isGhost: true, lapTimes: [this.ghost.time] });
    this.debug = { line, world, recoveries: () => this.drivers.map((d) => d.recoveries) };
    this.publish(1);
  }

  start(): void { if (this.phase === 'grid') { this.phase = 'countdown'; this.clock = -LEAD_IN; } }
  drainEvents(): GameEvent[] { const e = this.events; this.events = []; return e; }
  heightAt(x: number, z: number): number { return this.world.heightAt(x, z); }
  bestGhost(): GhostData | null { return this.best; }
  dispose(): void { this.world.dispose(); }

  step(dt: number, input: InputState): void {
    this.acc += Math.max(0, Math.min(dt, 0.1));
    while (this.acc >= H - 1e-9) { this.acc -= H; this.fixed(input); }
    this.publish(Math.max(0, Math.min(1, this.acc / H)));
  }

  // -------------------------------------------------------------------------------------------- fixed step
  private fixed(input: InputState): void {
    for (const c of this.sim) c.save();
    if (this.phase === 'grid' || this.phase === 'countdown') this.countdown(input);
    else {
      this.time += H;
      this.drive(input);
      this.track();
      this.rank();
      if (this.overT > 0 && (this.overT -= H) <= 0) this.close();
    }
    if (++this.tick % 2 === 0) {
      this.world.stepDebris(this.sim.map((c) => ({ x: c.x, y: c.y, z: c.z, yaw: c.yaw, pitch: c.pitch, vx: c.vx, vz: c.vz, solid: !c.falling && c.respawn <= 0 })),
        (car, asset, x, y, z, impulse, mass) => {
          const c = this.sim[car], f = 1 - Math.min(0.14, mass * 0.16);
          c.vx *= f; c.vz *= f;
          this.emit({ type: 'knock', car, asset, x, y, z, impulse });
        });
    }
  }

  private countdown(input: InputState): void {
    const down = this.autopilot ? false : input.throttle > 0.3 || input.drift;
    if (this.phase === 'countdown') {
      this.clock += H;
      const n = 3 - Math.floor(this.clock);     // 3 at 0 s, 2 at 1 s, 1 at 2 s, GO at 3 s
      if (this.clock >= 0 && n < this.count) {
        this.count = n;
        this.emit({ type: 'countdown', n: n as 3 | 2 | 1 | 0 });
        if (n === 0) { this.launch(input); return; }
      }
      if (down && !this.pressed) this.pressAt = this.clock;
    }
    this.pressed = down;
    this.sim.forEach((c, i) => {
      if (i === 0 && !this.autopilot) { c.throttle = input.throttle; c.steer = input.steer; c.brake = input.brake; }
      else c.throttle = this.phase === 'countdown' && Math.sin(this.clock * (5 + i) + i * 2) > 0.25 ? 0.8 : 0;
    });
  }

  private launch(input: InputState): void {
    this.phase = 'running'; this.time = 0;
    this.sim.forEach((c, i) => {
      let level = 0;
      if (i === 0 && !this.autopilot) {
        const d = this.pressAt - 2; // seconds after "1"
        if (input.throttle > 0.3 && this.pressed && d > 0.02) level = Math.abs(d - 0.5) < 0.24 ? 2 : 1;
      } else if (this.drivers[i].startSkill < T.ai.start[i === 0 ? 1 : this.diff]) level = this.drivers[i].startSkill < 0.2 ? 2 : 1;
      if (level) { c.boost(level === 2 ? T.startPerfect : T.startGood, level === 2 ? 1 : 0.85); this.emit({ type: 'boost', car: i, source: 'start', level }); }
      c.safeS = 0; c.stuckS = c.prog;
      this.drivers[i].reset(c);
    });
  }

  private drive(input: InputState): void {
    const { sim, world, emit } = this, me = sim[0];
    for (const c of sim) {
      for (const k of ['hitCool', 'hitCarCool', 'contact', 'noCollide'] as const) if (c[k] > 0) c[k] -= H;
      if (c.respawn > 0) { this.restore(c); continue; }
      const ai = c !== me || this.autopilot || c.finished;
      let inp: InputState;
      if (ai) {
        const lead = c === me || me.finished || this.mode === 'time' ? 0 : me.prog - c.prog;
        inp = this.drivers[c.index].think(c, sim, lead, H);
        if (c === me) c.speedScale = c.finished ? 0.9 : 1;
        if (inp.reset) { this.sendBack(c, false); continue; }
      } else {
        inp = input; c.speedScale = 1;
        const tap = input.reset && !c.resetHeld; c.resetHeld = input.reset;
        // throttle pinned, going nowhere: help out
        if (Math.abs(c.prog - c.stuckS) > 0.35 || input.throttle < 0.5 || Math.hypot(c.vx, c.vz) > 1.5) { c.stuckS = c.prog; c.stuckT = 0; } else c.stuckT += H;
        if (tap || c.stuckT > 3) { this.sendBack(c, false); continue; }
        this.assist(c, input);
      }
      c.onRoad = c.dist < this.path.width / 2 + 0.08;
      driveCar(c, inp, world, H, emit);
      collideWalls(c, world, H, emit);
      this.gadgets(c);
      if (!c.grounded && c.y < 0.03 && (Math.abs(c.x) > world.hw || Math.abs(c.z) > world.hd)) this.sendBack(c, true);
    }
    for (let i = 0; i < sim.length; i++) for (let j = i + 1; j < sim.length; j++) {
      const a = sim[i], b = sim[j];
      if (a.respawn > 0 || b.respawn > 0 || a.noCollide > 0 || b.noCollide > 0) continue;
      collideCars(a, b, emit);
    }
  }

  /** Steering assist: never fights the player, only fills in when the input agrees with the road or is neutral. */
  private assist(c: Car, input: InputState): void {
    c.guide = 0;
    const V = c.speed;
    if (V < 1.2 || !c.grounded || c.drifting || input.brake > 0.1 || c.dist > this.path.width / 2 + 0.25) return;
    const p = this.path.at(c.s + 0.12 * V), err = wrapAngle(Math.atan2(p.tx, p.tz) - c.yaw);
    if (Math.abs(err) > 0.75) return;
    if (input.steer * p.curvature > -0.02) c.guide -= p.curvature * V * T.assistBend;
    if (Math.abs(input.steer) < 0.15) c.guide += Math.max(-0.6, Math.min(0.6, err * T.assistAlign));
  }

  /** Boost pads and slipstream. */
  private gadgets(c: Car): void {
    if (c.grounded && c.padCool <= 0) for (const b of this.def.boosts) {
      const a = (b.rotY * Math.PI) / 180, dx = c.x - b.pos[0], dz = c.z - b.pos[1];
      const u = dx * Math.sin(a) + dz * Math.cos(a), v = dx * Math.cos(a) - dz * Math.sin(a);
      if (Math.abs(u) < T.padHalf[1] && Math.abs(v) < T.padHalf[0] && c.speed > 0.5) {
        c.boost(T.padTime, 1); c.padCool = 0.9;
        this.emit({ type: 'boost', car: c.index, source: 'pad', level: 2 });
        break;
      }
    }
    c.drafting = false;
    const V = c.speed, s = Math.sin(c.yaw), k = Math.cos(c.yaw);
    if (V > 3.6) for (const o of this.sim) {
      if (o === c || o.respawn > 0) continue;
      const dx = o.x - c.x, dz = o.z - c.z, u = dx * s + dz * k;
      if (u < T.draftNear || u > T.draftFar || Math.abs(dx * k - dz * s) > T.draftHalf || o.speed < 3.3 || Math.cos(o.yaw - c.yaw) < 0.88) continue;
      c.drafting = true; break;
    }
    if (c.drafting && c.boostT <= 0) {
      c.draft += H;
      if (c.draft >= T.draftTime) { c.draft = -1.5; c.boost(T.draftBoost, 0.62); this.emit({ type: 'boost', car: c.index, source: 'draft', level: 1 }); }
    } else if (c.draft > 0) c.draft = Math.max(0, c.draft - H * 1.5); else if (c.draft < 0) c.draft = Math.min(0, c.draft + H);
  }

  // -------------------------------------------------------------------------------------------- respawn
  private sendBack(c: Car, fell: boolean): void {
    c.endDrift(this.emit, false);
    c.falling = fell; c.boostT = 0; c.boostK = 0; c.wantDrift = false; c.steer = 0; c.throttle = 0; c.brake = 0;
    c.respawn = T.dropTime + (fell ? T.fallTime : 0);
    if (fell) this.emit({ type: 'fall', car: c.index }); else this.putBack(c);
  }

  private putBack(c: Car): void {
    const { path, world, line } = this;
    let s = c.safeS;
    for (let i = 0; i < 24; i++) {            // never on a ramp or right in front of one
      let flat = true;
      for (let d = -0.4; d <= 0.6; d += 0.2) { const p = path.at(s + d); if (world.heightAt(p.x, p.z) > 0.01) flat = false; }
      if (flat) break;
      s -= 0.4;
    }
    const [lo, hi] = line.bounds(s), lat = Math.max(lo, Math.min(hi, 0)), p = path.at(s);
    c.falling = false;
    c.x = p.x - p.tz * lat; c.z = p.z + p.tx * lat; c.y = T.dropHeight; c.yaw = Math.atan2(p.tx, p.tz);
    c.pitch = c.roll = c.yawRate = c.vx = c.vy = c.vz = 0;
    let ds = ((s % path.length) + path.length) % path.length - c.s;
    if (ds > path.length / 2) ds -= path.length; else if (ds < -path.length / 2) ds += path.length;
    c.prog += ds; c.s = ((s % path.length) + path.length) % path.length; c.lateral = lat; c.dist = Math.abs(lat);
    c.offCourse = 0; c.wrong = 0; c.stuckT = 0; c.stuckS = c.prog; c.noCollide = T.dropTime + T.ghostTime; c.grounded = false; c.hop = 0; c.draft = 0;
    c.save();
    this.drivers[c.index].reset(c);
    this.emit({ type: 'respawn', car: c.index });
  }

  private restore(c: Car): void {
    c.respawn -= H;
    if (c.falling) {
      c.vy -= 24 * H; c.vx *= 1 - 0.8 * H; c.vz *= 1 - 0.8 * H;
      c.x += c.vx * H; c.y += c.vy * H; c.z += c.vz * H;
      c.pitch += Math.min(3.4, 0.6 + Math.hypot(c.vx, c.vz) * 0.6) * H; c.yaw = wrapAngle(c.yaw + c.yawRate * 0.4 * H);
      if (c.respawn <= T.dropTime) this.putBack(c);
      return;
    }
    // set down by an invisible hand
    const f = Math.max(0, c.respawn / T.dropTime);
    c.y = T.dropHeight * f * f; c.grounded = f <= 0;
    if (c.respawn <= 0) { c.respawn = 0; c.y = 0; c.grounded = true; c.vy = 0; c.airTime = 0; c.driftHeld = true; }
  }

  // -------------------------------------------------------------------------------------------- race logic
  private track(): void {
    const { path, sim } = this, L = path.length;
    for (const c of sim) {
      if (c.respawn > 0) continue;
      const q = path.nearest(c.x, c.z, c.s);
      let ds = q.s - c.s; if (ds > L / 2) ds -= L; else if (ds < -L / 2) ds += L;
      c.s = q.s; c.lateral = q.lateral; c.dist = q.dist; c.prog += ds;
      const p = path.at(c.s), V = Math.hypot(c.vx, c.vz);
      const along = c.vx * p.tx + c.vz * p.tz, face = Math.sin(c.yaw) * p.tx + Math.cos(c.yaw) * p.tz;
      if (c.grounded && q.dist < path.width / 2 && face > 0) c.safeS = c.s;
      // wrong way, with some patience
      const bad = face < -0.35 && along < 0.2;
      c.wrong = bad ? Math.min(1, c.wrong + H * (V > 0.8 ? 1.4 : 0.5)) : Math.max(0, c.wrong - H * 4);
      c.wrongWay = c.wrongWay ? c.wrong > 0.2 : c.wrong >= 1;
      // on a different piece of road than the progress says: that shortcut does not count
      if (q.dist > path.width / 2 + 0.3 && this.tick % 12 === 0) {
        const g = path.nearest(c.x, c.z);
        let gd = Math.abs(g.s - c.s); gd = Math.min(gd, L - gd);
        if (gd > 6 && g.dist < path.width / 2 && g.dist < q.dist - 0.4) c.offCourse += 12 * H;
        else if (q.dist > path.width / 2 + 1.4) c.offCourse += 5 * H; // lost somewhere in the middle of the table
        if (c.offCourse > 1.6) { this.sendBack(c, false); continue; }
      } else if (q.dist <= path.width / 2 + 0.3) c.offCourse = 0;
      if (c === sim[0] && this.mode === 'time' && !c.finished) this.record(c, false);
      if (c.prog >= (c.laps + 1) * L) this.lapDone(c, this.time - Math.min(H, (c.prog - (c.laps + 1) * L) / Math.max(0.5, V)));
    }
  }

  private lapDone(c: Car, at: number): void {
    c.laps++;
    if (c.finished) return;
    const t = at - c.lapStart, best = c.lapTimes.every((x) => t < x);
    c.lapTimes.push(t);
    if (c === this.sim[0] && this.mode === 'time') {
      this.record(c, true);
      if (best) this.best = { track: this.def.id, carId: c.slot.carId, color: c.slot.color, name: c.slot.name, time: t, hz: GHOST_HZ, data: new Float32Array(this.rec) };
      this.rec = [];
    }
    c.lapStart = at;
    this.emit({ type: 'lap', car: c.index, lap: c.laps, time: t, best });
    if (c.laps >= this.laps) {
      c.finished = true; c.finishTime = at;
      this.rank();
      this.emit({ type: 'finish', car: c.index, rank: c.rank, time: at });
      if (c === this.sim[0]) { this.estimate(); this.overT = 1.5; this.drivers[0].reset(c); }
    } else if (c.laps === this.laps - 1 && this.mode === 'race') this.emit({ type: 'finalLap', car: c.index });
  }

  /** Results screen may open at any moment after the player's finish: give everybody a plausible time. */
  private estimate(): void {
    let last = 0;
    for (const c of this.order) {
      if (!c.finished) {
        const v = Math.max(3.6, Math.min(5.6, c.prog / Math.max(1, this.time)));
        c.finishTime = Math.max(last + 0.04, this.time + (this.laps * this.path.length - c.prog) / v);
      }
      last = c.finishTime;
    }
  }
  private close(): void { this.phase = 'finished'; this.estimate(); for (const c of this.order) c.finished = true; }

  private record(c: Car, end: boolean): void {
    const r = this.rec, t = this.time - c.lapStart, p = c.prev;
    while ((r.length / 4) / GHOST_HZ <= t || end) {
      const f = Math.max(0, Math.min(1, 1 - (t - r.length / 4 / GHOST_HZ) / H));
      r.push(p.x + (c.x - p.x) * f, Math.max(-0.5, p.y + (c.y - p.y) * f), p.z + (c.z - p.z) * f, wrapAngle(p.yaw + wrapAngle(c.yaw - p.yaw) * f));
      if (end) break;
    }
  }

  /** Bubble pass with hysteresis: side-by-side cars do not flicker. */
  private rank(): void {
    if (this.phase === 'finished') return;
    const o = this.order;
    for (let i = 1; i < o.length; i++) for (let j = i; j > 0; j--) {
      const a = o[j - 1], b = o[j];
      const ahead = b.finished ? !a.finished || b.finishTime < a.finishTime : !a.finished && b.prog > a.prog + 0.12;
      if (!ahead) break;
      o[j - 1] = b; o[j] = a;
    }
    o.forEach((c, i) => {
      if (c.rank === i + 1) return;
      const from = c.rank; c.rank = i + 1;
      if (this.time > 0.5) this.emit({ type: 'rank', car: c.index, from, to: c.rank });
    });
  }

  // -------------------------------------------------------------------------------------------- output
  private publish(f: number): void {
    const mix = (a: number, b: number) => a + (b - a) * f;
    this.sim.forEach((c, i) => {
      const o = this.cars[i], p = c.prev;
      o.x = mix(p.x, c.x); o.y = mix(p.y, c.y); o.z = mix(p.z, c.z);
      o.yaw = wrapAngle(p.yaw + wrapAngle(c.yaw - p.yaw) * f); o.pitch = -mix(p.pitch, c.pitch); o.roll = mix(p.roll, c.roll);
      o.vx = c.vx; o.vy = c.grounded && c.hop <= 0 ? 0 : c.vy; o.vz = c.vz; o.speed = c.speed; o.slip = c.slip;
      o.steer = c.steer; o.throttle = c.throttle; o.brake = c.brake; o.grounded = c.grounded; o.onRoad = c.onRoad;
      o.drifting = c.drifting; o.driftDir = c.driftDir; o.driftCharge = c.charge; o.driftLevel = c.level;
      o.boost = c.boostT > 0 ? c.boostK * Math.min(1, c.boostT / Math.min(0.5, c.boostMax)) : 0;
      o.lap = Math.min(this.laps, c.laps + 1); o.s = c.s; o.progress = c.prog; o.rank = c.rank;
      o.finished = c.finished; o.finishTime = c.finishTime; o.wrongWay = c.wrongWay && !c.finished; o.respawn = c.respawn;
    });
    this.world.interpolate(Math.max(0, Math.min(1, ((this.tick % 2) + f) / 2)));
    if (this.ghost) this.playGhost(f);
  }

  private playGhost(f: number): void {
    const g = this.ghost!, o = this.cars[this.cars.length - 1], me = this.sim[0], G = this.gs;
    const t = this.phase === 'running' || this.phase === 'finished' ? Math.max(0, this.time - H + f * H - me.lapStart) : 0;
    const lt = t % g.time;
    sampleGhost(g, lt, G);
    if (!this.time) G[4] = G[5] = G[6] = 0;
    o.x = G[0]; o.y = G[1]; o.z = G[2]; o.yaw = G[3]; o.vx = G[4]; o.vy = G[5]; o.vz = G[6];
    const s = Math.sin(o.yaw), k = Math.cos(o.yaw);
    o.speed = o.vx * s + o.vz * k; o.slip = -o.vx * k + o.vz * s;
    o.drifting = Math.abs(o.slip) > 1.3 && o.speed > 2; o.driftDir = o.drifting ? (o.slip > 0 ? -1 : 1) : 0;
    o.grounded = o.y - Math.max(0, this.world.heightAt(o.x, o.z)) < 0.03; o.throttle = o.speed > 1 ? 1 : 0;
    this.ghostS = this.path.nearest(o.x, o.z, lt < 0.3 ? undefined : this.ghostS).s;
    o.s = this.ghostS; o.lap = Math.min(this.laps, me.laps + 1); o.progress = me.laps * this.path.length + o.s; o.rank = 0;
    o.finished = false; o.finishTime = g.time;
  }
}

export async function createRace(def: TrackDef, manifest: PropManifest, opts: RaceOptions): Promise<SimRace> {
  await initPhysics();
  return new RaceSim(def, manifest, opts);
}
