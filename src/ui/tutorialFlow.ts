import type { GestureStatus } from '../input/hands/gestures';
import type { ControlIntent } from '../input/intent';

/**
 * Step logic for the interactive hand-gesture tutorial. Pure (no DOM) so it
 * can be unit-tested: feed it hand intents + gesture status, it reports the
 * current step, live progress and when to advance.
 */

export type StepId = 'show' | 'pinch' | 'drag' | 'zoom' | 'fist' | 'palm' | 'done';

export interface StepDef {
  id: StepId;
  title: string;
  body: string;
  /** Short label for what the live progress bar measures. */
  meter?: string;
}

export const STEPS: StepDef[] = [
  {
    id: 'show',
    title: 'Raise your hand',
    body: 'Hold one hand up in front of the camera, palm facing it, about an arm’s length away. A glowing cursor will follow it.',
    meter: 'Looking for a hand…',
  },
  {
    id: 'pinch',
    title: 'Pinch to grab spacetime',
    body: 'Touch the tips of your thumb and index finger together. The cursor turns gold when you’re holding on.',
    meter: 'Pinch strength',
  },
  {
    id: 'drag',
    title: 'Pinch and move to orbit',
    body: 'Keep pinching and sweep your hand sideways or up and down. Let go mid-swing and the view keeps spinning, then eases to a stop.',
    meter: 'Orbit distance',
  },
  {
    id: 'zoom',
    title: 'Two hands to zoom',
    body: 'Pinch with both hands, then pull them apart to fly in, or bring them together to back away. When you’re done, just let go: the zoom stays put, even if your hands wobble as they open.',
    meter: 'Zoom',
  },
  {
    id: 'fist',
    title: 'Make a fist to add mass',
    body: 'Close your hand into a fist and hold it for a second. The black hole grows: watch the shadow swell and the lensing deepen. Repeat to keep going; past the maximum it wraps back to the smallest.',
    meter: 'Hold…',
  },
  {
    id: 'palm',
    title: 'Open palm to let it drift',
    body: 'Show an open hand, fingers spread, and hold it still for a second. The camera goes back to its slow cinematic orbit.',
    meter: 'Hold still…',
  },
  {
    id: 'done',
    title: 'You’re ready',
    body: 'That’s every gesture. Replay this any time with the “Gesture guide” button or the T key.',
  },
];

/** How much movement counts as "done" (viewport heights of drag / log-zoom). */
export const GOALS = { drag: 0.7, zoom: 0.5 };
/** Seconds to show the success state before advancing. */
export const SUCCESS_HOLD = 1.1;

export interface TutorialView {
  index: number;
  step: StepDef;
  progress: number;
  /** True while the success state is showing. */
  success: boolean;
  done: boolean;
}

export class TutorialFlow {
  index = 0;
  private status: GestureStatus | null = null;
  private acc = { drag: 0, zoom: 0, mass: false, auto: false };
  private successTime = -1;
  private bestProgress = 0;

  constructor(readonly steps: StepDef[] = STEPS) {}

  get step(): StepDef {
    return this.steps[this.index];
  }

  reset() {
    this.goto(0);
  }

  goto(i: number) {
    this.index = Math.max(0, Math.min(this.steps.length - 1, i));
    this.acc = { drag: 0, zoom: 0, mass: false, auto: false };
    this.successTime = -1;
    this.bestProgress = 0;
  }

  next() {
    this.goto(this.index + 1);
  }

  onIntent(i: ControlIntent) {
    if (!('source' in i) || i.source !== 'hand') return;
    if (i.kind === 'grab' && i.phase === 'move') this.acc.drag += Math.hypot(i.dx, i.dy);
    if (i.kind === 'zoom') this.acc.zoom += Math.abs(Math.log(i.factor));
    if (i.kind === 'mass') this.acc.mass = true;
    if (i.kind === 'autoOrbit') this.acc.auto = true;
  }

  onStatus(s: GestureStatus) {
    this.status = s;
  }

  private measure(): number {
    const s = this.status;
    switch (this.step.id) {
      case 'show':
        return s && s.handCount > 0 ? 1 : 0;
      case 'pinch':
        if (s?.mode === 'grab' || s?.mode === 'zoom') return 1;
        return Math.min(0.95, Math.max(0, ...(s?.cursors.map((c) => c.pinchAmount) ?? [0])));
      case 'drag':
        return Math.min(1, this.acc.drag / GOALS.drag);
      case 'zoom':
        return Math.min(1, this.acc.zoom / GOALS.zoom);
      case 'fist':
        return this.acc.mass ? 1 : s?.holdKind === 'fist' ? Math.min(0.95, s.holdProgress) : 0;
      case 'palm':
        return this.acc.auto ? 1 : s?.holdKind === 'palm' ? Math.min(0.95, s.holdProgress) : 0;
      default:
        return 1;
    }
  }

  /** Advance time (seconds). Returns what the UI should show. */
  update(now: number): TutorialView {
    const done = this.step.id === 'done';
    let progress = this.measure();
    // Accumulating steps never go backwards; live ones (pinch / holds) may.
    if (this.step.id === 'drag' || this.step.id === 'zoom') progress = Math.max(progress, this.bestProgress);
    this.bestProgress = Math.max(this.bestProgress, progress);

    if (!done && progress >= 1 && this.successTime < 0) this.successTime = now;
    const success = this.successTime >= 0;
    if (success && now - this.successTime >= SUCCESS_HOLD) {
      this.next();
      return this.update(now);
    }
    return { index: this.index, step: this.step, progress: success ? 1 : progress, success, done };
  }
}
