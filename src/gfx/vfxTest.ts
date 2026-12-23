/**
 * Look-dev for cars.ts / vfx.ts: the real Stage with a scripted Race (no physics), stepped deterministically.
 * vfx-test.html?track=workbench&q=high&s=drift  (live)   or   &manual: __run(scene, seconds, cam?) then a screenshot.
 */
import * as THREE from 'three';
import type { CarState, GameEvent, PropManifest, Quality, Race, TrackDef, TrackId } from '../types';
import { createPath } from '../sim/path';
import { CarViews } from './cars';
import { Stage } from './stage';
import { Vfx } from './vfx';

const P = new URLSearchParams(location.search), DT = 1 / 60;
type Scene = 'drift1' | 'drift2' | 'drift3' | 'boost' | 'pad' | 'brake' | 'hit' | 'land' | 'finish' | 'respawn' | 'ghost' | 'cruise';
type Cam = { back?: number; up?: number; side?: number; ahead?: number; fov?: number; abs?: number[] };

const car = (index: number, carId: string, color: string, ghost = false): CarState => ({
  index, carId, color, isPlayer: index === 0, isGhost: ghost, name: 'T' + index, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, vx: 0, vy: 0, vz: 0, speed: 0, slip: 0, steer: 0, throttle: 1, brake: 0,
  grounded: true, onRoad: true, drifting: false, driftDir: 0, driftCharge: 0, driftLevel: 0, boost: 0, lap: 1, s: 0, progress: 0, rank: 1, finished: false, finishTime: 0, lapTimes: [], wrongWay: false, respawn: 0,
});

async function run() {
  const id = (P.get('track') ?? 'workbench') as TrackId, mods = import.meta.glob('../data/tracks/*.json', { eager: true, import: 'default' }) as Record<string, TrackDef>;
  const def = mods[`../data/tracks/${id}.json`], manifest = (await (await fetch('./assets/props/manifest.json')).json()) as PropManifest;
  const stage = new Stage(document.querySelector('canvas')!, (P.get('q') ?? 'high') as Quality);
  await stage.loadTrack(def, manifest);
  const path = createPath(def), ids = (P.get('cars') ?? 'heirloom,loaf,loaf').split(',');
  const list = [car(0, ids[0], '#b3201c'), car(1, ids[1 % ids.length], '#d8a21b'), car(2, ids[2 % ids.length], '#6fa0b8', true)];
  let events: GameEvent[] = [];
  const race = {
    def, path, mode: 'race', laps: 3, cars: list, debris: def.dynamics.map((d) => ({ asset: d.asset, scale: d.scale ?? 1, x: d.pos[0], y: d.pos[1], z: d.pos[2], qx: 0, qy: 0, qz: 0, qw: 1, awake: false })),
    time: 0, phase: 'running', start() {}, step() {}, drainEvents: () => { const e = events; events = []; return e; }, heightAt: () => 0, bestGhost: () => null, dispose() {},
  } as unknown as Race;
  const cars = new CarViews(stage), vfx = new Vfx(stage);
  await cars.preload([...new Set(ids)]);
  let scene: Scene = 'cruise', t = 0, s0 = 3, cam: Cam = {};
  const focus = new THREE.Vector3();

  const onPath = (c: CarState, s: number, lat: number, v: number) => { const a = path.at(s); c.x = a.x - a.tz * lat; c.z = a.z + a.tx * lat; c.yaw = Math.atan2(a.tx, a.tz); c.vx = a.tx * v; c.vz = a.tz * v; c.speed = v; c.s = s; };
  const pose = () => {
    const c = list[0], d = list[1], g = list[2]; Object.assign(c, { drifting: false, driftDir: 0, driftLevel: 0, boost: 0, brake: 0, steer: 0, slip: 0, y: 0, vy: 0, grounded: true, respawn: 0, throttle: 1 });
    onPath(d, s0 + t * 4 - 1.3, -0.45, 4); onPath(g, s0 + t * 4 + (scene === 'ghost' ? 0.75 : -2.6), scene === 'ghost' ? 0.36 : -0.4, 4); g.y = 0;
    const once = (at: number, e: GameEvent) => { if (t >= at && t - DT < at) events.push(e); };
    if (scene.startsWith('drift')) { // slide sideways along the real bend
      const v = 4.6; onPath(c, s0 + t * v, 0, v); const k = path.at(s0 + t * v + 0.5).curvature, dir = (Number(P.get('dir')) || (k >= 0 ? 1 : -1)) as 1 | -1;
      const beta = 0.55 * Math.min(1, t * 4); c.yaw -= dir * beta; c.speed = v * Math.cos(beta); c.slip = -dir * v * Math.sin(beta); c.drifting = t > 0.05; c.driftDir = dir; c.steer = dir * 0.4; c.driftLevel = t < 0.35 ? 0 : (Number(scene[5]) as 1 | 2 | 3);
      if (c.driftLevel) once(0.35, { type: 'driftLevel', car: 0, level: c.driftLevel });
    } else if (scene === 'boost' || scene === 'pad') { onPath(c, s0 + t * 6.6, 0, 6.6); c.boost = t > 0.4 ? Math.max(0, 1 - (t - 0.4) * 0.35) : 0; once(0.4, { type: 'boost', car: 0, source: scene === 'pad' ? 'pad' : 'drift', level: 2 }); }
    else if (scene === 'brake') { const v = Math.max(0, 5.2 - Math.max(0, t - 0.2) * 7); onPath(c, s0 + (t < 0.2 ? t * 5.2 : 1.04 + 5.2 * (t - 0.2) - 3.5 * Math.min(t - 0.2, 0.743) ** 2 - (t > 0.943 ? 5.2 * (t - 0.943) : 0)), 0, v); c.brake = t > 0.2 ? 1 : 0; c.throttle = 0; }
    else if (scene === 'hit') { const v = 4.4; onPath(c, s0 + t * v, 0.05, v); onPath(d, s0 + t * v + 0.05, -0.27 - Math.abs(t - 0.4) * 0.5, v); if (t >= 0.4 && t - DT < 0.4) { const mx = (c.x + d.x) / 2, mz = (c.z + d.z) / 2, l = Math.hypot(c.x - d.x, c.z - d.z); events.push({ type: 'hit', car: 0, other: 1, x: mx, y: 0.06, z: mz, nx: (c.x - d.x) / l, nz: (c.z - d.z) / l, impulse: 3.2 }); } }
    else if (scene === 'land') { onPath(c, s0 + t * 4, 0, 4); const T = 0.45; if (t < T) { c.grounded = false; c.y = 6.5 * t * (T - t); c.vy = 6.5 * (T - 2 * t); } once(T, { type: 'land', car: 0, impulse: 3 }); }
    else if (scene === 'finish') { onPath(c, -1.5 + t * 4, 0, 4); once(0.35, { type: 'finish', car: 0, rank: 1, time: 60 }); }
    else if (scene === 'respawn') { onPath(c, s0, 0, 0); c.respawn = Math.max(0, 0.65 - t); const f = c.respawn / 0.65; c.y = 0.4 * f * f; c.grounded = f <= 0; }
    else onPath(c, s0 + t * 4, 0, 4);
  };
  const place = () => {
    const c = list[0], C = stage.camera, travel = Math.atan2(c.vx, c.vz), y = Math.hypot(c.vx, c.vz) > 0.1 ? travel : c.yaw, fx = Math.sin(y), fz = Math.cos(y), b = cam.back ?? 1.75, sd = cam.side ?? 0;
    if (cam.abs) { C.position.set(cam.abs[0], cam.abs[1], cam.abs[2]); C.lookAt(cam.abs[3], cam.abs[4], cam.abs[5]); focus.set(cam.abs[3], cam.abs[4], cam.abs[5]); }
    else { C.position.set(c.x - fx * b + fz * sd, (cam.up ?? 0.72), c.z - fz * b - fx * sd); C.lookAt(c.x + fx * (cam.ahead ?? 0.5), 0.12, c.z + fz * (cam.ahead ?? 0.5)); focus.set(c.x, 0.1, c.z); }
    C.fov = cam.fov ?? 42; C.updateProjectionMatrix(); C.updateMatrixWorld(); stage.setFocus(focus, 1);
  };
  const step = () => { pose(); for (const e of race.drainEvents()) { cars.onEvent(e, race); vfx.onEvent(e, race); } cars.update(race, DT); vfx.update(race, DT); place(); stage.fx.boost = list[0].boost; t += DT; };
  const begin = (s: Scene, k: Cam = {}, at = 3) => { scene = s; t = 0; s0 = at; cam = k; cars.clear(); vfx.clear(); cars.setRace(race); vfx.setRace(race); };
  const w = window as unknown as Record<string, unknown>;
  w.__run = (s: Scene, seconds: number, k: Cam, at: number) => { begin(s, k, at); for (let i = 0; i < Math.round(seconds * 60); i++) step(); for (let i = 0; i < 3; i++) stage.render(1 / 60); return stage.renderer.info.render.calls; };
  w.__more = (seconds: number, k?: Cam) => { if (k) cam = k; for (let i = 0; i < Math.round(seconds * 60); i++) step(); for (let i = 0; i < 3; i++) stage.render(1 / 60); };
  w.__bench = () => { const a = performance.now(); for (let i = 0; i < 600; i++) { if (t > 4) t = 0; step(); } return (performance.now() - a) / 600; };
  w.__game = { stage, cars, vfx, race };
  if (!P.has('manual')) { begin((P.get('s') ?? 'drift2') as Scene); const loop = () => { requestAnimationFrame(loop); if (t > 5) begin(scene); step(); stage.render(DT); }; loop(); }
  w.__ready = true;
}
run().catch((e) => { (window as unknown as Record<string, unknown>).__error = String((e as Error).stack ?? e); console.error(e); });
