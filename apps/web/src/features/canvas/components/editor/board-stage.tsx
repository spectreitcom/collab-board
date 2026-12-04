import { screenToWorld } from '@board/canvas-engine';
import type Konva from 'konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import { useRef } from 'react';
import { Stage } from 'react-konva';

import { CollaboratorsLayer } from '~/features/collaboration/components/collaborators-layer';

import { selectForContextMenu } from '../../model/editor-commands';
import { useToolStore, useViewportStore } from '../../stores';
import { type CanvasTool, TOOLS, type ToolContext } from '../../tools';
import { resolveWheel } from '../../utils/wheel';
import { ElementsLayer } from '../layers/elements-layer';
import { GridLayer } from '../layers/grid-layer';
import { SelectionLayer } from '../layers/selection-layer';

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
    if (evt.button === 2) {
      // The context menu opens next (contextmenu event); it acts on the clicked item.
      if (useToolStore.getState().interaction.mode === 'IDLE') {
        selectForContextMenu(targetElementId(event.target));
      }
      return;
    }
    // Transformer handles drive their own gesture.
    if (event.target.findAncestor('.transformer', true)) return;
    // The next-step "+" buttons act on click.
    if (event.target.findAncestor('.next-step-handle', true)) return;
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
    event.evt.preventDefault();
    const anchor = stageRef.current?.getPointerPosition();
    if (!anchor) return;
    const store = useViewportStore.getState();
    const action = resolveWheel(event.evt);
    if (action.type === 'zoom') store.zoomAtPoint(anchor, action.factor);
    else store.pan({ x: action.dx, y: action.dy });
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
