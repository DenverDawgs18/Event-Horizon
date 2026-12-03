import type { ControlIntent, IntentBus } from './intent';

const keymap: Record<string, ControlIntent> = {
  d: { kind: 'toggle', target: 'debug', source: 'keyboard' },
  l: { kind: 'toggle', target: 'lensing', source: 'keyboard' },
  b: { kind: 'toggle', target: 'doppler', source: 'keyboard' },
  g: { kind: 'toggle', target: 'gravRedshift', source: 'keyboard' },
  k: { kind: 'toggle', target: 'disk', source: 'keyboard' },
  h: { kind: 'toggle', target: 'hands', source: 'keyboard' },
  t: { kind: 'toggle', target: 'tutorial', source: 'keyboard' },
  m: { kind: 'mass', action: 'up', source: 'keyboard' },
  n: { kind: 'mass', action: 'down', source: 'keyboard' },
  '1': { kind: 'quality', level: 0, source: 'keyboard' },
  '2': { kind: 'quality', level: 1, source: 'keyboard' },
  '3': { kind: 'quality', level: 2, source: 'keyboard' },
  ' ': { kind: 'autoOrbit', source: 'keyboard' },
};

export function attachKeyboardInput(bus: IntentBus, onHelp?: () => void): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    const key = e.key.toLowerCase();
    if (key === '?' || key === '/') {
      onHelp?.();
      return;
    }
    // Arrow keys: nudge orbit / zoom for keyboard-only demos.
    if (key.startsWith('arrow')) {
      e.preventDefault();
      const d = 0.04;
      if (key === 'arrowleft') bus.emit({ kind: 'grab', phase: 'move', dx: d, dy: 0, source: 'keyboard' });
      if (key === 'arrowright') bus.emit({ kind: 'grab', phase: 'move', dx: -d, dy: 0, source: 'keyboard' });
      if (key === 'arrowup') {
        bus.emit(e.shiftKey ? { kind: 'zoom', factor: 0.92, source: 'keyboard' } : { kind: 'grab', phase: 'move', dx: 0, dy: d, source: 'keyboard' });
      }
      if (key === 'arrowdown') {
        bus.emit(e.shiftKey ? { kind: 'zoom', factor: 1.08, source: 'keyboard' } : { kind: 'grab', phase: 'move', dx: 0, dy: -d, source: 'keyboard' });
      }
      return;
    }
    const intent = keymap[key];
    if (intent) {
      if (key === ' ') e.preventDefault();
      if (e.repeat && intent.kind !== 'mass') return;
      bus.emit(intent);
    }
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}
