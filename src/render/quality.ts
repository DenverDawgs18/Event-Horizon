/**
 * Quality presets and the adaptive resolution scaler.
 */

export interface QualityPreset {
  name: 'Low' | 'Medium' | 'High';
  maxSteps: number;
  stepK: number;
  minScale: number;
  maxScale: number;
  startScale: number;
}

export const PRESETS: QualityPreset[] = [
  { name: 'Low', maxSteps: 120, stepK: 0.1, minScale: 0.5, maxScale: 0.7, startScale: 0.6 },
  { name: 'Medium', maxSteps: 220, stepK: 0.07, minScale: 0.5, maxScale: 0.9, startScale: 0.7 },
  { name: 'High', maxSteps: 360, stepK: 0.045, minScale: 0.7, maxScale: 1.0, startScale: 1.0 },
];

/**
 * Adjusts the raytrace resolution scale to hold ~60 fps.
 *
 * rAF is vsync-capped, so we can only observe "too slow", never "how much
 * headroom". Strategy: drop quickly when frames run long, creep back up slowly
 * when frames are on budget, and back off longer after each drop to avoid
 * oscillating around the limit.
 */
export class AdaptiveScaler {
  scale: number;
  private emaMs = 16.7;
  private overTime = 0;
  private underTime = 0;
  private upCooldown = 2;
  private sinceChange = 0;
  fps = 60;

  constructor(public preset: QualityPreset) {
    this.scale = preset.startScale;
  }

  setPreset(p: QualityPreset) {
    this.preset = p;
    this.scale = p.startScale;
    this.upCooldown = 2;
    this.overTime = this.underTime = 0;
  }

  /** Feed the real frame interval (seconds). Returns true if scale changed. */
  update(frameDt: number): boolean {
    const ms = Math.min(frameDt * 1000, 100);
    this.emaMs += (ms - this.emaMs) * 0.08;
    this.fps = 1000 / this.emaMs;
    this.sinceChange += frameDt;

    const budget = 1000 / 60;
    if (this.emaMs > budget * 1.12) {
      this.overTime += frameDt;
      this.underTime = 0;
    } else if (this.emaMs < budget * 1.04) {
      this.underTime += frameDt;
      this.overTime = 0;
    } else {
      this.overTime = this.underTime = 0;
    }

    const { minScale, maxScale } = this.preset;
    if (this.overTime > 0.35 && this.scale > minScale && this.sinceChange > 0.3) {
      // Scale area roughly with the overshoot.
      const ratio = Math.sqrt(budget / this.emaMs);
      this.scale = Math.max(minScale, this.scale * Math.max(0.8, Math.min(0.95, ratio)));
      this.upCooldown = Math.min(this.upCooldown * 1.6, 20);
      return this.changed();
    }
    if (this.underTime > this.upCooldown && this.scale < maxScale) {
      this.scale = Math.min(maxScale, this.scale * 1.05);
      return this.changed();
    }
    return false;
  }

  private changed() {
    this.overTime = this.underTime = 0;
    this.sinceChange = 0;
    return true;
  }
}
