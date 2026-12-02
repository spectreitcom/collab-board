import type { CanvasElement } from '@board/contracts';
import {
  alignRects,
  type AlignMode,
  distributeRects,
  type DistributeAxis,
  type Placed,
  unionRects,
} from '@board/canvas-engine';

import { useCanvasStore, useSelectionStore } from '../stores';
import { editableSelection, newElementContext, translateEach } from './editor-commands';
import { createGroupElement } from './element-model';
import { frameAt, occupiedRect } from './hierarchy';

/*
 * Structural and arrangement commands (spec 10.10 GroupElements, UngroupElements, AlignElements,
 * DistributeElements). Each is one local change, so it is one undo step and one atomic batch.
 */

const canvas = () => useCanvasStore.getState();
const selection = () => useSelectionStore.getState();

/** Selected items that can be grouped or arranged: editable, not frames (frames are never grouped). */
function arrangeable(): CanvasElement[] {
  return editableSelection().filter((e) => e.type !== 'FRAME');
}

export function canGroupSelection(): boolean {
  return arrangeable().length >= 2;
}

export function canUngroupSelection(): boolean {
  return editableSelection().some((e) => e.type === 'GROUP');
}

/**
 * Ctrl/⌘ + G: the selected items become members of a new group. Items from one group or frame stay inside it;
 * items from different places form a top-level group (inside the frame under its centre, if any).
 */
export function groupSelection(): CanvasElement | null {
  const items = arrangeable();
  const context = newElementContext();
  if (items.length < 2 || !context) return null;
  const { elements, order } = canvas();
  const rects = items.map((e) => occupiedRect(elements, e.id)).filter((r) => r !== null);
  const bounds = unionRects(rects);
  if (!bounds) return null;
  const parents = new Set(items.map((e) => e.parentId));
  const parentId = parents.size === 1 ? [...parents][0]! : frameAt(elements, order, bounds);
  const group = createGroupElement(bounds, parentId, context);
  const states = new Map<string, CanvasElement | null>([[group.id, group]]);
  for (const item of items) states.set(item.id, { ...item, parentId: group.id });
  canvas().restoreStates(states);
  selection().select([group.id]);
  return group;
}

/** Ctrl/⌘ + Shift + G: selected groups are dissolved; their members move to the group's parent. */
export function ungroupSelection(): void {
  const groups = editableSelection().filter((e) => e.type === 'GROUP');
  if (groups.length === 0) return;
  const { elements } = canvas();
  const states = new Map<string, CanvasElement | null>();
  const members: string[] = [];
  const dissolved = new Set(groups.map((g) => g.id));
  for (const group of groups) {
    states.set(group.id, null);
    // A selected group nested in another dissolved group moves to the outer group's parent.
    let parentId = group.parentId;
    while (parentId !== null && dissolved.has(parentId)) parentId = elements[parentId]!.parentId;
    for (const element of Object.values(elements)) {
      if (element.parentId !== group.id || dissolved.has(element.id)) continue;
      states.set(element.id, { ...element, parentId });
      members.push(element.id);
    }
  }
  canvas().restoreStates(states);
  const others = selection().selectedIds.filter((id) => !dissolved.has(id));
  selection().select([...others, ...members]);
}

function placedSelection(): Placed[] {
  const { elements } = canvas();
  return arrangeable()
    .filter((e) => e.type !== 'CONNECTOR')
    .flatMap((e) => {
      const rect = occupiedRect(elements, e.id);
      return rect ? [{ id: e.id, rect }] : [];
    });
}

export function alignSelection(mode: AlignMode): void {
  translateEach(alignRects(placedSelection(), mode));
}

export function distributeSelection(axis: DistributeAxis): void {
  translateEach(distributeRects(placedSelection(), axis));
}

export function canAlignSelection(): boolean {
  return placedSelection().length >= 2;
}

export function canDistributeSelection(): boolean {
  return placedSelection().length >= 3;
}
