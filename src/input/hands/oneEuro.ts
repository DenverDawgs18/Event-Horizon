/**
 * One Euro filter (Casiez, Roussel & Vogel, CHI 2012): an adaptive low-pass
 * filter whose cutoff rises with speed — heavy smoothing when the hand is
 * still (kills jitter), light smoothing when it moves fast (kills lag).
 */
export class OneEuroFilter {
  private x: number | null = null;
  private dx = 0;
  private tPrev = 0;

  constructor(
    public minCutoff = 1.2,
    public beta = 6,
    public dCutoff = 1.0,
  ) {}

  private static alpha(cutoff: number, dt: number) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }

  reset() {
    this.x = null;
    this.dx = 0;
  }

  /** t in seconds. */
  filter(value: number, t: number): number {
    if (this.x === null) {
      this.x = value;
      this.tPrev = t;
      return value;
    }
    const dt = Math.max(t - this.tPrev, 1e-3);
    this.tPrev = t;
    const rawDx = (value - this.x) / dt;
    const aD = OneEuroFilter.alpha(this.dCutoff, dt);
    this.dx = this.dx + aD * (rawDx - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    const a = OneEuroFilter.alpha(cutoff, dt);
    this.x = this.x + a * (value - this.x);
    return this.x;
  }
}

export interface Landmark {
  x: number;
  y: number;
  z: number;
}

/** Filters a full set of 21 hand landmarks. */
export class LandmarkFilter {
  private filters: OneEuroFilter[];
  constructor(count = 21, minCutoff = 1.2, beta = 6) {
    this.filters = Array.from({ length: count * 3 }, () => new OneEuroFilter(minCutoff, beta));
  }
  reset() {
    this.filters.forEach((f) => f.reset());
  }
  filter(lms: Landmark[], t: number): Landmark[] {
    return lms.map((l, i) => ({
      x: this.filters[i * 3].filter(l.x, t),
      y: this.filters[i * 3 + 1].filter(l.y, t),
      z: this.filters[i * 3 + 2].filter(l.z, t),
    }));
  }
}
