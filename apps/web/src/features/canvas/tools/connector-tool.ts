import type { ConnectorEndpoint } from '@board/contracts';

import { addConnector, attachableElementAt } from '../model/editor-commands';
import { IDLE, useToolStore, useViewportStore } from '../stores';
import type { CanvasTool } from './types';

/** Drags shorter than this (screen px) without a target create nothing. */
const MIN_LENGTH_PX = 8;

/**
 * Drag from an element (or empty canvas) to another element (or empty canvas). Ends dropped on elements attach to
 * them and follow them when they move (spec 24: ConnectorTool).
 */
export const connectorTool: CanvasTool = {
  id: 'connector',
  cursor: 'crosshair',
  onPointerDown(ctx) {
    const sourceId = attachableElementAt(ctx.world);
    const source: ConnectorEndpoint = {
      elementId: sourceId,
      anchor: 'auto',
      x: ctx.world.x,
      y: ctx.world.y,
    };
    useToolStore
      .getState()
      .setInteraction({ mode: 'CONNECTING_ELEMENTS', source, current: ctx.world, targetId: null });
  },
  onPointerMove(ctx) {
    const { interaction, setInteraction } = useToolStore.getState();
    if (interaction.mode !== 'CONNECTING_ELEMENTS') return;
    const targetId = attachableElementAt(ctx.world, interaction.source.elementId);
    setInteraction({ ...interaction, current: ctx.world, targetId });
  },
  onPointerUp(ctx) {
    const tools = useToolStore.getState();
    const { interaction } = tools;
    if (interaction.mode !== 'CONNECTING_ELEMENTS') return;
    tools.setInteraction(IDLE);
    const targetId = attachableElementAt(ctx.world, interaction.source.elementId);
    const zoom = useViewportStore.getState().viewport.zoom;
    const length = Math.hypot(
      ctx.world.x - interaction.source.x,
      ctx.world.y - interaction.source.y,
    );
    if (!targetId && length * zoom < MIN_LENGTH_PX) return;
    addConnector(interaction.source, {
      elementId: targetId,
      anchor: 'auto',
      x: ctx.world.x,
      y: ctx.world.y,
    });
    tools.setTool('select');
  },
};
