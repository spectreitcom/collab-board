import { describe, expect, it } from 'vitest';

import { resolveWheel, type WheelInput } from './wheel';

const wheel = (input: Partial<WheelInput>): WheelInput => ({
  deltaX: 0,
  deltaY: 0,
  deltaMode: 0,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...input,
});

describe('resolveWheel', () => {
  it('pans with the plain mouse wheel instead of zooming', () => {
    expect(resolveWheel(wheel({ deltaY: 100 }))).toEqual({ type: 'pan', dx: -0, dy: -100 });
  });

  it('pans with two-finger trackpad scroll in both directions', () => {
    expect(resolveWheel(wheel({ deltaX: 12, deltaY: -4 }))).toEqual({
      type: 'pan',
      dx: -12,
      dy: 4,
    });
  });

  it('pans sideways with Shift + wheel', () => {
    expect(resolveWheel(wheel({ deltaY: 100, shiftKey: true }))).toEqual({
      type: 'pan',
      dx: -100,
      dy: 0,
    });
  });

  it('zooms only with Cmd (or Ctrl / a pinch) held', () => {
    const zoomIn = resolveWheel(wheel({ deltaY: -100, metaKey: true }));
    expect(zoomIn.type).toBe('zoom');
    expect(zoomIn.type === 'zoom' && zoomIn.factor).toBeGreaterThan(1);
    const pinchOut = resolveWheel(wheel({ deltaY: 4, ctrlKey: true }));
    expect(pinchOut.type === 'zoom' && pinchOut.factor).toBeLessThan(1);
  });

  it('zooms by a moderate step per mouse wheel notch and follows small trackpad deltas', () => {
    const notch = resolveWheel(wheel({ deltaY: -100, metaKey: true }));
    expect(notch.type === 'zoom' && notch.factor).toBeCloseTo(Math.exp(0.15));
    const pinch = resolveWheel(wheel({ deltaY: -10, ctrlKey: true }));
    expect(pinch.type === 'zoom' && pinch.factor).toBeCloseTo(Math.exp(0.1));
  });

  it('converts line deltas (Firefox) to pixels', () => {
    expect(resolveWheel(wheel({ deltaY: 3, deltaMode: 1 }))).toEqual({
      type: 'pan',
      dx: -0,
      dy: -48,
    });
  });
});
