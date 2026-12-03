import {
  MAX_RELATIONSHIPS_PER_MAP,
  type MapPoint,
  RELATIONSHIP_LABEL_MAX_LENGTH,
} from '@board/contracts';
import {
  addBoundary,
  addFloating,
  addSummary,
  detach,
  type MindMapLayoutKind,
  moveFloating,
} from '@board/mindmap-engine';

import { type StructureSelection, useMindMapStore } from '../stores/mindmap-store';
import { useStructureToolStore } from '../stores/structure-tool-store';
import { canEditMap, edit, isFocusRoot } from './mindmap-commands';
import type { Controls } from './relationship-controls';

/*
 * Commands for relationships, boundaries, summaries and floating topics (spec MM3), shared by the keyboard, the
 * mouse, the context menu and the bottom tools. Like the topic commands, they are refused on read-only maps.
 */

const store = () => useMindMapStore.getState();
const tool = () => useStructureToolStore.getState();
const newId = () => crypto.randomUUID();
const layoutKind = (): MindMapLayoutKind => store().settings?.layout ?? 'MAP';
const belowLimit = () => Object.keys(store().relationships).length < MAX_RELATIONSHIPS_PER_MAP;

/** Turns the relationship tool on from the primary topic; false when there is none or the map is read-only or full. */
export function startRelationship(): boolean {
  const { primary, topics } = store();
  if (!canEditMap() || primary === null || !topics[primary] || !belowLimit()) return false;
  useStructureToolStore.setState({ relationshipFrom: primary });
  return true;
}

export function cancelRelationship(): void {
  if (tool().relationshipFrom !== null) useStructureToolStore.setState({ relationshipFrom: null });
}

/**
 * The click that ends the relationship tool: a relationship from its start topic to `to` (another topic) with the
 * given control offsets, then selected. The tool ends either way.
 */
export function addRelationshipTo(to: string, controls: Controls): boolean {
  const from = tool().relationshipFrom;
  cancelRelationship();
  if (from === null || from === to || !belowLimit()) return false;
  const id = newId();
  const created = edit((tree) =>
    tree.nodes.has(from) && tree.nodes.has(to)
      ? {
          relationships: {
            add: [{ id, fromTopicId: from, toTopicId: to, controls: [controls[0], controls[1]] }],
          },
          select: to,
          edit: false,
        }
      : null,
  );
  if (created) store().selectStructure({ kind: 'relationships', id });
  return created;
}

/** New control offsets of a relationship (a dragged handle), one change. */
export function setRelationshipControls(id: string, controls: Controls): void {
  if (!canEditMap()) return;
  store().updateRelationship(id, { controls: [{ ...controls[0] }, { ...controls[1] }] });
}

/** Deletes the selected relationship or boundary; the topic it started from (or its first member) is selected. */
export function deleteSelectedStructure(): boolean {
  const picked = store().structureSelection;
  if (!picked) return false;
  if (picked.kind === 'relationships') {
    const relationship = store().relationships[picked.id];
    return (
      !!relationship &&
      edit(() => ({
        relationships: { remove: [picked.id] },
        select: relationship.fromTopicId,
        edit: false,
      }))
    );
  }
  const boundary = store().boundaries[picked.id];
  return (
    !!boundary &&
    edit(() => ({
      ranges: { remove: [picked.id] },
      select: boundary.memberIds[0] ?? boundary.parentTopicId,
      edit: false,
    }))
  );
}

/** A boundary around the selected siblings; false unless they are siblings of one parent (one side in `MAP`). */
export const addBoundaryToSelection = (): boolean =>
  !focusSelected() && edit((tree) => addBoundary(tree, store().selection, newId(), layoutKind()));

/** A summary of the selected siblings with its summary topic, which starts being edited. */
export const addSummaryToSelection = (): boolean =>
  !focusSelected() &&
  edit((tree) => addSummary(tree, store().selection, newId(), newId(), layoutKind()));

/** The focus topic is selected: a range around it would belong to its parent, outside the focus. */
const focusSelected = (): boolean => store().selection.some(isFocusRoot);

/** A new floating topic centred at `position` (relative to the root's centre), which starts being edited. */
export const addFloatingTopic = (position: MapPoint): boolean =>
  edit((tree) => addFloating(tree, newId(), position));

/** Drag and drop to empty space: the topic becomes a floating topic centred at `position`. */
export const detachTopic = (id: string, position: MapPoint): boolean =>
  edit((tree) => detach(tree, id, position));

/** Drag and drop of a floating topic to empty space: it moves there. */
export const moveFloatingTopic = (id: string, position: MapPoint): boolean =>
  edit((tree) => moveFloating(tree, id, position));

const exists = (picked: StructureSelection) => !!store()[picked.kind][picked.id];

/** Opens the label editor of a relationship or the title editor of a boundary (and selects it). */
export function startEditingStructure(picked: StructureSelection): void {
  if (!canEditMap() || !exists(picked)) return;
  store().selectStructure(picked);
  useStructureToolStore.setState({ editing: { ...picked } });
}

/** Ends the label / title editor: the text is saved once, on commit (one change). */
export function commitStructureText(picked: StructureSelection, text: string): void {
  const editing = tool().editing;
  if (editing?.kind === picked.kind && editing.id === picked.id) cancelEditingStructure();
  if (!canEditMap() || !exists(picked)) return;
  if (picked.kind === 'relationships') {
    store().updateRelationship(picked.id, { label: text.slice(0, RELATIONSHIP_LABEL_MAX_LENGTH) });
  } else {
    store().renameBoundary(picked.id, text);
  }
}

export function cancelEditingStructure(): void {
  if (tool().editing !== null) useStructureToolStore.setState({ editing: null });
}
