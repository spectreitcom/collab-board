import { type Point, rectFromPoints } from '@board/canvas-engine';

import { addElement } from '../model/editor-commands';
import {
  type BoxElementType,
  DEFAULT_SIZE,
  type ElementPreset,
  hasDerivedHeight,
} from '../model/element-model';
import { IDLE, type ToolId, useToolStore, useViewportStore } from '../stores';
import type { CanvasTool } from './types';

const CLICK_TOLERANCE = 4;

/** Shift while drawing keeps a 1:1 ratio. */
function drawnRect(origin: Point, current: Point, square: boolean) {
  if (!square) return rectFromPoints(origin, current);
  const side = Math.max(Math.abs(current.x - origin.x), Math.abs(current.y - origin.y));
  return rectFromPoints(origin, {
    x: origin.x + Math.sign(current.x - origin.x || 1) * side,
    y: origin.y + Math.sign(current.y - origin.y || 1) * side,
  });
}

/**
 * Click places an element with its default size centred on the pointer; dragging draws it. Afterwards the select
 * tool is active again and text-first elements open the text editor, entities and classes the name editor.
 */
export function createTool(
  id: ToolId,
  elementType: BoxElementType,
  preset?: Omit<ElementPreset, 'type'>,
): CanvasTool {
  return {
    id,
    cursor: 'crosshair',
    onPointerDown(ctx) {
      useToolStore
        .getState()
        .setInteraction({ mode: 'DRAWING', elementType, origin: ctx.world, current: ctx.world });
    },
    onPointerMove(ctx) {
      const { interaction, setInteraction } = useToolStore.getState();
      if (interaction.mode !== 'DRAWING') return;
      setInteraction({ ...interaction, current: ctx.world });
    },
    onPointerUp(ctx) {
      const tools = useToolStore.getState();
      const { interaction } = tools;
      if (interaction.mode !== 'DRAWING') return;
      const zoom = useViewportStore.getState().viewport.zoom;
      // An entity's or class's height is always derived, so a drag only chooses its width (and top-left corner).
      let rect = drawnRect(
        interaction.origin,
        ctx.world,
        ctx.shiftKey && !hasDerivedHeight(elementType),
      );
      if (Math.max(rect.width, rect.height) * zoom < CLICK_TOLERANCE) {
        const size = preset?.size ?? DEFAULT_SIZE[elementType];
        rect = {
          x: interaction.origin.x - size.width / 2,
          y: interaction.origin.y - size.height / 2,
          ...size,
        };
      }
      const element = addElement(elementType, rect, preset?.properties);
      tools.setTool('select');
      if (
        element &&
        (elementType === 'STICKY_NOTE' || elementType === 'TEXT' || preset?.editText)
      ) {
        tools.setInteraction({ mode: 'EDITING_TEXT', elementId: element.id });
      } else if (element && elementType === 'ENTITY') {
        tools.setInteraction({ mode: 'EDITING_ENTITY', elementId: element.id, target: 'name' });
      } else if (element && elementType === 'UML_CLASS') {
        tools.setInteraction({ mode: 'EDITING_UML_CLASS', elementId: element.id, target: 'name' });
      } else if (element && elementType === 'LIFELINE') {
        tools.setInteraction({ mode: 'EDITING_LIFELINE', elementId: element.id });
      } else {
        tools.setInteraction(IDLE);
      }
    },
  };
}
