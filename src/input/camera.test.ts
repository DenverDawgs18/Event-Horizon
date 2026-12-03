import { afterEach, describe, expect, it, vi } from 'vitest';
import { OrbitCamera } from './camera';

let now = 0;
vi.spyOn(performance, 'now').mockImplementation(() => now);
afterEach(() => (now = 0));

const run = (cam: OrbitCamera, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 60) {
    now += 1000 / 60;
    cam.update(1 / 60);
  }
};

describe('OrbitCamera', () => {
  it('keeps spinning after a flick and eases to a stop', () => {
    const cam = new OrbitCamera();
    cam.autoSpeed = 0;
    cam.handle({ kind: 'grab', phase: 'start', dx: 0, dy: 0, source: 'mouse' });
    for (let i = 0; i < 10; i++) {
      now += 1000 / 60;
      cam.handle({ kind: 'grab', phase: 'move', dx: 0.02, dy: 0, source: 'mouse' });
      cam.update(1 / 60);
    }
    cam.handle({ kind: 'grab', phase: 'end', dx: 0, dy: 0, source: 'mouse' });
    const y0 = cam.yaw;
    run(cam, 0.5);
    const y1 = cam.yaw;
    run(cam, 6);
    const y2 = cam.yaw;
    run(cam, 1);
    // Drag right → yaw decreases; momentum continues the same way, then stops.
    expect(y1).toBeLessThan(y0 - 0.05);
    expect(Math.abs(cam.yaw - y2)).toBeLessThan(1e-3);
  });

  it('a release after holding still does not fling', () => {
    const cam = new OrbitCamera();
    cam.autoSpeed = 0;
    cam.handle({ kind: 'grab', phase: 'start', dx: 0, dy: 0, source: 'hand' });
    now += 16;
    cam.handle({ kind: 'grab', phase: 'move', dx: 0.05, dy: 0, source: 'hand' });
    run(cam, 0.5);
    cam.handle({ kind: 'grab', phase: 'end', dx: 0, dy: 0, source: 'hand' });
    const y = cam.yaw;
    run(cam, 1);
    expect(Math.abs(cam.yaw - y)).toBeLessThan(1e-6);
  });

  it('zoom is clamped and smoothed', () => {
    const cam = new OrbitCamera();
    cam.handle({ kind: 'zoom', factor: 0.01, source: 'mouse' });
    expect(cam.targetDist).toBe(cam.minDist);
    run(cam, 0.05);
    expect(cam.dist).toBeGreaterThan(cam.minDist);
    run(cam, 3);
    expect(cam.dist).toBeCloseTo(cam.minDist, 2);
  });

  it('auto-orbit resumes on request and after idling', () => {
    const cam = new OrbitCamera();
    cam.handle({ kind: 'grab', phase: 'start', dx: 0, dy: 0, source: 'mouse' });
    cam.handle({ kind: 'grab', phase: 'end', dx: 0, dy: 0, source: 'mouse' });
    run(cam, 2);
    expect(cam.autoBlend).toBeLessThan(0.01);
    cam.handle({ kind: 'autoOrbit', source: 'hand' });
    run(cam, 5);
    expect(cam.autoBlend).toBeGreaterThan(0.9);
  });

  it('basis is orthonormal and looks at the hole', () => {
    const cam = new OrbitCamera();
    cam.yaw = 1.1;
    cam.pitch = 0.4;
    const b = cam.basis();
    const p = cam.position();
    const f = b.slice(6, 9);
    const r = b.slice(0, 3);
    const u = b.slice(3, 6);
    const dot = (a: number[], c: number[]) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2];
    expect(dot(f, p) / Math.hypot(...p)).toBeCloseTo(-1, 6);
    expect(dot(r, u)).toBeCloseTo(0, 6);
    expect(dot(r, f)).toBeCloseTo(0, 6);
    expect(u[1]).toBeGreaterThan(0);
  });
});
