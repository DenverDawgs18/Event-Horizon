import type { GestureStatus } from '../input/hands/gestures';
import type { TrackerPhase } from '../input/hands/handTracker';
import type { IntentBus } from '../input/intent';
import { STEPS, TutorialFlow, type StepId } from './tutorialFlow';

/* --------------------------------------------------------------------------
 * Animated illustrations (inline SVG + SMIL), drawn in the same visual
 * language as the on-screen hand cursor: cool blue = open, gold = pinching.
 * ------------------------------------------------------------------------ */

const HAND_OPEN =
  '<path d="M18 11V6a2 2 0 0 0-4 0v5"/><path d="M14 10V4a2 2 0 0 0-4 0v6"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8"/>' +
  '<path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>';
const HAND_FIST =
  '<path d="M18 11.5V9a2 2 0 0 0-2-2a2 2 0 0 0-2 2v1.4"/><path d="M14 10V8a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2"/>' +
  '<path d="M10 9.9V9a2 2 0 0 0-2-2a2 2 0 0 0-2 2v5"/><path d="M6 14a2 2 0 0 0-2-2a2 2 0 0 0-2 2"/>' +
  '<path d="M18 11a2 2 0 1 1 4 0v3a8 8 0 0 1-8 8h-4a8 8 0 0 1-8-8 2 2 0 1 1 4 0"/>';

const icon = (paths: string, x: number, y: number, s: number, cls = '') =>
  `<g class="icon ${cls}" transform="translate(${x} ${y}) scale(${s})">${paths}</g>`;

const holdRing = (cls: string) =>
  `<circle class="ring-bg" cx="80" cy="60" r="46"/>` +
  `<circle class="ring ${cls}" cx="80" cy="60" r="46" transform="rotate(-90 80 60)" stroke-dasharray="289" stroke-dashoffset="289">` +
  `<animate attributeName="stroke-dashoffset" values="289;289;0;0" keyTimes="0;0.15;0.65;1" dur="2.4s" repeatCount="indefinite"/></circle>`;

const blackHole = (cx: number, cy: number, r: number) =>
  `<g class="bh"><ellipse cx="${cx}" cy="${cy}" rx="${r * 2.1}" ry="${r * 0.45}" class="bh-disk"/>` +
  `<circle cx="${cx}" cy="${cy}" r="${r}" class="bh-core"/>` +
  `<path d="M${cx - r * 2.1} ${cy} A ${r * 2.1} ${r * 0.45} 0 0 0 ${cx + r * 2.1} ${cy}" class="bh-disk front"/></g>`;

const ART: Record<StepId, string> = {
  show:
    `<g>${icon(HAND_OPEN, 56, 30, 2.1)}` +
    `<animateTransform attributeName="transform" type="rotate" values="-8 80 90;8 80 90;-8 80 90" dur="2.2s" repeatCount="indefinite"/></g>` +
    `<circle cx="80" cy="60" r="52" class="scan"><animate attributeName="r" values="30;56" dur="2.2s" repeatCount="indefinite"/>` +
    `<animate attributeName="opacity" values="0.6;0" dur="2.2s" repeatCount="indefinite"/></circle>`,

  pinch:
    // Thumb and index "fingers" whose tips meet, then part.
    `<line class="finger" x1="46" y1="108" x2="64" y2="62"><animate attributeName="x2" values="64;77;77;64" keyTimes="0;0.4;0.7;1" dur="2.4s" repeatCount="indefinite"/>` +
    `<animate attributeName="y2" values="62;54;54;62" keyTimes="0;0.4;0.7;1" dur="2.4s" repeatCount="indefinite"/></line>` +
    `<line class="finger" x1="104" y1="110" x2="98" y2="40"><animate attributeName="x2" values="98;83;83;98" keyTimes="0;0.4;0.7;1" dur="2.4s" repeatCount="indefinite"/>` +
    `<animate attributeName="y2" values="40;52;52;40" keyTimes="0;0.4;0.7;1" dur="2.4s" repeatCount="indefinite"/></line>` +
    `<circle class="glow gold" cx="80" cy="53" r="16" opacity="0"><animate attributeName="opacity" values="0;0.95;0.95;0" keyTimes="0;0.4;0.7;1" dur="2.4s" repeatCount="indefinite"/></circle>` +
    `<circle class="tip" r="5" cx="64" cy="62"><animate attributeName="cx" values="64;77;77;64" keyTimes="0;0.4;0.7;1" dur="2.4s" repeatCount="indefinite"/>` +
    `<animate attributeName="cy" values="62;54;54;62" keyTimes="0;0.4;0.7;1" dur="2.4s" repeatCount="indefinite"/></circle>` +
    `<circle class="tip" r="5" cx="98" cy="40"><animate attributeName="cx" values="98;83;83;98" keyTimes="0;0.4;0.7;1" dur="2.4s" repeatCount="indefinite"/>` +
    `<animate attributeName="cy" values="40;52;52;40" keyTimes="0;0.4;0.7;1" dur="2.4s" repeatCount="indefinite"/></circle>`,

  drag:
    blackHole(80, 62, 11) +
    `<path id="eh-arc" d="M28 88 Q80 16 132 88" class="trail"/>` +
    `<path d="M126 76 L133 89 L119 86" class="arrowhead"/>` +
    `<circle class="glow gold" r="13"><animateMotion dur="2.6s" repeatCount="indefinite" keyPoints="0;1;1" keyTimes="0;0.75;1" calcMode="linear"><mpath href="#eh-arc"/></animateMotion></circle>` +
    `<circle class="tip gold" r="5"><animateMotion dur="2.6s" repeatCount="indefinite" keyPoints="0;1;1" keyTimes="0;0.75;1" calcMode="linear"><mpath href="#eh-arc"/></animateMotion></circle>`,

  zoom:
    `<g transform="translate(80 60)"><g><animateTransform attributeName="transform" type="scale" values="1;1.5;1" dur="2.6s" repeatCount="indefinite"/>` +
    blackHole(0, 0, 9) +
    `</g></g>` +
    ['L', 'R']
      .map((side) => {
        const [a, b] = side === 'L' ? [58, 22] : [102, 138];
        return (
          `<circle class="glow gold" r="12" cy="60"><animate attributeName="cx" values="${a};${b};${a}" dur="2.6s" repeatCount="indefinite"/></circle>` +
          `<circle class="tip gold" r="5" cy="60"><animate attributeName="cx" values="${a};${b};${a}" dur="2.6s" repeatCount="indefinite"/></circle>`
        );
      })
      .join('') +
    `<path d="M40 92 H18 M24 86 L18 92 L24 98 M120 92 H142 M136 86 L142 92 L136 98" class="arrowhead"/>`,

  fist: holdRing('warm') + icon(HAND_FIST, 56, 34, 2.0, 'warm'),

  palm: holdRing('cool') + icon(HAND_OPEN, 56, 34, 2.0),

  done:
    `<circle cx="80" cy="60" r="40" class="ring done-ring" stroke-dasharray="252" stroke-dashoffset="252" transform="rotate(-90 80 60)">` +
    `<animate attributeName="stroke-dashoffset" to="0" dur="0.8s" fill="freeze"/></circle>` +
    `<path d="M62 61 L75 74 L99 48" class="check" stroke-dasharray="60" stroke-dashoffset="60"><animate attributeName="stroke-dashoffset" to="0" begin="0.5s" dur="0.5s" fill="freeze"/></path>`,
};

const SUMMARY = [
  ['Pinch + move', 'orbit'],
  ['Two-hand pinch', 'zoom'],
  ['Fist (hold)', 'add mass'],
  ['Open palm (hold)', 'auto-orbit'],
];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement, text?: string) => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text) e.textContent = text;
  parent?.appendChild(e);
  return e;
};

/**
 * Interactive gesture coach: each step waits until you actually perform the
 * gesture (live progress from the recogniser), celebrates, then moves on.
 */
export class GestureTutorial {
  active = false;
  private flow = new TutorialFlow();
  private card: HTMLElement;
  private stepLabel: HTMLElement;
  private art: HTMLElement;
  private title: HTMLElement;
  private body: HTMLElement;
  private meter: HTMLElement;
  private meterLabel: HTMLElement;
  private meterFill: HTMLElement;
  private dots: HTMLElement;
  private summary: HTMLElement;
  private nextBtn: HTMLButtonElement;
  private shownIndex = -1;
  private shownSuccess = false;
  private camera: { phase: TrackerPhase; message?: string } = { phase: 'off' };

  constructor(
    parent: HTMLElement,
    bus: IntentBus,
    private onClose: () => void,
  ) {
    bus.subscribe((i) => {
      if (this.active) this.flow.onIntent(i);
    });

    this.card = el('section', 'tutorial', parent);
    this.card.setAttribute('aria-live', 'polite');
    const head = el('div', 'tutorial-head', this.card);
    el('span', 'tutorial-kicker', head, 'Gesture guide');
    this.stepLabel = el('span', 'tutorial-step', head);
    const close = el('button', 'tutorial-close', head) as HTMLButtonElement;
    close.type = 'button';
    close.setAttribute('aria-label', 'Close gesture guide');
    close.textContent = '×';
    close.addEventListener('click', () => this.close());

    this.art = el('div', 'tutorial-art', this.card);
    this.title = el('h2', 'tutorial-title', this.card);
    this.body = el('p', 'tutorial-body', this.card);
    this.summary = el('ul', 'tutorial-summary', this.card);
    for (const [g, a] of SUMMARY) {
      const li = el('li', '', this.summary);
      el('span', '', li, g);
      el('b', '', li, a);
    }

    this.meter = el('div', 'tutorial-meter', this.card);
    this.meterLabel = el('div', 'tutorial-meter-label', this.meter);
    const track = el('div', 'tutorial-meter-track', this.meter);
    this.meterFill = el('div', 'tutorial-meter-fill', track);

    const foot = el('div', 'tutorial-foot', this.card);
    this.dots = el('div', 'tutorial-dots', foot);
    for (let i = 0; i < STEPS.length - 1; i++) el('span', '', this.dots);
    this.nextBtn = el('button', 'tutorial-next', foot) as HTMLButtonElement;
    this.nextBtn.type = 'button';
    this.nextBtn.addEventListener('click', () => {
      if (this.flow.step.id === 'done') this.close();
      else this.flow.next();
    });
  }

  start() {
    this.flow.reset();
    this.shownIndex = -1;
    this.active = true;
    this.card.classList.add('visible');
  }

  close() {
    if (!this.active) return;
    this.active = false;
    this.card.classList.remove('visible');
    this.onClose();
  }

  toggle() {
    if (this.active) this.close();
    else this.start();
  }

  onStatus(s: GestureStatus) {
    this.flow.onStatus(s);
  }

  setCameraPhase(phase: TrackerPhase, message?: string) {
    this.camera = { phase, message };
  }

  /** Call once per frame (seconds). */
  tick(now: number) {
    if (!this.active) return;
    const v = this.flow.update(now);

    if (v.index !== this.shownIndex) {
      this.shownIndex = v.index;
      this.shownSuccess = false;
      this.card.classList.remove('success');
      const s = v.step;
      this.card.dataset.step = s.id;
      this.stepLabel.textContent = v.done ? '' : `${v.index + 1} / ${STEPS.length - 1}`;
      this.art.innerHTML = `<svg viewBox="0 0 160 120" aria-hidden="true">${ART[s.id]}</svg>`;
      this.title.textContent = s.title;
      this.body.textContent = s.body;
      this.nextBtn.textContent = v.done ? 'Done' : 'Skip step ›';
      this.summary.style.display = v.done ? '' : 'none';
      this.meter.style.display = v.done ? 'none' : '';
      [...this.dots.children].forEach((d, i) => {
        d.classList.toggle('done', i < v.index);
        d.classList.toggle('current', i === v.index);
      });
      // Restart the entry animation.
      this.card.classList.remove('enter');
      void this.card.offsetWidth;
      this.card.classList.add('enter');
    }

    if (v.success !== this.shownSuccess) {
      this.shownSuccess = v.success;
      this.card.classList.toggle('success', v.success);
    }
    this.meterFill.style.transform = `scaleX(${v.progress.toFixed(3)})`;

    let label = v.step.meter ?? '';
    if (v.success) label = 'Nice!';
    else if (this.camera.phase === 'starting') label = this.camera.message ?? 'Starting camera…';
    else if (this.camera.phase === 'error') label = this.camera.message ?? 'Camera unavailable';
    else if (this.camera.phase === 'off') label = 'Hand control is off: press H to turn it on';
    if (this.meterLabel.textContent !== label) this.meterLabel.textContent = label;
  }
}
