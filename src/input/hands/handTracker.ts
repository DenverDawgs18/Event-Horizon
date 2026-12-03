import type { HandLandmarker } from '@mediapipe/tasks-vision';
import type { IntentBus } from '../intent';
import { GestureRecognizer, type GestureStatus, type HandInput } from './gestures';
import { LandmarkFilter } from './oneEuro';

// Keep in sync with the installed @mediapipe/tasks-vision version.
const MEDIAPIPE_VERSION = '1.2.3';
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const CONNECTIONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

export type TrackerPhase = 'off' | 'starting' | 'running' | 'error';

export interface TrackerEvents {
  onPhase(phase: TrackerPhase, message?: string): void;
  onStatus(status: GestureStatus): void;
}

/**
 * Webcam + MediaPipe HandLandmarker. Produces filtered landmarks, feeds the
 * GestureRecognizer (which emits ControlIntents) and draws the mirrored preview.
 */
export class HandTracker {
  phase: TrackerPhase = 'off';
  private video: HTMLVideoElement;
  private stream: MediaStream | null = null;
  private landmarker: HandLandmarker | null = null;
  private recognizer: GestureRecognizer;
  private filters = new Map<string, LandmarkFilter>();
  private running = false;
  private lastVideoTime = -1;
  private ctx: CanvasRenderingContext2D;

  constructor(
    bus: IntentBus,
    private preview: HTMLCanvasElement,
    private events: TrackerEvents,
  ) {
    this.video = document.createElement('video');
    this.video.playsInline = true;
    this.video.muted = true;
    this.recognizer = new GestureRecognizer(bus);
    this.ctx = preview.getContext('2d')!;
  }

  private setPhase(p: TrackerPhase, msg?: string) {
    this.phase = p;
    this.events.onPhase(p, msg);
  }

  async start(): Promise<void> {
    if (this.running || this.phase === 'starting') return;
    this.setPhase('starting', 'Requesting camera…');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera API unavailable (needs HTTPS or localhost)');
      const [stream, landmarker] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 }, facingMode: 'user' },
          audio: false,
        }),
        this.loadLandmarker(),
      ]);
      this.stream = stream;
      this.landmarker = landmarker;
      this.video.srcObject = stream;
      await this.video.play();
      const w = this.video.videoWidth || 640;
      const h = this.video.videoHeight || 480;
      this.recognizer.aspect = w / h;
      this.preview.width = 320;
      this.preview.height = Math.round((320 * h) / w);
      this.running = true;
      this.lastVideoTime = -1;
      this.setPhase('running');
      this.loop();
    } catch (err) {
      console.error(err);
      this.stopStream();
      const msg = err instanceof Error ? err.message : String(err);
      this.setPhase('error', /denied|NotAllowed/i.test(msg) ? 'Camera permission denied' : msg);
    }
  }

  stop(): void {
    this.running = false;
    this.stopStream();
    this.filters.clear();
    // Let the recogniser release any active grab gracefully.
    this.events.onStatus(this.recognizer.update([], performance.now() / 1000 + 10));
    this.setPhase('off');
  }

  private stopStream() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  private async loadLandmarker(): Promise<HandLandmarker> {
    if (this.landmarker) return this.landmarker;
    this.events.onPhase('starting', 'Loading hand model…');
    const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision');
    const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
    const make = (delegate: 'GPU' | 'CPU') =>
      HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.6,
        minHandPresenceConfidence: 0.55,
        minTrackingConfidence: 0.5,
      });
    try {
      return await make('GPU');
    } catch (e) {
      console.warn('GPU delegate failed, falling back to CPU', e);
      return make('CPU');
    }
  }

  private loop = () => {
    if (!this.running) return;
    const v = this.video as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
    };
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(this.onFrame);
    else requestAnimationFrame(this.onFrame);
  };

  private onFrame = () => {
    if (!this.running || !this.landmarker) return;
    if (this.video.currentTime !== this.lastVideoTime && this.video.readyState >= 2) {
      this.lastVideoTime = this.video.currentTime;
      const nowMs = performance.now();
      const t = nowMs / 1000;
      let hands: HandInput[] = [];
      try {
        const res = this.landmarker.detectForVideo(this.video, nowMs);
        const seen = new Set<string>();
        hands = res.landmarks.map((lms, i) => {
          let id = res.handedness?.[i]?.[0]?.categoryName ?? `H${i}`;
          if (seen.has(id)) id = `${id}#2`;
          seen.add(id);
          let f = this.filters.get(id);
          if (!f) this.filters.set(id, (f = new LandmarkFilter(21, 1.4, 8)));
          return { id, landmarks: f.filter(lms, t) };
        });
        for (const id of [...this.filters.keys()]) if (!seen.has(id)) this.filters.delete(id);
      } catch (e) {
        console.warn('hand detection failed', e);
      }
      const status = this.recognizer.update(hands, t);
      this.events.onStatus(status);
      this.drawPreview(hands, status);
    }
    this.loop();
  };

  private drawPreview(hands: HandInput[], status: GestureStatus) {
    const { ctx, preview } = this;
    const W = preview.width;
    const H = preview.height;
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    ctx.translate(W, 0);
    ctx.scale(-1, 1); // mirror
    ctx.globalAlpha = 0.85;
    ctx.drawImage(this.video, 0, 0, W, H);
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(4, 6, 14, 0.35)';
    ctx.fillRect(0, 0, W, H);

    for (const hand of hands) {
      const cursor = status.cursors.find((c) => c.id === hand.id);
      const active = cursor?.pinching;
      const col = active ? '255, 196, 120' : '150, 210, 255';
      ctx.lineWidth = 2;
      ctx.strokeStyle = `rgba(${col}, 0.85)`;
      ctx.shadowColor = `rgba(${col}, 0.9)`;
      ctx.shadowBlur = 6;
      ctx.beginPath();
      for (const [a, b] of CONNECTIONS) {
        const p = hand.landmarks[a];
        const q = hand.landmarks[b];
        ctx.moveTo(p.x * W, p.y * H);
        ctx.lineTo(q.x * W, q.y * H);
      }
      ctx.stroke();
      ctx.fillStyle = `rgba(${col}, 1)`;
      for (const p of hand.landmarks) {
        ctx.beginPath();
        ctx.arc(p.x * W, p.y * H, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      const th = hand.landmarks[4];
      const ix = hand.landmarks[8];
      ctx.beginPath();
      ctx.arc(((th.x + ix.x) / 2) * W, ((th.y + ix.y) / 2) * H, active ? 7 : 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
