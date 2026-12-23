/** Shared contracts. 1 unit (u) = 10 cm. Y up. Car forward = +Z at yaw 0; forward = (sin yaw, cos yaw) in (x,z). */
export type V2 = [number, number];
export type V3 = [number, number, number];
export type L10n = { en: string; ru: string };
export type TrackId = 'workbench' | 'kitchen' | 'study';
export type Mode = 'race' | 'time';
export type Quality = 'low' | 'medium' | 'high';

export interface PropPlacement {
  asset: string;                    // id in public/assets/props/manifest.json
  pos: V3;                          // base-centre position; table top is y=0
  rotY?: number;                    // degrees, applied after rot
  rot?: V3;                         // degrees XYZ (lying tools, open lids)
  scale?: number;
  collider?: 'hull' | 'none';       // default hull (2D convex footprint from the manifest, transformed)
}
/** Knockable small rigid bodies (pawns, dice, sugar, nuts). */
export interface DynamicPlacement { asset: string; pos: V3; rotY?: number; scale?: number; mass?: number }
/** Inclined slab the cars drive over: rises from 0 at the -length/2 end to `height` at +length/2, heading = rotY (deg, same convention as car yaw). Drop-off at the end = jump. */
export interface Ramp { pos: V2; rotY: number; length: number; width: number; height: number; look: 'ruler' | 'book' | 'board' }
export interface BoostPad { pos: V2; rotY: number }
export interface LightDef {
  type: 'spot' | 'sun' | 'area' | 'point';
  pos: V3; target?: V3; color: string; intensity: number; // three.js physical-ish units, decay 2 for spot/point (see CONTRACT.md)
  angle?: number; penumbra?: number;   // spot: half-angle in degrees
  size?: V2;                           // area
  gobo?: 'window' | 'blinds';          // sun/spot: shadow-casting window frame
}
export interface TrackDef {
  id: TrackId; name: L10n; time: string; blurb: L10n; laps: number;
  table: { w: number; d: number; thick: number; surface: string; tile: number }; // surface = folder in public/assets/surfaces
  road: { width: number; points: V2[]; tape: string }; // closed centripetal Catmull-Rom centreline; grid sits just before points[0], heading to points[1]
  props: PropPlacement[]; dynamics: DynamicPlacement[]; ramps: Ramp[]; boosts: BoostPad[];
  /** key = realtime + shadowed (direct part is NOT baked). fills = fully baked, no realtime cost. */
  lights: { key: LightDef; fills: LightDef[]; env: { file: string; intensity: number; rotY: number; background: number } };
  grade: { exposure: number; lift: V3; gain: V3; saturation: number; vignette: number; bloom: number; focusTint?: string };
  music: string;
}

export interface CarSpec {
  id: string; file: string; name: L10n; blurb: L10n;
  stats: { speed: number; accel: number; grip: number; drift: number; weight: number }; // each 0..1
  colors: { id: string; paint: string }[]; // hex, first is default
  unlock: number;                          // medals required (0 = open)
}

/** Produced by the sim, read by gfx/audio/ui. Positions are the ground contact centre of the car. */
export interface CarState {
  index: number; carId: string; color: string; isPlayer: boolean; isGhost: boolean; name: string;
  x: number; y: number; z: number; yaw: number; pitch: number; roll: number; // radians; body orientation from surface/air
  vx: number; vy: number; vz: number;
  speed: number;            // signed forward speed, u/s
  slip: number;             // lateral speed, u/s (signed)
  steer: number; throttle: number; brake: number;
  grounded: boolean; onRoad: boolean;
  drifting: boolean; driftDir: -1 | 0 | 1; driftCharge: number /*0..1 toward next level*/; driftLevel: 0 | 1 | 2 | 3;
  boost: number;            // 0..1 remaining strength
  lap: number;              // 1-based current lap
  s: number;                // distance along the centreline
  progress: number;         // total distance raced (laps*length + s)
  rank: number;             // 1-based
  finished: boolean; finishTime: number; lapTimes: number[];
  wrongWay: boolean; respawn: number; // >0 while being put back (seconds left)
}
export interface DebrisState { asset: string; scale: number; x: number; y: number; z: number; qx: number; qy: number; qz: number; qw: number; awake: boolean }

export type GameEvent =
  | { type: 'countdown'; n: 3 | 2 | 1 | 0 }
  | { type: 'lap'; car: number; lap: number; time: number; best: boolean }
  | { type: 'finalLap'; car: number }
  | { type: 'finish'; car: number; rank: number; time: number }
  | { type: 'hit'; car: number; other: number; x: number; y: number; z: number; nx: number; nz: number; impulse: number } // other = -1 for props
  | { type: 'knock'; car: number; asset: string; x: number; y: number; z: number; impulse: number }
  | { type: 'land'; car: number; impulse: number }
  | { type: 'jump'; car: number }
  | { type: 'driftStart'; car: number } | { type: 'driftLevel'; car: number; level: 1 | 2 | 3 } | { type: 'driftEnd'; car: number; level: 0 | 1 | 2 | 3 }
  | { type: 'boost'; car: number; source: 'drift' | 'pad' | 'start' | 'draft'; level: number }
  | { type: 'fall'; car: number } | { type: 'respawn'; car: number }
  | { type: 'rank'; car: number; from: number; to: number };

export interface InputState { steer: number; throttle: number; brake: number; drift: boolean; reset: boolean; lookBack: boolean }
export interface PathSample { x: number; z: number; tx: number; tz: number; curvature: number }
export interface TrackPath { length: number; width: number; at(s: number): PathSample; nearest(x: number, z: number, hintS?: number): { s: number; lateral: number; dist: number } }

export interface PropInfo { file: string; size: V3; hull: V2[]; tris: number }
export type PropManifest = Record<string, PropInfo>;

export interface GridSlot { carId: string; color: string; isPlayer: boolean; name: string }
export interface GhostData { track: TrackId; carId: string; color: string; name: string; time: number; hz: number; data: Float32Array /* x,y,z,yaw per frame */ }
export interface RaceOptions { mode: Mode; laps: number; grid: GridSlot[]; difficulty: 0 | 1 | 2; ghost?: GhostData | null; seed?: number }
export type RacePhase = 'grid' | 'countdown' | 'running' | 'finished';
export interface Race {
  readonly def: TrackDef; readonly path: TrackPath; readonly mode: Mode; readonly laps: number;
  readonly cars: CarState[];           // index 0 is the player; a ghost (if any) is last
  readonly debris: DebrisState[];
  readonly time: number;               // race clock, seconds (0 until GO)
  readonly phase: RacePhase;
  start(): void;                       // begin the countdown
  step(dt: number, input: InputState): void; // internally fixed-step
  drainEvents(): GameEvent[];
  heightAt(x: number, z: number): number;    // drivable surface height (ramps); -Infinity off the table
  bestGhost(): GhostData | null;       // time mode: best lap of this session
  dispose(): void;
}

export interface Settings { quality: Quality; music: number; sfx: number; /** background blur, 0 = off, 1 = full macro lens */ blur: number; shake: boolean; lang: 'en' | 'ru'; touch: 'auto' | 'on' | 'off' }
export interface SaveData {
  medals: Record<string, 0 | 1 | 2 | 3>;    // track -> best race medal (3 gold)
  best: Record<string, number>;            // track -> best lap time (s)
  ghosts: Record<string, string>;          // track -> encoded GhostData
  car: string; color: string; name: string; difficulty: 0 | 1 | 2; seenHowTo: boolean; settings: Settings;
}
export interface RaceResult { track: TrackId; mode: Mode; rank: number; time: number; bestLap: number; newBest: boolean; medal: 0 | 1 | 2 | 3; unlocked: string[]; standings: { name: string; carId: string; time: number; isPlayer: boolean }[]; beatGhost?: { name: string; delta: number } }
