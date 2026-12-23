/** Every gameplay number lives here. Units: u (10 cm), seconds, radians. */
import type { CarSpec } from '../types.ts';

export const T = {
  hz: 120,
  gravity: 13,
  // --- car body: two circles
  radius: 0.15, axle: 0.16, carHeight: 0.26, stepUp: 0.07,
  // --- longitudinal
  topSpeed: 4.8, speedSpread: 0.055,          // ± around topSpeed over stats.speed 0..1
  accel: [6.0, 8.2] as const,                 // stats.accel 0..1
  coast: 2.2, brake: 11.5, reverse: 1.9, reverseAccel: 6,
  overspeedBleed: 5, offRoad: 0.88,
  // --- steering: minimum radius R(v) = rBase + rSpeed * v, scaled by grip
  rBase: 0.47, rSpeed: 0.265, gripR: [1.1, 0.9] as const,
  yawResponse: 16, lateralGrip: 12, lateralKeep: 0.9, pivot: 1.5,
  scrub: 0.1,                                 // top speed lost at full lock without a drift
  // quiet help for the human driver on the road: follow part of the bend, settle straight when hands are off
  assistBend: 0.3, assistAlign: 1.5,
  // --- drift
  driftMinSpeed: 2.1, driftExitSpeed: 1.7, driftSteer: 0.22, hop: 1.15,
  driftIn: [0.52, 0.72] as const,             // extra path turn rate at full steer-in, by stats.drift
  driftOut: 0.62,                             // path turn rate removed at full counter-steer
  driftAngle: 0.44, driftAngleIn: 0.2, driftAngleOut: 0.14, driftYaw: 9, driftEase: 7,
  driftSpeed: [0.955, 0.985] as const,
  chargeRate: [0.86, 1.14] as const, chargeSteer: 0.45,
  chargeLevels: [0.4, 0.5, 0.75] as const,  // seconds-ish needed for level 1, 2, 3
  driftBoost: [0, 0.45, 0.8, 1.3] as const,
  exitGrip: 5, exitGripTime: 0.28,
  // --- boosts
  boostSpeed: 1.37, boostAccel: 17, padTime: 0.7, padHalf: [0.5, 0.42] as const,
  startPerfect: 1.1, startGood: 0.5,
  draftNear: 0.55, draftFar: 3.2, draftHalf: 0.34, draftTime: 1.0, draftBoost: 0.6, draftSpeed: 0.03,
  // --- collisions
  wallBounce: 0.28, wallFriction: 0.12, wallAlign: 5.5, driftBreak: 2.0,
  carBounce: 0.4, mass: [0.8, 1.3] as const,
  // --- falling / respawn
  fallTime: 0.9, dropTime: 0.65, dropHeight: 0.4, ghostTime: 1.3,
  // --- AI, by difficulty 0..2
  ai: {
    speed: [0.915, 0.965, 1.0] as const,
    corner: [0.88, 0.95, 1.0] as const,
    drift: [0.4, 0.8, 1.0] as const,
    mistakes: [1 / 9, 1 / 16, 1 / 30] as const, // per second
    start: [0.25, 0.55, 0.8] as const,
    band: 0.06, bandDist: 14,
  },
};

export interface CarParams {
  vmax: number; accel: number; rBase: number; rSpeed: number; driftIn: number; driftSpeed: number; charge: number; mass: number;
}
const mix = (r: readonly [number, number], f: number) => r[0] + (r[1] - r[0]) * f;

export function carParams(spec: CarSpec | undefined): CarParams {
  const st = spec?.stats ?? { speed: 0.6, accel: 0.6, grip: 0.6, drift: 0.6, weight: 0.5 };
  const g = mix(T.gripR, st.grip);
  return {
    vmax: T.topSpeed * (1 + (st.speed * 2 - 1) * T.speedSpread),
    accel: mix(T.accel, st.accel),
    rBase: T.rBase * g, rSpeed: T.rSpeed * g,
    driftIn: mix(T.driftIn, st.drift), driftSpeed: mix(T.driftSpeed, st.drift), charge: mix(T.chargeRate, st.drift),
    mass: mix(T.mass, st.weight),
  };
}
