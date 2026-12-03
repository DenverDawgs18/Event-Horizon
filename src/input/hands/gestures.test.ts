import { describe, expect, it } from 'vitest';
import { IntentBus, type ControlIntent } from '../intent';
import { GestureRecognizer, LM, type HandInput } from './gestures';
import { OneEuroFilter, type Landmark } from './oneEuro';

/** Synthetic hand: wrist at (cx, cy+0.2), middle MCP at (cx, cy). size = 0.2 */
function hand(id: string, cx: number, cy: number, opts: { pinch?: number; curl?: boolean }): HandInput {
  const lms: Landmark[] = Array.from({ length: 21 }, () => ({ x: cx, y: cy, z: 0 }));
  const size = 0.2;
  lms[LM.WRIST] = { x: cx, y: cy + size, z: 0 };
  lms[LM.MIDDLE_MCP] = { x: cx, y: cy, z: 0 };
  const tipY = opts.curl ? cy + size * 0.2 : cy - size * 0.85;
  const tips = [LM.INDEX_TIP, LM.MIDDLE_TIP, LM.RING_TIP, LM.PINKY_TIP];
  tips.forEach((i, k) => (lms[i] = { x: cx + (k - 1.5) * 0.02, y: tipY, z: 0 }));
  const idx = lms[LM.INDEX_TIP];
  const pinch = opts.pinch ?? 0.9;
  lms[LM.THUMB_TIP] = { x: idx.x - pinch * size, y: idx.y, z: 0 };
  return { id, landmarks: lms };
}

function setup() {
  const bus = new IntentBus();
  const got: ControlIntent[] = [];
  bus.subscribe((i) => got.push(i));
  return { rec: new GestureRecognizer(bus, 1), got };
}

describe('gesture recognizer', () => {
  it('pinch + move emits grab start / move / end, mirrored', () => {
    const { rec, got } = setup();
    let t = 0;
    rec.update([hand('Right', 0.5, 0.5, { pinch: 0.1 })], (t += 1 / 30));
    rec.update([hand('Right', 0.45, 0.5, { pinch: 0.1 })], (t += 1 / 30));
    const s = rec.update([hand('Right', 0.45, 0.5, { pinch: 0.9 })], (t += 1 / 30));
    expect(s.mode).not.toBe('grab');
    const kinds = got.map((g) => (g.kind === 'grab' ? g.phase : g.kind));
    expect(kinds).toEqual(['start', 'move', 'end']);
    const move = got[1] as Extract<ControlIntent, { kind: 'grab' }>;
    expect(move.dx).toBeGreaterThan(0); // image moved left = user moved right in the mirror
  });

  it('pinch has hysteresis', () => {
    const { rec } = setup();
    let t = 0;
    expect(rec.update([hand('R', 0.5, 0.5, { pinch: 0.2 })], (t += 0.03)).mode).toBe('grab');
    // Between enter (0.30) and exit (0.46) thresholds: stays grabbing.
    expect(rec.update([hand('R', 0.5, 0.5, { pinch: 0.4 })], (t += 0.03)).mode).toBe('grab');
    expect(rec.update([hand('R', 0.5, 0.5, { pinch: 0.5 })], (t += 0.03)).mode).not.toBe('grab');
    expect(rec.update([hand('R', 0.5, 0.5, { pinch: 0.4 })], (t += 0.03)).mode).not.toBe('grab');
  });

  it('two-hand pinch spreading apart zooms in', () => {
    const { rec, got } = setup();
    let t = 0;
    rec.update([hand('Left', 0.4, 0.5, { pinch: 0.1 }), hand('Right', 0.6, 0.5, { pinch: 0.1 })], (t += 0.03));
    const s = rec.update([hand('Left', 0.3, 0.5, { pinch: 0.1 }), hand('Right', 0.7, 0.5, { pinch: 0.1 })], (t += 0.03));
    expect(s.mode).toBe('zoom');
    const z = got.find((g) => g.kind === 'zoom') as Extract<ControlIntent, { kind: 'zoom' }>;
    expect(z.factor).toBeLessThan(1);
  });

  it('fist held for 1 s cycles mass exactly once', () => {
    const { rec, got } = setup();
    let t = 0;
    for (let i = 0; i < 90; i++) rec.update([hand('R', 0.5, 0.5, { curl: true, pinch: 0.6 })], (t += 1 / 30));
    expect(got.filter((g) => g.kind === 'mass')).toHaveLength(1);
  });

  it('open palm held still resumes auto-orbit', () => {
    const { rec, got } = setup();
    let t = 0;
    let s;
    for (let i = 0; i < 20; i++) s = rec.update([hand('R', 0.5, 0.5, {})], (t += 1 / 30));
    expect(s!.mode).toBe('open');
    expect(s!.holdProgress).toBeGreaterThan(0.4);
    expect(got.some((g) => g.kind === 'autoOrbit')).toBe(false);
    for (let i = 0; i < 20; i++) rec.update([hand('R', 0.5, 0.5, {})], (t += 1 / 30));
    expect(got.some((g) => g.kind === 'autoOrbit')).toBe(true);
  });

  it('a briefly lost hand does not end the grab; a long loss does', () => {
    const { rec, got } = setup();
    let t = 0;
    rec.update([hand('R', 0.5, 0.5, { pinch: 0.1 })], (t += 0.03));
    expect(rec.update([], (t += 0.1)).mode).toBe('grab');
    expect(rec.update([], (t += 0.3)).mode).toBe('none');
    expect(got.at(-1)).toMatchObject({ kind: 'grab', phase: 'end' });
  });
});

describe('One Euro filter', () => {
  it('suppresses jitter when still and tracks fast motion', () => {
    const f = new OneEuroFilter(1.2, 6);
    let t = 0;
    let maxDev = 0;
    for (let i = 0; i < 120; i++) {
      const noisy = 0.5 + (i % 2 ? 0.01 : -0.01);
      maxDev = Math.max(maxDev, i > 30 ? Math.abs(f.filter(noisy, (t += 1 / 30)) - 0.5) : (f.filter(noisy, (t += 1 / 30)), 0));
    }
    expect(maxDev).toBeLessThan(0.004);
    // Fast ramp: lag stays small.
    let y = 0;
    for (let i = 0; i < 30; i++) y = f.filter(0.5 + i * 0.03, (t += 1 / 30));
    expect(0.5 + 29 * 0.03 - y).toBeLessThan(0.08);
  });
});
