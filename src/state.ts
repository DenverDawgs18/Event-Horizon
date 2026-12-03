/**
 * Scene state with animated transitions: every toggle and the mass animate
 * smoothly so nothing pops on screen.
 */

const smoothstep = (t: number) => t * t * (3 - 2 * t);

/** A boolean that animates a 0..1 value with an eased ramp. */
export class AnimatedToggle {
  private progress: number;
  constructor(
    public on: boolean,
    /** Seconds for a full transition. */
    public duration = 1.0,
  ) {
    this.progress = on ? 1 : 0;
  }
  toggle(): boolean {
    this.on = !this.on;
    return this.on;
  }
  set(on: boolean) {
    this.on = on;
  }
  update(dt: number) {
    const dir = this.on ? 1 : -1;
    this.progress = Math.max(0, Math.min(1, this.progress + (dir * dt) / this.duration));
  }
  get value(): number {
    return smoothstep(this.progress);
  }
}

export const MASS_LEVELS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

export class SceneState {
  lensing = new AnimatedToggle(true, 1.6);
  doppler = new AnimatedToggle(true, 0.9);
  gravRedshift = new AnimatedToggle(true, 0.9);
  disk = new AnimatedToggle(true, 0.9);

  /** Target Schwarzschild radius and its animated value. */
  rsTarget = 1;
  rs = 1;

  massUp() {
    const next = MASS_LEVELS.find((m) => m > this.rsTarget + 1e-6);
    if (next !== undefined) this.rsTarget = next;
    return this.rsTarget;
  }
  massDown() {
    const prev = [...MASS_LEVELS].reverse().find((m) => m < this.rsTarget - 1e-6);
    if (prev !== undefined) this.rsTarget = prev;
    return this.rsTarget;
  }
  /** Cycle mass upwards, wrapping from the max back to the min. */
  massCycle() {
    const next = MASS_LEVELS.find((m) => m > this.rsTarget + 1e-6);
    this.rsTarget = next ?? MASS_LEVELS[0];
    return this.rsTarget;
  }

  update(dt: number) {
    this.lensing.update(dt);
    this.doppler.update(dt);
    this.gravRedshift.update(dt);
    this.disk.update(dt);
    // Critically-damped-ish exponential approach: ~1.2 s to settle.
    this.rs += (this.rsTarget - this.rs) * (1 - Math.exp(-dt * 3.2));
  }
}
