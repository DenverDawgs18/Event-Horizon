/**
 * CPU reference implementation of the null-geodesic integrator used by the
 * raytracing shader (src/render/shaders/integrator.glsl).
 *
 * Units: G = c = 1. The Schwarzschild radius r_s is a parameter (default 1,
 * i.e. M = 0.5). A photon's path in the Schwarzschild metric stays in the
 * plane spanned by its position and direction, and its spatial trajectory
 * obeys the Binet equation
 *
 *     u'' + u = 3 M u² = (3/2) r_s u²,        u = 1 / r.
 *
 * In Cartesian form this is equivalent to the "Newtonian-looking" ODE
 *
 *     x'' = -(3/2) · r_s · h² · x / |x|⁵,     h = |x × x'| (conserved),
 *
 * which is what we integrate (RK4). The shader mirrors every function here
 * one-to-one: same acceleration, same step-size rule, same termination tests
 * and same disk-crossing interpolation. Keep them in sync.
 */

export type Vec3 = [number, number, number];

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const length = (a: Vec3): number => Math.sqrt(dot(a, a));
export const normalize = (a: Vec3): Vec3 => scale(a, 1 / length(a));
export const mix = (a: Vec3, b: Vec3, t: number): Vec3 => add(a, scale(sub(b, a), t));

/** Critical impact parameter for capture: b_c = (3√3 / 2) r_s. */
export const criticalImpactParameter = (rs = 1): number => ((3 * Math.sqrt(3)) / 2) * rs;
/** Photon sphere radius: r = 1.5 r_s. */
export const photonSphereRadius = (rs = 1): number => 1.5 * rs;

export interface TraceParams {
  /** Schwarzschild radius. */
  rs: number;
  /**
   * Strength of the gravitational bending, 0..1. 1 = full GR, 0 = straight
   * rays (the "lensing off" demo mode). Intermediate values morph between.
   */
  bend: number;
  /** Step size factor: dt = stepK · r. */
  stepK: number;
  /** Hard cap on integration steps. */
  maxSteps: number;
  /** Rays beyond this radius are considered escaped to the sky. */
  escapeRadius: number;
  /** Disk inner/outer radius (equatorial plane y = 0). */
  diskInner: number;
  diskOuter: number;
  /** Maximum number of disk crossings to record. */
  maxCrossings: number;
}

export const defaultTraceParams: TraceParams = {
  rs: 1,
  bend: 1,
  stepK: 0.08,
  maxSteps: 400,
  escapeRadius: 60,
  diskInner: 3,
  diskOuter: 12,
  maxCrossings: 3,
};

/** Acceleration x'' = -(3/2) r_s h² x / r⁵ (scaled by `bend`). */
export function accel(x: Vec3, h2: number, rs: number, bend: number): Vec3 {
  const r2 = dot(x, x);
  const r5 = r2 * r2 * Math.sqrt(r2);
  return scale(x, (-1.5 * rs * bend * h2) / r5);
}

/** Step-size rule: small steps near the hole, large far away. */
export function stepSize(r: number, stepK: number): number {
  return stepK * r;
}

export interface RayState {
  x: Vec3;
  v: Vec3;
}

/** One classical RK4 step of the second-order system (x' = v, v' = a(x)). */
export function rk4Step(s: RayState, dt: number, h2: number, rs: number, bend: number): RayState {
  const { x, v } = s;
  const k1x = v;
  const k1v = accel(x, h2, rs, bend);

  const k2x = add(v, scale(k1v, 0.5 * dt));
  const k2v = accel(add(x, scale(k1x, 0.5 * dt)), h2, rs, bend);

  const k3x = add(v, scale(k2v, 0.5 * dt));
  const k3v = accel(add(x, scale(k2x, 0.5 * dt)), h2, rs, bend);

  const k4x = add(v, scale(k3v, dt));
  const k4v = accel(add(x, scale(k3x, dt)), h2, rs, bend);

  const sixth = dt / 6;
  return {
    x: add(x, scale(add(add(k1x, scale(k2x, 2)), add(scale(k3x, 2), k4x)), sixth)),
    v: add(v, scale(add(add(k1v, scale(k2v, 2)), add(scale(k3v, 2), k4v)), sixth)),
  };
}

export interface DiskCrossing {
  /** Interpolated hit point on the y = 0 plane. */
  pos: Vec3;
  /** Ray direction (normalized, camera → scene) at the hit. */
  dir: Vec3;
  /** Radius of the hit point. */
  r: number;
  /** Step index at which the crossing happened. */
  step: number;
}

export type RayOutcome = 'captured' | 'escaped' | 'disk' | 'maxSteps';

export interface TraceResult {
  outcome: RayOutcome;
  crossings: DiskCrossing[];
  /** Final position and normalized direction. */
  x: Vec3;
  dir: Vec3;
  steps: number;
  /** Conserved specific angular momentum squared at launch. */
  h2: number;
}

/**
 * Detect a crossing of the equatorial plane between two successive states and
 * return the linearly interpolated hit, or null. Mirrors `diskCrossing` in GLSL.
 */
export function diskCrossing(a: RayState, b: RayState, diskInner: number, diskOuter: number) {
  if (a.x[1] * b.x[1] >= 0) return null; // no sign change (or touching)
  const t = a.x[1] / (a.x[1] - b.x[1]);
  const pos = mix(a.x, b.x, t);
  pos[1] = 0;
  const r = length(pos);
  if (r < diskInner || r > diskOuter) return null;
  return { pos, dir: normalize(mix(a.v, b.v, t)), r };
}

/**
 * Trace one ray backwards from the camera. `dir` need not be normalized.
 * Mirrors `traceRay` in integrator.glsl.
 */
export function traceRay(origin: Vec3, dir: Vec3, params: Partial<TraceParams> = {}): TraceResult {
  const p = { ...defaultTraceParams, ...params };
  let s: RayState = { x: [...origin] as Vec3, v: normalize(dir) };
  const hv = cross(s.x, s.v);
  const h2 = dot(hv, hv);
  const crossings: DiskCrossing[] = [];

  for (let i = 0; i < p.maxSteps; i++) {
    const r = length(s.x);
    if (r < p.rs) return { outcome: 'captured', crossings, x: s.x, dir: normalize(s.v), steps: i, h2 };
    if (r > p.escapeRadius) return { outcome: 'escaped', crossings, x: s.x, dir: normalize(s.v), steps: i, h2 };

    const next = rk4Step(s, stepSize(r, p.stepK), h2, p.rs, p.bend);
    const hit = diskCrossing(s, next, p.diskInner, p.diskOuter);
    if (hit) {
      crossings.push({ ...hit, step: i });
      if (crossings.length >= p.maxCrossings) {
        return { outcome: 'disk', crossings, x: next.x, dir: normalize(next.v), steps: i + 1, h2 };
      }
    }
    s = next;
  }
  return { outcome: 'maxSteps', crossings, x: s.x, dir: normalize(s.v), steps: p.maxSteps, h2 };
}

/* ---------------------------------------------------------------------------
 * Disk physics shared with disk.glsl
 * ------------------------------------------------------------------------- */

/** Keplerian orbital speed seen by a static observer: v = sqrt(M / (r − 2M)). */
export function keplerSpeed(r: number, rs: number): number {
  return Math.min(Math.sqrt((0.5 * rs) / Math.max(r - rs, 1e-6)), 0.99);
}

/**
 * Redshift factor g = ν_obs / ν_emit for disk gas at `pos` emitting a photon
 * that reaches the camera along the (backwards-traced) ray direction `dir`.
 * Disk rotates counter-clockwise seen from +y.
 */
export function redshiftFactor(pos: Vec3, dir: Vec3, rs: number, rCam: number, doppler = 1, grav = 1): number {
  const r = length(pos);
  const beta = keplerSpeed(r, rs);
  const phiHat = normalize([-pos[2], 0, pos[0]]);
  const gamma = 1 / Math.sqrt(1 - beta * beta);
  // Photon propagates along -dir; g = 1 / (γ (1 − β·n)) with n = -dir.
  const gD = 1 / (gamma * (1 + beta * dot(phiHat, normalize(dir))));
  const gG = Math.sqrt(1 - rs / r) / Math.sqrt(1 - rs / rCam);
  return (1 + (gD - 1) * doppler) * (1 + (gG - 1) * grav);
}

/**
 * Novikov–Thorne-like temperature profile, normalized to peak at 1:
 * T ∝ r^(-3/4) (1 − sqrt(r_in / r))^(1/4), peaking at r = 49/36 r_in.
 */
export function diskTemperatureProfile(r: number, rIn: number): number {
  const x = r / rIn;
  if (x <= 1) return 0;
  const f = Math.pow(x, -0.75) * Math.pow(1 - 1 / Math.sqrt(x), 0.25);
  const fMax = Math.pow(36 / 49, 0.75) * Math.pow(1 / 7, 0.25);
  return f / fMax;
}
