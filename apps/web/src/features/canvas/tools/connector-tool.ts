import type { ConnectorEndpoint } from '@board/contracts';
import type { Point } from '@board/canvas-engine';

import { canConnect } from '../model/connectors';
import { addConnector, attachableElementAt } from '../model/editor-commands';
import { columnAt } from '../model/entity-layout';
import { IDLE, useCanvasStore, useToolStore, useViewportStore } from '../stores';
import type { CanvasTool } from './types';

/** Drags shorter than this (screen px) without a target create nothing. */
const MIN_LENGTH_PX = 8;

/** The endpoint at `point`: attached to the element (and entity column) under it, or free. */
function endpointAt(point: Point, excludeId?: string | null): ConnectorEndpoint {
  const elementId = attachableElementAt(point, excludeId);
  const columnId = elementId ? columnAt(elementId, point) : null;
  return {
    elementId,
    anchor: 'auto',
    x: point.x,
    y: point.y,
    ...(columnId !== null ? { columnId } : {}),
  };
}

/**
 * The target endpoint at `point`, or null when the pointer is on the source entity but not on a row that makes a
 * self-relation (the same row, the header, or outside the rows): such a release creates nothing.
 */
function targetAt(point: Point, source: ConnectorEndpoint): ConnectorEndpoint | null {
  const target = endpointAt(point, source.elementId);
  if (target.elementId === null || target.elementId !== source.elementId) return target;
  return canConnect(source, target, useCanvasStore.getState().elements) ? target : null;
}

/**
 * Drag from an element (or empty canvas) to another element (or empty canvas). Ends dropped on elements attach to
 * them and follow them when they move (spec 24: ConnectorTool). On an entity, an end attaches to the column under
 * the pointer; two different columns of one entity make a self-relation.
 */
export const connectorTool: CanvasTool = {
  id: 'connector',
  cursor: 'crosshair',
  onPointerDown(ctx) {
    useToolStore.getState().setInteraction({
      mode: 'CONNECTING_ELEMENTS',
      source: endpointAt(ctx.world),
      current: ctx.world,
      targetId: null,
      targetColumnId: null,
    });
  },
  onPointerMove(ctx) {
    const { interaction, setInteraction } = useToolStore.getState();
    if (interaction.mode !== 'CONNECTING_ELEMENTS') return;
    const target = targetAt(ctx.world, interaction.source);
    setInteraction({
      ...interaction,
      current: ctx.world,
      targetId: target?.elementId ?? null,
      targetColumnId: target?.columnId ?? null,
    });
  },
  onPointerUp(ctx) {
    const tools = useToolStore.getState();
    const { interaction } = tools;
    if (interaction.mode !== 'CONNECTING_ELEMENTS') return;
    tools.setInteraction(IDLE);
    const target = targetAt(ctx.world, interaction.source);
    if (!target) return;
    const zoom = useViewportStore.getState().viewport.zoom;
    const length = Math.hypot(
      ctx.world.x - interaction.source.x,
      ctx.world.y - interaction.source.y,
    );
    if (!target.elementId && length * zoom < MIN_LENGTH_PX) return;
    addConnector(interaction.source, target);
    tools.setTool('select');
  },
};
