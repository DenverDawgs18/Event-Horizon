/**
 * ControlIntent — the single vocabulary every input device speaks.
 *
 * Mouse, keyboard and hand tracking all translate their raw events into these
 * intents; the camera / scene only ever consume intents, so any device can
 * drive any behaviour and the app works identically with no webcam.
 */

export type InputSource = 'mouse' | 'touch' | 'keyboard' | 'hand';

export type ToggleTarget = 'lensing' | 'doppler' | 'gravRedshift' | 'disk' | 'debug' | 'hands' | 'tutorial';

export type ControlIntent =
  /**
   * Grab spacetime and drag. dx / dy are in units of viewport height
   * (screen-space, +x right, +y down) since the previous 'move'.
   */
  | {
      kind: 'grab';
      phase: 'start' | 'move' | 'end';
      dx: number;
      dy: number;
      source: InputSource;
      /** On 'end': stop dead instead of keeping momentum. */
      cancel?: boolean;
    }
  /** Multiplicative zoom: factor < 1 moves the camera closer. */
  | { kind: 'zoom'; factor: number; source: InputSource }
  /** Resume the slow idle auto-orbit. */
  | { kind: 'autoOrbit'; source: InputSource }
  | { kind: 'mass'; action: 'up' | 'down' | 'cycle'; source: InputSource }
  | { kind: 'toggle'; target: ToggleTarget; source: InputSource }
  | { kind: 'quality'; level: 0 | 1 | 2; source: InputSource };

type Listener = (intent: ControlIntent) => void;

export class IntentBus {
  private listeners = new Set<Listener>();

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(intent: ControlIntent): void {
    for (const fn of this.listeners) fn(intent);
  }
}
