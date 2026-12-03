import { describe, expect, it } from 'vitest';
import {
  cross,
  criticalImpactParameter,
  diskTemperatureProfile,
  dot,
  length,
  normalize,
  redshiftFactor,
  rk4Step,
  stepSize,
  traceRay,
  type RayState,
  type Vec3,
} from './geodesic';

const far = (b: number, D = 1e5): { origin: Vec3; dir: Vec3 } => ({
  origin: [-D, b, 0],
  dir: [1, 0, 0],
});

describe('weak-field deflection', () => {
  for (const b of [100, 200, 500]) {
    it(`matches 2 r_s / b for b = ${b}`, () => {
      const { origin, dir } = far(b);
      const res = traceRay(origin, dir, { escapeRadius: 2e5, maxSteps: 5000, stepK: 0.02, diskOuter: 0 });
      expect(res.outcome).toBe('escaped');
      // The ray bends toward the hole (−y).
      const deflection = Math.atan2(-res.dir[1], res.dir[0]);
      const expected = 2 / b;
      expect(Math.abs(deflection - expected) / expected).toBeLessThan(0.03);
    });
  }

  it('scales linearly with r_s', () => {
    const { origin, dir } = far(300);
    const a = traceRay(origin, dir, { rs: 1, escapeRadius: 2e5, maxSteps: 5000, stepK: 0.02, diskOuter: 0 });
    const c = traceRay(origin, dir, { rs: 2, escapeRadius: 2e5, maxSteps: 5000, stepK: 0.02, diskOuter: 0 });
    const da = Math.atan2(-a.dir[1], a.dir[0]);
    const dc = Math.atan2(-c.dir[1], c.dir[0]);
    expect(dc / da).toBeCloseTo(2, 1);
  });

  it('straight rays when bend = 0 (lensing off)', () => {
    const { origin, dir } = far(10, 100);
    const res = traceRay(origin, dir, { bend: 0, escapeRadius: 200, diskOuter: 0 });
    expect(res.outcome).toBe('escaped');
    expect(Math.abs(res.dir[1])).toBeLessThan(1e-12);
  });
});

describe('capture threshold', () => {
  const bc = criticalImpactParameter(1);

  it('critical impact parameter is 3√3/2', () => {
    expect(bc).toBeCloseTo(2.598, 3);
  });

  for (const b of [0, 1, 2, 2.5, bc * 0.98]) {
    it(`captures b = ${b.toFixed(3)}`, () => {
      const { origin, dir } = far(b, 50);
      const res = traceRay(origin, dir, { diskOuter: 0, maxSteps: 2000, escapeRadius: 100 });
      expect(res.outcome).toBe('captured');
    });
  }

  for (const b of [bc * 1.02, 3, 5, 10]) {
    it(`lets b = ${b.toFixed(3)} escape`, () => {
      const { origin, dir } = far(b, 50);
      const res = traceRay(origin, dir, { diskOuter: 0, maxSteps: 2000, escapeRadius: 100 });
      expect(res.outcome).toBe('escaped');
    });
  }

  it('the default (shader) step size resolves the threshold to within 1%', () => {
    const lo = far(bc * 0.99, 30);
    const hi = far(bc * 1.01, 30);
    expect(traceRay(lo.origin, lo.dir, { diskOuter: 0 }).outcome).toBe('captured');
    expect(traceRay(hi.origin, hi.dir, { diskOuter: 0 }).outcome).toBe('escaped');
  });

  it('threshold scales with r_s', () => {
    const rs = 1.7;
    const lo = far(criticalImpactParameter(rs) * 0.98, 60);
    const hi = far(criticalImpactParameter(rs) * 1.02, 60);
    expect(traceRay(lo.origin, lo.dir, { rs, diskOuter: 0, escapeRadius: 100 }).outcome).toBe('captured');
    expect(traceRay(hi.origin, hi.dir, { rs, diskOuter: 0, escapeRadius: 100 }).outcome).toBe('escaped');
  });
});

describe('photon sphere', () => {
  it('a tangential photon at r = 1.5 r_s stays on the photon sphere for many steps', () => {
    let s: RayState = { x: [1.5, 0, 0], v: [0, 0, 1] };
    const h2 = dot(cross(s.x, s.v), cross(s.x, s.v));
    const stepK = 0.05;
    let swept = 0;
    let maxDev = 0;
    for (let i = 0; i < 150; i++) {
      const r = length(s.x);
      const next = rk4Step(s, stepSize(r, stepK), h2, 1, 1);
      swept += Math.acos(Math.min(1, dot(normalize(s.x), normalize(next.x))));
      s = next;
      maxDev = Math.max(maxDev, Math.abs(length(s.x) - 1.5));
    }
    // 150 steps at dt = 0.075 sweep ~7.5 rad (more than a full orbit). The
    // orbit is unstable (perturbations grow ~e^φ), so this also bounds the
    // integrator's per-step error.
    expect(swept).toBeGreaterThan(2 * Math.PI);
    expect(maxDev).toBeLessThan(1e-3);
  });

  it('is unstable: a slight inward nudge falls in, outward escapes', () => {
    const inward = traceRay([1.49, 0, 0], [0, 0, 1], { diskOuter: 0, maxSteps: 5000 });
    const outward = traceRay([1.51, 0, 0], [0, 0, 1], { diskOuter: 0, maxSteps: 5000 });
    expect(inward.outcome).toBe('captured');
    expect(outward.outcome).toBe('escaped');
  });
});

describe('conservation', () => {
  it('h = |x × v| is conserved along a strongly bent trajectory', () => {
    let s: RayState = { x: [-30, 2.8, 1.1], v: normalize([1, 0, 0.02]) };
    const h0 = length(cross(s.x, s.v));
    const h2 = h0 * h0;
    let worst = 0;
    for (let i = 0; i < 400; i++) {
      const r = length(s.x);
      if (r > 60) break;
      s = rk4Step(s, stepSize(r, 0.08), h2, 1, 1);
      worst = Math.max(worst, Math.abs(length(cross(s.x, s.v)) - h0) / h0);
    }
    expect(worst).toBeLessThan(1e-3);
  });

  it('motion stays in the initial plane', () => {
    const origin: Vec3 = [-20, 3, 4];
    const dir: Vec3 = [1, -0.1, -0.15];
    const n = normalize(cross(origin, dir));
    const res = traceRay(origin, dir, { diskOuter: 0 });
    expect(Math.abs(dot(normalize(res.x), n))).toBeLessThan(1e-6);
  });
});

describe('accretion disk', () => {
  it('records crossings: direct image from above', () => {
    const res = traceRay([0, 10, -10], normalize([0, -10, 4]), {});
    expect(res.crossings.length).toBeGreaterThan(0);
    const c = res.crossings[0];
    expect(Math.abs(c.pos[1])).toBe(0);
    expect(c.r).toBeGreaterThanOrEqual(3);
    expect(c.r).toBeLessThanOrEqual(12);
  });

  it('an edge-on ray grazing over the hole picks up the lensed far side of the disk', () => {
    // From slightly above the plane, aim just over the shadow: with lensing the
    // ray is bent down onto the far side of the disk; without it, it misses.
    const origin: Vec3 = [0, 0.5, -15];
    const dir = normalize([0, 3.2 - 0.5, 15]);
    const lensed = traceRay(origin, dir, {});
    const straight = traceRay(origin, dir, { bend: 0 });
    expect(lensed.crossings.length).toBeGreaterThan(0);
    expect(lensed.crossings[0].pos[2]).toBeGreaterThan(0); // behind the hole
    expect(straight.crossings.length).toBe(0);
  });

  it('can cross more than once (secondary image under the shadow)', () => {
    // From 2 units above the plane, rays aimed below the hole pass through the
    // near side of the disk, bend under the hole and hit the far side from below.
    let found = 0;
    for (let aim = -6; aim < -3; aim += 0.01) {
      const res = traceRay([0, 2, -15], normalize([0, aim - 2, 15]), {});
      if (res.crossings.length >= 2) {
        found++;
        expect(res.crossings[0].pos[2]).toBeLessThan(0); // near side first
        expect(res.crossings[1].pos[2]).toBeGreaterThan(0); // then the far side
      }
    }
    expect(found).toBeGreaterThan(10);
  });

  it('temperature profile peaks at 1 near 49/36 r_in and vanishes at r_in', () => {
    expect(diskTemperatureProfile(3, 3)).toBe(0);
    expect(diskTemperatureProfile((49 / 36) * 3, 3)).toBeCloseTo(1, 6);
    expect(diskTemperatureProfile(12, 3)).toBeLessThan(1);
  });

  it('Doppler: approaching side blueshifted, receding redshifted', () => {
    // Camera on −z looking +z. Gas at +x moves toward +z (away), at −x toward −z (toward camera).
    const dir: Vec3 = [0, 0, 1];
    const gAway = redshiftFactor([6, 0, 0], dir, 1, 15, 1, 0);
    const gToward = redshiftFactor([-6, 0, 0], dir, 1, 15, 1, 0);
    expect(gToward).toBeGreaterThan(1);
    expect(gAway).toBeLessThan(1);
    expect(redshiftFactor([6, 0, 0], dir, 1, 15, 0, 0)).toBe(1);
    expect(redshiftFactor([6, 0, 0], dir, 1, 15, 0, 1)).toBeLessThan(1);
  });
});
