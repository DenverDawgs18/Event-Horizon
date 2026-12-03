import type { IntentBus } from '../intent';
import type { Landmark } from './oneEuro';

/**
 * Pure gesture recogniser: filtered landmarks in, ControlIntents out.
 * No DOM / MediaPipe here so it can be unit-tested.
 *
 * Gestures (all with hysteresis):
 *   one-hand pinch + move   → grab / orbit (momentum on release)
 *   two-hand pinch + spread → zoom
 *   open palm held still 1s → resume auto-orbit
 *   fist held 1s            → cycle mass
 */

export const LM = {
  WRIST: 0,
  THUMB_TIP: 4,
  INDEX_TIP: 8,
  MIDDLE_MCP: 9,
  MIDDLE_TIP: 12,
  RING_TIP: 16,
  PINKY_TIP: 20,
} as const;

export interface HandInput {
  id: string; // 'Left' | 'Right' (MediaPipe handedness)
  landmarks: Landmark[]; // normalized image coords (un-mirrored)
}

export type GestureMode = 'none' | 'idle' | 'open' | 'grab' | 'zoom' | 'fist';

export interface HandCursor {
  id: string;
  /** Screen-normalized (mirrored so it follows the user like a mirror). */
  x: number;
  y: number;
  pinching: boolean;
  /** 0 = wide open, 1 = fully pinched. */
  pinchAmount: number;
}

export interface GestureStatus {
  mode: GestureMode;
  label: string;
  /** Progress of a hold gesture (palm / fist), 0..1, or 0. */
  holdProgress: number;
  holdKind: 'palm' | 'fist' | null;
  cursors: HandCursor[];
  handCount: number;
}

export const thresholds = {
  pinchEnter: 0.3,
  pinchExit: 0.46,
  /** Index finger must be at least this extended to start a pinch (rejects fists). */
  pinchIndexMinExt: 1.05,
  fistEnter: 1.2,
  fistExit: 1.45,
  openEnter: 1.62,
  openExit: 1.45,
  holdSeconds: 1.0,
  /** Palm counts as "still" below this wrist speed (hand-sizes per second). */
  stillSpeed: 0.9,
  /** Keep a lost hand alive for this long (s) to ride out dropped frames. */
  lostGrace: 0.22,
  /** Hand motion → drag amplification. */
  dragGain: 1.5,
  zoomGain: 1.6,
};

interface HandTrack {
  id: string;
  lms: Landmark[];
  lastSeen: number;
  pinching: boolean;
  fist: boolean;
  open: boolean;
  wristPrev: { x: number; y: number } | null;
  wristSpeed: number;
  pinchAmount: number;
}

const dist2 = (a: Landmark, b: Landmark, aspect: number) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);

export class GestureRecognizer {
  private tracks = new Map<string, HandTrack>();
  private mode: GestureMode = 'none';
  private grabPoint: { x: number; y: number } | null = null;
  private zoomDist = 0;
  private holdKind: 'palm' | 'fist' | null = null;
  private holdTime = 0;
  private holdFired = false;
  private lastT = 0;

  constructor(
    private bus: IntentBus,
    /** Video aspect ratio (width / height). */
    public aspect = 4 / 3,
  ) {}

  update(hands: HandInput[], t: number): GestureStatus {
    const dt = this.lastT ? Math.min(Math.max(t - this.lastT, 0), 0.1) : 1 / 30;
    this.lastT = t;

    // --- update tracks (with grace period for lost hands) ----------------
    for (const h of hands) {
      let tr = this.tracks.get(h.id);
      if (!tr) {
        tr = { id: h.id, lms: h.landmarks, lastSeen: t, pinching: false, fist: false, open: false, wristPrev: null, wristSpeed: 0, pinchAmount: 0 };
        this.tracks.set(h.id, tr);
      }
      tr.lms = h.landmarks;
      tr.lastSeen = t;
      this.classify(tr, dt);
    }
    for (const [id, tr] of this.tracks) {
      if (t - tr.lastSeen > thresholds.lostGrace) this.tracks.delete(id);
    }
    const tracks = [...this.tracks.values()].sort((a, b) => a.id.localeCompare(b.id));
    const pinching = tracks.filter((tr) => tr.pinching);

    // --- mode transitions -------------------------------------------------
    let next: GestureMode;
    if (tracks.length === 0) next = 'none';
    else if (pinching.length >= 2) next = 'zoom';
    else if (pinching.length === 1) next = 'grab';
    else if (tracks.some((tr) => tr.fist)) next = 'fist';
    else if (tracks.some((tr) => tr.open)) next = 'open';
    else next = 'idle';

    if (next !== this.mode) {
      if (this.mode === 'grab') this.bus.emit({ kind: 'grab', phase: 'end', dx: 0, dy: 0, source: 'hand' });
      if (next === 'grab') {
        this.grabPoint = this.pinchPoint(pinching[0]);
        this.bus.emit({ kind: 'grab', phase: 'start', dx: 0, dy: 0, source: 'hand' });
      }
      if (next === 'zoom') this.zoomDist = this.pinchSpread(pinching[0], pinching[1]);
      this.mode = next;
    }

    // --- continuous gestures ---------------------------------------------
    if (this.mode === 'grab' && pinching[0]) {
      const p = this.pinchPoint(pinching[0]);
      if (this.grabPoint) {
        // Image is un-mirrored; the user sees a mirror, so screen-dx = −image-dx.
        const dx = (this.grabPoint.x - p.x) * this.aspect * thresholds.dragGain;
        const dy = (p.y - this.grabPoint.y) * thresholds.dragGain;
        if (dx !== 0 || dy !== 0) this.bus.emit({ kind: 'grab', phase: 'move', dx, dy, source: 'hand' });
      }
      this.grabPoint = p;
    }
    if (this.mode === 'zoom' && pinching.length >= 2) {
      const d = this.pinchSpread(pinching[0], pinching[1]);
      if (this.zoomDist > 1e-3 && d > 1e-3) {
        // Hands apart → zoom in (camera closer → factor < 1).
        const factor = Math.pow(this.zoomDist / d, thresholds.zoomGain);
        if (Math.abs(factor - 1) > 1e-4) this.bus.emit({ kind: 'zoom', factor, source: 'hand' });
      }
      this.zoomDist = d;
    }

    // --- hold gestures -----------------------------------------------------
    let kind: 'palm' | 'fist' | null = null;
    if (this.mode === 'fist') kind = 'fist';
    else if (this.mode === 'open' && tracks.some((tr) => tr.open && tr.wristSpeed < thresholds.stillSpeed)) kind = 'palm';
    if (kind !== this.holdKind) {
      this.holdKind = kind;
      this.holdTime = 0;
      this.holdFired = false;
    } else if (kind) {
      this.holdTime += dt;
      if (!this.holdFired && this.holdTime >= thresholds.holdSeconds) {
        this.holdFired = true;
        if (kind === 'fist') this.bus.emit({ kind: 'mass', action: 'cycle', source: 'hand' });
        else this.bus.emit({ kind: 'autoOrbit', source: 'hand' });
      }
    }
    const holdProgress = kind && !this.holdFired ? Math.min(this.holdTime / thresholds.holdSeconds, 1) : kind ? 1 : 0;

    return {
      mode: this.mode,
      label: this.label(kind, holdProgress),
      holdProgress,
      holdKind: kind,
      cursors: tracks.map((tr) => {
        const p = this.pinchPoint(tr);
        return { id: tr.id, x: 1 - p.x, y: p.y, pinching: tr.pinching, pinchAmount: tr.pinchAmount };
      }),
      handCount: tracks.length,
    };
  }

  private label(kind: 'palm' | 'fist' | null, progress: number): string {
    switch (this.mode) {
      case 'none':
        return 'No hands';
      case 'grab':
        return 'Grabbing';
      case 'zoom':
        return 'Zooming';
      case 'fist':
        return progress >= 1 ? 'Mass changed' : 'Fist — hold to add mass';
      case 'open':
        if (kind === 'palm') return progress >= 1 ? 'Auto-orbit' : 'Open hand — hold still';
        return 'Open hand';
      default:
        return 'Hand detected';
    }
  }

  private classify(tr: HandTrack, dt: number) {
    const l = tr.lms;
    const a = this.aspect;
    const size = Math.max(dist2(l[LM.WRIST], l[LM.MIDDLE_MCP], a), 1e-4);
    const pinchRatio = dist2(l[LM.THUMB_TIP], l[LM.INDEX_TIP], a) / size;
    const ext = [LM.INDEX_TIP, LM.MIDDLE_TIP, LM.RING_TIP, LM.PINKY_TIP].map((i) => dist2(l[i], l[LM.WRIST], a) / size);
    const maxExt = Math.max(...ext);
    const minExt = Math.min(...ext);

    tr.pinchAmount = Math.max(0, Math.min(1, (thresholds.pinchExit + 0.15 - pinchRatio) / (thresholds.pinchExit + 0.15 - thresholds.pinchEnter * 0.6)));

    if (tr.pinching) {
      if (pinchRatio > thresholds.pinchExit) tr.pinching = false;
    } else if (pinchRatio < thresholds.pinchEnter && ext[0] > thresholds.pinchIndexMinExt) {
      tr.pinching = true;
    }

    if (tr.fist) {
      if (maxExt > thresholds.fistExit) tr.fist = false;
    } else if (maxExt < thresholds.fistEnter && !tr.pinching) {
      tr.fist = true;
    }

    if (tr.open) {
      if (minExt < thresholds.openExit || tr.pinching) tr.open = false;
    } else if (minExt > thresholds.openEnter && !tr.pinching && pinchRatio > thresholds.pinchExit) {
      tr.open = true;
    }

    const w = l[LM.WRIST];
    if (tr.wristPrev && dt > 0) {
      const v = Math.hypot((w.x - tr.wristPrev.x) * a, w.y - tr.wristPrev.y) / size / dt;
      tr.wristSpeed += (v - tr.wristSpeed) * 0.3;
    }
    tr.wristPrev = { x: w.x, y: w.y };
  }

  /** Midpoint of thumb and index tips, in un-mirrored image coords. */
  private pinchPoint(tr: HandTrack) {
    const a = tr.lms[LM.THUMB_TIP];
    const b = tr.lms[LM.INDEX_TIP];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  private pinchSpread(a: HandTrack, b: HandTrack) {
    const p = this.pinchPoint(a);
    const q = this.pinchPoint(b);
    return Math.hypot((p.x - q.x) * this.aspect, p.y - q.y);
  }
}
