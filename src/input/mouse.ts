import type { IntentBus } from './intent';

/**
 * Mouse / touch fallback: drag to orbit (with momentum), wheel or two-finger
 * pinch to zoom, double-click to resume the idle auto-orbit.
 */
export function attachPointerInput(el: HTMLElement, bus: IntentBus): () => void {
  const pointers = new Map<number, { x: number; y: number }>();
  let grabbing = false;
  let pinchDist = 0;

  const h = () => Math.max(el.clientHeight, 1);

  const pinchDistance = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    el.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const source = e.pointerType === 'touch' ? 'touch' : 'mouse';
    if (pointers.size === 1) {
      grabbing = true;
      bus.emit({ kind: 'grab', phase: 'start', dx: 0, dy: 0, source });
    } else if (pointers.size === 2) {
      if (grabbing) bus.emit({ kind: 'grab', phase: 'end', dx: 0, dy: 0, source });
      grabbing = false;
      pinchDist = pinchDistance();
    }
  };

  const onMove = (e: PointerEvent) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    const source = e.pointerType === 'touch' ? 'touch' : 'mouse';
    if (pointers.size === 1 && grabbing) {
      bus.emit({ kind: 'grab', phase: 'move', dx: dx / h(), dy: dy / h(), source });
    } else if (pointers.size === 2) {
      const d = pinchDistance();
      if (pinchDist > 0 && d > 0) bus.emit({ kind: 'zoom', factor: pinchDist / d, source });
      pinchDist = d;
    }
  };

  const onUp = (e: PointerEvent) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    const source = e.pointerType === 'touch' ? 'touch' : 'mouse';
    if (grabbing && pointers.size === 0) {
      grabbing = false;
      bus.emit({ kind: 'grab', phase: 'end', dx: 0, dy: 0, source });
    }
    if (pointers.size < 2) pinchDist = 0;
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    bus.emit({ kind: 'zoom', factor: Math.exp(e.deltaY * unit * 0.0012), source: 'mouse' });
  };

  const onDbl = () => bus.emit({ kind: 'autoOrbit', source: 'mouse' });

  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onUp);
  el.addEventListener('wheel', onWheel, { passive: false });
  el.addEventListener('dblclick', onDbl);
  return () => {
    el.removeEventListener('pointerdown', onDown);
    el.removeEventListener('pointermove', onMove);
    el.removeEventListener('pointerup', onUp);
    el.removeEventListener('pointercancel', onUp);
    el.removeEventListener('wheel', onWheel);
    el.removeEventListener('dblclick', onDbl);
  };
}
