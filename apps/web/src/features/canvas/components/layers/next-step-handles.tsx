import { type AnchorSide, anchorPoint, type Box, type Point } from '@board/canvas-engine';
import type Konva from 'konva';
import { memo } from 'react';
import { Circle, Group, Line } from 'react-konva';

import { addNextStep } from '../../model/editor-commands';
import { isNextStepSource, toBox } from '../../model/element-model';
import { type ElementMap, isEffectivelyLocked } from '../../model/hierarchy';
import { useCanvasStore, useSelectionStore, useToolStore, useViewportStore } from '../../stores';

const ACCENT = '#2563eb';
/** On-screen sizes in pixels; divided by the zoom to get world units. */
const HANDLE_RADIUS = 10;
const HANDLE_GAP = 16;
/** Handles are hidden when the shortest edge is smaller than this on screen. */
const MIN_EDGE_ON_SCREEN = 40;
const SIDES: AnchorSide[] = ['top', 'right', 'bottom', 'left'];
const OUTWARD: Record<AnchorSide, Point> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

/** Centres of the four "+" handles, or null when the box is too small on screen or rotated. */
export function nextStepHandleCentres(box: Box, zoom: number): Record<AnchorSide, Point> | null {
  if (box.rotation !== 0 || Math.min(box.width, box.height) * zoom < MIN_EDGE_ON_SCREEN) {
    return null;
  }
  const distance = (HANDLE_GAP + HANDLE_RADIUS) / zoom;
  const centre = (side: AnchorSide): Point => {
    const edge = anchorPoint(box, side);
    return { x: edge.x + OUTWARD[side].x * distance, y: edge.y + OUTWARD[side].y * distance };
  };
  return {
    top: centre('top'),
    right: centre('right'),
    bottom: centre('bottom'),
    left: centre('left'),
  };
}

/** Id of the element that should show next-step handles, or null (spec: single, unlocked, idle). */
export function nextStepHandleSource(input: {
  elements: ElementMap;
  selectedIds: readonly string[];
  canEdit: boolean;
  interactionMode: string;
}): string | null {
  const { elements, selectedIds, canEdit, interactionMode } = input;
  if (!canEdit || interactionMode !== 'IDLE' || selectedIds.length !== 1) return null;
  const id = selectedIds[0]!;
  const element = elements[id];
  if (!element || !element.visible || element.rotation !== 0) return null;
  if (!isNextStepSource(element.type) || isEffectivelyLocked(elements, id)) return null;
  return id;
}

/** "+" buttons around a single selected flowchart-capable element; each adds a connected next step. */
export const NextStepHandles = memo(function NextStepHandles() {
  const canEdit = useCanvasStore((s) => s.session?.canEdit ?? false);
  const selectedIds = useSelectionStore((s) => s.selectedIds);
  const interactionMode = useToolStore((s) => s.interaction.mode);
  const zoom = useViewportStore((s) => s.viewport.zoom);
  const elements = useCanvasStore((s) => s.elements);
  const id = nextStepHandleSource({ elements, selectedIds, canEdit, interactionMode });
  const element = id ? elements[id] : undefined;
  if (!id || !element) return null;
  const centres = nextStepHandleCentres(toBox(element), zoom);
  if (!centres) return null;
  const arm = 5 / zoom;

  const setCursor = (event: Konva.KonvaEventObject<MouseEvent>, cursor: string) => {
    const container = event.target.getStage()?.container();
    if (container) container.style.cursor = cursor;
  };

  return (
    <>
      {SIDES.map((side) => (
        <Group
          key={side}
          name="next-step-handle"
          x={centres[side].x}
          y={centres[side].y}
          onPointerDown={(event) => {
            event.cancelBubble = true;
          }}
          onClick={() => addNextStep(id, side)}
          onTap={() => addNextStep(id, side)}
          onMouseEnter={(event) => setCursor(event, 'pointer')}
          onMouseLeave={(event) => setCursor(event, '')}
        >
          <Circle
            radius={HANDLE_RADIUS / zoom}
            fill="#ffffff"
            stroke={ACCENT}
            strokeWidth={1.5 / zoom}
          />
          <Line points={[-arm, 0, arm, 0]} stroke={ACCENT} strokeWidth={1.5 / zoom} />
          <Line points={[0, -arm, 0, arm]} stroke={ACCENT} strokeWidth={1.5 / zoom} />
        </Group>
      ))}
    </>
  );
});
