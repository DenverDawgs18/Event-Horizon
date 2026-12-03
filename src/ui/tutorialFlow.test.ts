import { describe, expect, it } from 'vitest';
import type { GestureStatus } from '../input/hands/gestures';
import { SUCCESS_HOLD, TutorialFlow } from './tutorialFlow';

const status = (over: Partial<GestureStatus> = {}): GestureStatus => ({
  mode: 'idle',
  label: '',
  holdProgress: 0,
  holdKind: null,
  cursors: [{ id: 'R', x: 0.5, y: 0.5, pinching: false, pinchAmount: 0 }],
  handCount: 1,
  ...over,
});

describe('TutorialFlow', () => {
  it('walks through every step when the gestures are performed', () => {
    const f = new TutorialFlow();
    let t = 0;
    const settle = () => {
      f.update(t);
      t += SUCCESS_HOLD + 0.01;
      return f.update(t);
    };

    f.onStatus(status({ handCount: 0, cursors: [] }));
    expect(f.update(t).step.id).toBe('show');
    f.onStatus(status());
    expect(settle().step.id).toBe('pinch');

    f.onStatus(status({ mode: 'grab' }));
    expect(settle().step.id).toBe('drag');

    for (let i = 0; i < 20; i++) f.onIntent({ kind: 'grab', phase: 'move', dx: 0.05, dy: 0, source: 'hand' });
    expect(f.update(t).progress).toBeCloseTo(1 / 0.7, 0);
    expect(settle().step.id).toBe('zoom');

    for (let i = 0; i < 10; i++) f.onIntent({ kind: 'zoom', factor: 0.9, source: 'hand' });
    expect(settle().step.id).toBe('fist');

    f.onStatus(status({ mode: 'fist', holdKind: 'fist', holdProgress: 0.5 }));
    expect(f.update(t).progress).toBeCloseTo(0.5);
    f.onIntent({ kind: 'mass', action: 'cycle', source: 'hand' });
    expect(settle().step.id).toBe('palm');

    f.onIntent({ kind: 'autoOrbit', source: 'hand' });
    const end = settle();
    expect(end.step.id).toBe('done');
    expect(end.done).toBe(true);
  });

  it('ignores mouse and keyboard input', () => {
    const f = new TutorialFlow();
    f.goto(2); // drag
    for (let i = 0; i < 50; i++) f.onIntent({ kind: 'grab', phase: 'move', dx: 0.1, dy: 0, source: 'mouse' });
    expect(f.update(0).progress).toBe(0);
  });

  it('shows success before advancing, and resets accumulators per step', () => {
    const f = new TutorialFlow();
    f.goto(2);
    for (let i = 0; i < 20; i++) f.onIntent({ kind: 'grab', phase: 'move', dx: 0.05, dy: 0, source: 'hand' });
    const v = f.update(10);
    expect(v.success).toBe(true);
    expect(v.step.id).toBe('drag');
    expect(f.update(10 + SUCCESS_HOLD + 0.01).step.id).toBe('zoom');
    expect(f.update(20).progress).toBe(0);
  });

  it('pinch progress follows the live pinch amount', () => {
    const f = new TutorialFlow();
    f.goto(1);
    f.onStatus(status({ cursors: [{ id: 'R', x: 0, y: 0, pinching: false, pinchAmount: 0.4 }] }));
    expect(f.update(0).progress).toBeCloseTo(0.4);
    expect(f.update(0).success).toBe(false);
  });
});
