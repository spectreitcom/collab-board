import { screenToWorld } from '@board/canvas-engine';
import type Konva from 'konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import { useRef } from 'react';
import { Stage } from 'react-konva';

import { CollaboratorsLayer } from '~/features/collaboration/components/collaborators-layer';

import { useToolStore, useViewportStore } from '../../stores';
import { type CanvasTool, TOOLS, type ToolContext } from '../../tools';
import { ElementsLayer } from '../layers/elements-layer';
import { GridLayer } from '../layers/grid-layer';
import { SelectionLayer } from '../layers/selection-layer';

const WHEEL_ZOOM_SPEED = 0.0015;
const PINCH_ZOOM_SPEED = 0.01;

function targetElementId(target: Konva.Node): string | null {
  // Frame titles stand for their frame.
  if (target.hasName('frame-title'))
    return (target.getAttr('frameId') as string | undefined) ?? null;
  return target.findAncestor('.element', true)?.id() ?? null;
}

/**
 * Konva stage over the unbounded world. Pointer gestures go to the active tool (Space or the middle button
 * temporarily switch to the hand tool); moves and releases are tracked on the window so gestures survive leaving
 * the canvas.
 */
export function BoardStage() {
  const viewport = useViewportStore((s) => s.viewport);
  const screen = useViewportStore((s) => s.screen);
  const stageRef = useRef<Konva.Stage>(null);

  const contextFor = (event: PointerEvent, targetId: string | null): ToolContext | null => {
    const container = stageRef.current?.container();
    if (!container) return null;
    const bounds = container.getBoundingClientRect();
    const point = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    return {
      screen: point,
      world: screenToWorld(point, useViewportStore.getState().viewport),
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      targetId,
    };
  };

  const onPointerDown = (event: KonvaEventObject<PointerEvent>) => {
    const evt = event.evt;
    if (evt.button === 2) return;
    // Transformer handles drive their own gesture.
    if (event.target.findAncestor('.transformer', true)) return;
    // Clicking the canvas ends text editing (the textarea commits on blur).
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();

    const tools = useToolStore.getState();
    const tool: CanvasTool =
      evt.button === 1 || tools.spacePressed ? TOOLS.hand : TOOLS[tools.activeTool];
    const start = contextFor(evt, targetElementId(event.target));
    if (!start) return;
    tool.onPointerDown(start);

    const onMove = (e: PointerEvent) => {
      const ctx = contextFor(e, null);
      if (ctx) tool.onPointerMove(ctx);
    };
    const onUp = (e: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      const ctx = contextFor(e, null);
      if (ctx) tool.onPointerUp(ctx);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const onWheel = (event: KonvaEventObject<WheelEvent>) => {
    const evt = event.evt;
    evt.preventDefault();
    const anchor = stageRef.current?.getPointerPosition();
    if (!anchor) return;
    const store = useViewportStore.getState();
    if (evt.ctrlKey || evt.metaKey) {
      // Trackpad pinch (and Ctrl + wheel).
      store.zoomAtPoint(anchor, Math.exp(-evt.deltaY * PINCH_ZOOM_SPEED));
    } else if (evt.deltaX !== 0 || evt.shiftKey) {
      // Two-finger trackpad scroll or Shift + wheel pans.
      store.pan({
        x: -(evt.shiftKey ? evt.deltaY : evt.deltaX),
        y: evt.shiftKey ? 0 : -evt.deltaY,
      });
    } else {
      // Mouse wheel zooms relative to the cursor (spec section 23).
      store.zoomAtPoint(anchor, Math.exp(-evt.deltaY * WHEEL_ZOOM_SPEED));
    }
  };

  return (
    <Stage
      ref={stageRef}
      width={screen.width}
      height={screen.height}
      x={viewport.x}
      y={viewport.y}
      scaleX={viewport.zoom}
      scaleY={viewport.zoom}
      onPointerDown={onPointerDown}
      onWheel={onWheel}
    >
      <GridLayer />
      <ElementsLayer />
      <SelectionLayer />
      <CollaboratorsLayer />
    </Stage>
  );
}
