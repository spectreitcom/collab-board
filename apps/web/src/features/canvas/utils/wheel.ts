const WHEEL_ZOOM_SPEED = 0.0015;
const PINCH_ZOOM_SPEED = 0.01;
const LINE_HEIGHT_PX = 16;
/** Wheel deltas below this (px) come from a trackpad or a smooth-scrolling device. */
const TRACKPAD_DELTA = 50;

export interface WheelInput {
  deltaX: number;
  deltaY: number;
  /** `WheelEvent.deltaMode`: 0 pixels, 1 lines (Firefox mouse wheels). */
  deltaMode: number;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

export type WheelAction =
  { type: 'zoom'; factor: number } | { type: 'pan'; dx: number; dy: number };

/**
 * Wheel and trackpad gestures over the canvas: the board zooms (around the cursor) only with ⌘ — Ctrl on other
 * systems — held; trackpad pinches arrive as Ctrl + wheel. Otherwise the wheel and two-finger scroll pan, Shift +
 * wheel pans sideways.
 */
export function resolveWheel(input: WheelInput): WheelAction {
  const scale = input.deltaMode === 1 ? LINE_HEIGHT_PX : 1;
  const dx = input.deltaX * scale;
  const dy = input.deltaY * scale;
  if (input.metaKey || input.ctrlKey) {
    // Trackpads send many small deltas, mouse wheels a few large steps.
    const speed = Math.abs(dy) < TRACKPAD_DELTA ? PINCH_ZOOM_SPEED : WHEEL_ZOOM_SPEED;
    return { type: 'zoom', factor: Math.exp(-dy * speed) };
  }
  if (input.shiftKey && dx === 0) return { type: 'pan', dx: -dy, dy: 0 };
  return { type: 'pan', dx: -dx, dy: -dy };
}
