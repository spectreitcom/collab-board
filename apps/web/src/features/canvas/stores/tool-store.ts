import type {
  ConnectorEndpoint,
  ConnectorLabelSlot,
  EditableElementType,
  FreehandTool,
} from '@board/contracts';
import type { Point } from '@board/canvas-engine';
import { create } from 'zustand';

export type FlowchartToolId = 'terminator' | 'parallelogram' | 'subprocess' | 'preparation';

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
  | 'frame'
  | 'entity'
  | 'uml-class'
  | 'uml-state'
  | 'uml-initial'
  | 'uml-final'
  | 'uml-choice'
  | 'uml-fork'
  | 'uml-lifeline'
  | 'uml-actor'
  | 'comment'
  | BpmnToolId
  | FlowchartToolId;

/** BPMN menu tools (spec 8b.5): seven shape presets and the pool. */
export type BpmnToolId =
  | 'bpmn-task'
  | 'bpmn-start'
  | 'bpmn-intermediate'
  | 'bpmn-end'
  | 'bpmn-exclusive'
  | 'bpmn-parallel'
  | 'bpmn-inclusive'
  | 'bpmn-pool';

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
      /** Entity column (row) under the pointer the connector would attach to. */
      targetColumnId: string | null;
    }
  | { mode: 'EDITING_TEXT'; elementId: string }
  | { mode: 'EDITING_LABEL'; elementId: string; slot: ConnectorLabelSlot }
  | { mode: 'EDITING_ENTITY'; elementId: string; target: EntityEditTarget }
  | { mode: 'EDITING_UML_CLASS'; elementId: string; target: UmlClassEditTarget }
  | { mode: 'EDITING_LIFELINE'; elementId: string }
  | { mode: 'EDITING_LANE'; elementId: string; laneId: string };

/** The entity name (header) or one cell of a column row. */
export type EntityEditTarget = 'name' | { columnId: string; cell: 'name' | 'type' };

/**
 * The class name (header), one member line, or a new member to insert into a compartment (after a member, or at the
 * end when `after` is null); the editor creates an inserted member and then edits it.
 */
export type UmlClassEditTarget =
  'name' | { memberId: string } | { insertInto: 'attributes' | 'methods'; after: string | null };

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

/** The connector label being edited; returns the interaction itself so it is stable as a store selector. */
export function editingLabel(
  interaction: InteractionState,
): Extract<InteractionState, { mode: 'EDITING_LABEL' }> | null {
  return interaction.mode === 'EDITING_LABEL' ? interaction : null;
}

export function editingElementId(interaction: InteractionState): string | null {
  return interaction.mode === 'EDITING_TEXT' ? interaction.elementId : null;
}

/** The entity cell being edited; returns the interaction itself so it is stable as a store selector. */
export function editingEntity(
  interaction: InteractionState,
): Extract<InteractionState, { mode: 'EDITING_ENTITY' }> | null {
  return interaction.mode === 'EDITING_ENTITY' ? interaction : null;
}

/** The class line being edited; returns the interaction itself so it is stable as a store selector. */
export function editingUmlClass(
  interaction: InteractionState,
): Extract<InteractionState, { mode: 'EDITING_UML_CLASS' }> | null {
  return interaction.mode === 'EDITING_UML_CLASS' ? interaction : null;
}

/** Whether the element `id` has an in-place editor open (text, entity cell or class line). */
export function isEditingElement(interaction: InteractionState, id: string): boolean {
  return (
    (interaction.mode === 'EDITING_TEXT' ||
      interaction.mode === 'EDITING_ENTITY' ||
      interaction.mode === 'EDITING_UML_CLASS' ||
      interaction.mode === 'EDITING_LIFELINE' ||
      interaction.mode === 'EDITING_LANE') &&
    interaction.elementId === id
  );
}

/** The pool lane whose name is being edited; returns the interaction itself (stable as a store selector). */
export function editingLane(
  interaction: InteractionState,
): Extract<InteractionState, { mode: 'EDITING_LANE' }> | null {
  return interaction.mode === 'EDITING_LANE' ? interaction : null;
}

/** The lifeline whose name is being edited; returns the interaction itself so it is stable as a store selector. */
export function editingLifeline(
  interaction: InteractionState,
): Extract<InteractionState, { mode: 'EDITING_LIFELINE' }> | null {
  return interaction.mode === 'EDITING_LIFELINE' ? interaction : null;
}
