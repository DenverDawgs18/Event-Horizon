import type { GestureStatus } from '../input/hands/gestures';
import type { TrackerPhase } from '../input/hands/handTracker';
import { MASS_LEVELS } from '../state';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, parent?: HTMLElement, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  parent?.appendChild(e);
  return e;
};

const RING_R = 22;
const RING_C = 2 * Math.PI * RING_R;

/** All DOM overlay UI. Purely presentational. */
export class Overlay {
  readonly root: HTMLElement;
  readonly preview: HTMLCanvasElement;
  readonly handButton: HTMLButtonElement;
  readonly guideButton: HTMLButtonElement;
  private hint: HTMLElement;
  private toast: HTMLElement;
  private toastTimer = 0;
  private hintTimer = 0;
  private debug: HTMLElement;
  private debugVisible = false;
  private mass: HTMLElement;
  private massFill: HTMLElement;
  private massLabel: HTMLElement;
  private massTimer = 0;
  private handPanel: HTMLElement;
  private handLabel: HTMLElement;
  private handHold: HTMLElement;
  private cursorLayer: HTMLElement;
  private cursors = new Map<string, HTMLElement>();

  constructor(parent: HTMLElement) {
    this.root = el('div', 'overlay', parent);

    const title = el('header', 'title', this.root);
    el('h1', '', title, 'Event Horizon');
    el('p', 'caption', title, 'Light bending around a Schwarzschild black hole, rendered in real time');

    this.hint = el('div', 'hint', this.root);
    this.hint.innerHTML =
      '<span><b>Drag</b> orbit</span><span><b>Scroll</b> zoom</span><span><b>L</b> lensing</span>' +
      '<span><b>M / N</b> mass</span><span><b>B G K</b> effects</span><span><b>H</b> hands</span><span><b>T</b> gesture guide</span><span><b>D</b> debug</span>';

    this.toast = el('div', 'toast', this.root);

    this.debug = el('pre', 'debug', this.root);

    this.mass = el('div', 'mass', this.root);
    el('div', 'mass-title', this.mass, 'Mass');
    const track = el('div', 'mass-track', this.mass);
    for (let i = 0; i < MASS_LEVELS.length; i++) el('div', 'mass-tick', track).style.bottom = `${(i / (MASS_LEVELS.length - 1)) * 100}%`;
    this.massFill = el('div', 'mass-fill', track);
    this.massLabel = el('div', 'mass-label', this.mass);

    this.handButton = el('button', 'hand-button', this.root) as HTMLButtonElement;
    this.handButton.type = 'button';
    this.guideButton = el('button', 'guide-button', this.root, 'Gesture guide') as HTMLButtonElement;
    this.guideButton.type = 'button';
    this.setHandPhase('off');

    this.handPanel = el('div', 'hand-panel', this.root);
    this.preview = el('canvas', 'hand-preview', this.handPanel) as HTMLCanvasElement;
    const labelRow = el('div', 'hand-label-row', this.handPanel);
    this.handLabel = el('div', 'hand-label', labelRow, 'Starting…');
    this.handHold = el('div', 'hand-hold', this.handPanel);
    el('div', 'hand-hold-fill', this.handHold);

    this.cursorLayer = el('div', 'cursor-layer', this.root);
  }

  showHint(seconds = 7) {
    this.hint.classList.add('visible');
    clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => this.hint.classList.remove('visible'), seconds * 1000);
  }

  showToast(text: string) {
    this.toast.textContent = text;
    this.toast.classList.add('visible');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toast.classList.remove('visible'), 1600);
  }

  toggleDebug() {
    this.debugVisible = !this.debugVisible;
    this.debug.classList.toggle('visible', this.debugVisible);
    return this.debugVisible;
  }

  setDebug(lines: Record<string, string | number>) {
    if (!this.debugVisible) return;
    this.debug.textContent = Object.entries(lines)
      .map(([k, v]) => `${k.padEnd(11)} ${v}`)
      .join('\n');
  }

  /** Show the mass meter; `rs` animates the fill, `target` sets the label. */
  showMass(target: number) {
    this.mass.classList.add('visible');
    const idx = MASS_LEVELS.indexOf(target);
    this.massLabel.textContent = `r_s = ${target.toFixed(2)}${idx === MASS_LEVELS.length - 1 ? '  (max)' : ''}`;
    clearTimeout(this.massTimer);
    this.massTimer = window.setTimeout(() => this.mass.classList.remove('visible'), 2600);
  }

  updateMass(rs: number) {
    const lo = MASS_LEVELS[0];
    const hi = MASS_LEVELS[MASS_LEVELS.length - 1];
    this.massFill.style.height = `${((rs - lo) / (hi - lo)) * 100}%`;
  }

  setHandPhase(phase: TrackerPhase, message?: string) {
    const b = this.handButton;
    b.disabled = phase === 'starting';
    b.classList.toggle('active', phase === 'running');
    b.textContent =
      phase === 'running' ? 'Disable hand control' : phase === 'starting' ? message ?? 'Starting…' : phase === 'error' ? `${message ?? 'Camera error'} — retry` : 'Enable hand control';
    this.handPanel?.classList.toggle('visible', phase === 'running');
    // Sit the guide button just right of the hand button, whatever its label.
    requestAnimationFrame(() => {
      const r = b.getBoundingClientRect();
      this.guideButton.style.left = `${Math.round(r.right + 10)}px`;
    });
    if (phase !== 'running') this.clearCursors();
  }

  setHandStatus(s: GestureStatus, viewW: number, viewH: number) {
    this.handLabel.textContent = s.label;
    this.handLabel.dataset.mode = s.mode;
    const fill = this.handHold.firstElementChild as HTMLElement;
    this.handHold.classList.toggle('visible', !!s.holdKind);
    this.handHold.dataset.kind = s.holdKind ?? '';
    fill.style.width = `${s.holdProgress * 100}%`;

    const seen = new Set<string>();
    for (const c of s.cursors) {
      seen.add(c.id);
      let node = this.cursors.get(c.id);
      if (!node) {
        node = el('div', 'hand-cursor', this.cursorLayer);
        node.innerHTML =
          `<svg viewBox="0 0 56 56"><circle class="ring-bg" cx="28" cy="28" r="${RING_R}"/>` +
          `<circle class="ring" cx="28" cy="28" r="${RING_R}" stroke-dasharray="${RING_C}" stroke-dashoffset="${RING_C}"/></svg><div class="dot"></div>`;
        this.cursors.set(c.id, node);
        requestAnimationFrame(() => node!.classList.add('visible'));
      }
      // Map the camera frame (with a margin) onto the viewport so the corners
      // are reachable without leaving the camera's view.
      const m = 0.12;
      const x = ((c.x - m) / (1 - 2 * m)) * viewW;
      const y = ((c.y - m) / (1 - 2 * m)) * viewH;
      node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      node.classList.toggle('pinching', c.pinching);
      node.style.setProperty('--pinch', c.pinchAmount.toFixed(3));
      const ring = node.querySelector('.ring') as SVGCircleElement;
      const hold = s.holdKind ? s.holdProgress : 0;
      ring.style.strokeDashoffset = `${RING_C * (1 - hold)}`;
      node.dataset.hold = s.holdKind ?? '';
    }
    for (const [id, node] of this.cursors) {
      if (!seen.has(id)) {
        this.cursors.delete(id);
        node.classList.remove('visible');
        setTimeout(() => node.remove(), 400);
      }
    }
  }

  private clearCursors() {
    for (const node of this.cursors.values()) node.remove();
    this.cursors.clear();
  }
}
