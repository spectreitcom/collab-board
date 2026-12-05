import { useCanvasStore } from './canvas-store';
import { useMediaStore } from './media-store';
import { useSelectionStore } from './selection-store';
import { useSnapStore } from './snap-store';
import { useToolStore } from './tool-store';
import { useViewportStore } from './viewport-store';

export {
  type EditorSession,
  type ElementPatch,
  type CanvasChange,
  subscribeCanvasChanges,
  useCanvasStore,
} from './canvas-store';
export { type MediaTask, useMediaStore } from './media-store';
export { useSelectionStore } from './selection-store';
export { GRID_SIZE, useSnapStore } from './snap-store';
export { type SyncStatus, useSyncStore } from '~/lib/sync/sync-store';
export {
  editingElementId,
  editingEntity,
  editingLabel,
  editingLane,
  editingLifeline,
  editingUmlClass,
  type EntityEditTarget,
  isEditingElement,
  type BpmnToolId,
  type FlowchartToolId,
  IDLE,
  type InteractionState,
  type ToolId,
  type UmlClassEditTarget,
  useToolStore,
} from './tool-store';
export { type StrokeStyle, useToolStyleStore } from './tool-style-store';
export { useViewportStore, ZOOM_LIMITS } from './viewport-store';

/** Stores are module singletons; reset them when an editor mounts or unmounts. */
export function resetEditorStores(): void {
  useCanvasStore.getState().reset();
  useSelectionStore.getState().clear();
  useToolStore.getState().reset();
  useViewportStore.getState().reset();
  useMediaStore.getState().reset();
  useSnapStore.getState().setGuides([]);
}
