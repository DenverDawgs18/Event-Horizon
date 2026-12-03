import type { ControlIntent } from './intent';

const TAU = Math.PI * 2;

/**
 * Orbit camera driven purely by ControlIntents.
 *
 *  - grab/move: direct orbit; velocity is tracked so a release keeps spinning
 *    and eases to a stop (momentum).
 *  - zoom: multiplicative, smoothed.
 *  - idle: after a while (or on an explicit autoOrbit intent) a slow
 *    auto-orbit fades back in.
 */
export class OrbitCamera {
  yaw = -0.55;
  pitch = 0.105; // ~6° above the disk: the classic Interstellar angle
  dist = 15;
  targetDist = 15;

  minDist = 4;
  maxDist = 45;

  /** rad / s */
  private velYaw = 0;
  private velPitch = 0;
  private grabbing = false;
  private pendingYaw = 0;
  private pendingPitch = 0;
  /** Rate (1/s) at which pending drag deltas are applied. */
  dragSmoothing = 28;
  private lastMoveTime = 0;
  private idleTime = 0;
  private autoWanted = true;
  /** 0..1, eased auto-orbit contribution. */
  autoBlend = 1;

  autoSpeed = 0.045; // rad / s
  idleResumeSeconds = 14;
  /** Radians of orbit per viewport-height of drag. */
  dragGain = 3.2;
  /** Exponential damping of momentum (1/s). */
  friction = 1.6;

  private pitchHome = 0.105;

  handle(intent: ControlIntent): void {
    switch (intent.kind) {
      case 'grab': {
        this.touch();
        const now = performance.now() / 1000;
        if (intent.phase === 'start') {
          this.grabbing = true;
          this.velYaw = 0;
          this.velPitch = 0;
        } else if (intent.phase === 'move') {
          const dYaw = -intent.dx * this.dragGain;
          const dPitch = intent.dy * this.dragGain;
          // Applied over the next few frames: hand tracking delivers deltas at
          // camera rate (~30 Hz), this turns them into a smooth 60+ Hz motion.
          this.pendingYaw += dYaw;
          this.pendingPitch += dPitch;
          // Velocity estimate for momentum (EMA over recent moves).
          const dt = Math.min(Math.max(now - this.lastMoveTime, 1 / 240), 0.1);
          const k = 0.35;
          if (intent.source === 'keyboard') {
            this.velYaw = dYaw * 4;
            this.velPitch = dPitch * 4;
          } else {
            this.velYaw = this.velYaw * (1 - k) + (dYaw / dt) * k;
            this.velPitch = this.velPitch * (1 - k) + (dPitch / dt) * k;
          }
          this.lastMoveTime = now;
        } else {
          this.grabbing = false;
          // A release after holding still shouldn't fling.
          if (intent.cancel || now - this.lastMoveTime > 0.12) {
            this.velYaw = 0;
            this.velPitch = 0;
          }
          const maxV = 4;
          this.velYaw = Math.max(-maxV, Math.min(maxV, this.velYaw));
          this.velPitch = Math.max(-maxV, Math.min(maxV, this.velPitch));
        }
        break;
      }
      case 'zoom':
        this.touch();
        // Going from a one-hand grab into a two-hand zoom ends the grab; don't
        // let that release fling the view while the user is zooming.
        if (intent.source === 'hand') {
          this.velYaw = 0;
          this.velPitch = 0;
        }
        this.targetDist = Math.max(this.minDist, Math.min(this.maxDist, this.targetDist * intent.factor));
        break;
      case 'autoOrbit':
        this.autoWanted = true;
        this.idleTime = this.idleResumeSeconds;
        break;
      default:
        break;
    }
  }

  /** Is the auto-orbit currently (fading) on? */
  get autoOrbiting(): boolean {
    return this.autoWanted;
  }

  private touch() {
    this.idleTime = 0;
    this.autoWanted = false;
  }

  setMinDist(d: number) {
    this.minDist = d;
    if (this.targetDist < d) this.targetDist = d;
  }

  update(dt: number): void {
    const take = 1 - Math.exp(-dt * this.dragSmoothing);
    const py = this.pendingYaw * take;
    const pp = this.pendingPitch * take;
    this.pendingYaw -= py;
    this.pendingPitch -= pp;
    this.yaw += py;
    this.pitch = clampPitch(this.pitch + pp);
    if (!this.grabbing) {
      this.idleTime += dt;
      if (this.idleTime > this.idleResumeSeconds) this.autoWanted = true;

      // Momentum.
      this.yaw += this.velYaw * dt;
      this.pitch = clampPitch(this.pitch + this.velPitch * dt);
      const damp = Math.exp(-this.friction * dt);
      this.velYaw *= damp;
      this.velPitch *= damp;
    }

    // Ease auto-orbit in/out so it never pops.
    const target = this.autoWanted && !this.grabbing ? 1 : 0;
    this.autoBlend += (target - this.autoBlend) * (1 - Math.exp(-dt * (target ? 0.8 : 4)));
    this.yaw += this.autoSpeed * this.autoBlend * dt;
    if (this.autoWanted) {
      // Drift back towards the cinematic pitch while idling.
      this.pitch += (this.pitchHome - this.pitch) * (1 - Math.exp(-dt * 0.25)) * this.autoBlend;
    }
    this.yaw = ((this.yaw % TAU) + TAU) % TAU;

    this.targetDist = Math.max(this.minDist, Math.min(this.maxDist, this.targetDist));
    this.dist += (this.targetDist - this.dist) * (1 - Math.exp(-dt * 6));
  }

  /** Camera position in world space (black hole at the origin, disk in y = 0). */
  position(): [number, number, number] {
    const cp = Math.cos(this.pitch);
    return [this.dist * cp * Math.sin(this.yaw), this.dist * Math.sin(this.pitch), -this.dist * cp * Math.cos(this.yaw)];
  }

  /** Column-major 3×3 basis [right, up, forward] (for a mat3 uniform). */
  basis(): number[] {
    const p = this.position();
    const len = Math.hypot(...p);
    const f = [-p[0] / len, -p[1] / len, -p[2] / len];
    // right = normalize(f × worldUp)
    let r = [-f[2], 0, f[0]];
    const rl = Math.hypot(r[0], r[2]) || 1;
    r = [r[0] / rl, 0, r[2] / rl];
    // up = r × f
    const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    return [...r, ...u, ...f];
  }
}

function clampPitch(p: number): number {
  const lim = (82 * Math.PI) / 180;
  return Math.max(-lim, Math.min(lim, p));
}
