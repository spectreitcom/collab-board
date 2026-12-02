import type { ConnectorEndpoint, EditableElementType, FreehandTool } from '@board/contracts';
import type { Point } from '@board/canvas-engine';
import { create } from 'zustand';

export type ToolId =
  | 'select'
  | 'hand'
  | 'sticky'
  | 'text'
  | 'rectangle'
  | 'ellipse'
  | 'diamond'
  | 'triangle'
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'connector'
  | 'frame';

/**
 * Explicit interaction state machine (spec section 24). Every gesture starts from IDLE and returns to it;
 * tools own the transitions, components only render the current state.
 */
export type InteractionState =
  | { mode: 'IDLE' }
  | { mode: 'SELECTING'; origin: Point; current: Point; additive: boolean; initial: string[] }
  | { mode: 'PANNING' }
  | { mode: 'DRAGGING' }
  | { mode: 'TRANSFORMING' }
  | { mode: 'DRAWING'; elementType: EditableElementType; origin: Point; current: Point }
  | { mode: 'DRAWING_PATH'; tool: FreehandTool; points: Point[] }
  | { mode: 'ERASING' }
  | {
      mode: 'CONNECTING_ELEMENTS';
      source: ConnectorEndpoint;
      current: Point;
      /** Element under the pointer the connector would attach to. */
      targetId: string | null;
    }
  | { mode: 'EDITING_TEXT'; elementId: string };

export const IDLE: InteractionState = { mode: 'IDLE' };

interface ToolState {
  activeTool: ToolId;
  /** Space held: temporary hand tool (spec section 25). */
  spacePressed: boolean;
  interaction: InteractionState;
  setTool: (tool: ToolId) => void;
  setSpacePressed: (pressed: boolean) => void;
  setInteraction: (interaction: InteractionState) => void;
  reset: () => void;
}

export const useToolStore = create<ToolState>()((set) => ({
  activeTool: 'select',
  spacePressed: false,
  interaction: IDLE,
  setTool: (activeTool) => set({ activeTool, interaction: IDLE }),
  setSpacePressed: (spacePressed) => set({ spacePressed }),
  setInteraction: (interaction) => set({ interaction }),
  reset: () => set({ activeTool: 'select', spacePressed: false, interaction: IDLE }),
}));

export function editingElementId(interaction: InteractionState): string | null {
  return interaction.mode === 'EDITING_TEXT' ? interaction.elementId : null;
}
