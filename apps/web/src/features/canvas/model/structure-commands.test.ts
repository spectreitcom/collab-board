import { beforeEach, describe, expect, it } from 'vitest';

import { connectHistory, undo } from '../history/history-store';
import { resetEditorStores, useCanvasStore, useSelectionStore } from '../stores';
import { TOOLS, type ToolContext } from '../tools';
import {
  alignSelection,
  distributeSelection,
  groupSelection,
  ungroupSelection,
} from './arrange-commands';
import { parseClipboard, pasteElements, serializeSelection } from './clipboard';
import {
  activateElement,
  addElement,
  addFrame,
  deleteSelection,
  duplicateSelection,
  nudgeSelection,
  selectAll,
  setSelectionLocked,
  translateElements,
  updateSelection,
} from './editor-commands';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

function start() {
  resetEditorStores();
  useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: true });
}

const el = (id: string) => useCanvasStore.getState().elements[id];
const all = () => Object.values(useCanvasStore.getState().elements);
const select = (ids: string[]) => useSelectionStore.getState().select(ids);
const selected = () => useSelectionStore.getState().selectedIds;
const rect = (x: number, y: number, width = 100, height = 100) =>
  addElement('RECTANGLE', { x, y, width, height })!;

const at = (x: number, y: number, targetId: string | null = null): ToolContext => ({
  screen: { x, y },
  world: { x, y },
  shiftKey: false,
  altKey: false,
  targetId,
});

describe('groups', () => {
  beforeEach(start);

  it('groups the selection into a group sized to its members, and ungroups it', () => {
    const a = rect(0, 0);
    const b = rect(200, 50);
    select([a.id, b.id]);
    const group = groupSelection()!;
    expect(el(group.id)).toMatchObject({ type: 'GROUP', x: 0, y: 0, width: 300, height: 150 });
    expect(el(a.id)?.parentId).toBe(group.id);
    expect(selected()).toEqual([group.id]);

    ungroupSelection();
    expect(el(group.id)).toBeUndefined();
    expect(el(a.id)?.parentId).toBeNull();
    expect(selected().sort()).toEqual([a.id, b.id].sort());
  });

  it('moves members with the group and keeps the group box in sync', () => {
    const a = rect(0, 0);
    const b = rect(200, 0);
    select([a.id, b.id]);
    const group = groupSelection()!;
    nudgeSelection(10, 5);
    expect(el(a.id)).toMatchObject({ x: 10, y: 5 });
    expect(el(b.id)).toMatchObject({ x: 210, y: 5 });
    expect(el(group.id)).toMatchObject({ x: 10, y: 5, width: 300 });
  });

  it('a click selects the whole group, a double click selects inside it', () => {
    const a = rect(0, 0);
    const b = rect(200, 0);
    select([a.id, b.id]);
    const group = groupSelection()!;
    useSelectionStore.getState().clear();
    TOOLS.select.onPointerDown(at(10, 10, a.id));
    expect(selected()).toEqual([group.id]);
    activateElement(a.id);
    expect(selected()).toEqual([a.id]);
  });

  it('deletes the members with the group, and the group with its last members', () => {
    const a = rect(0, 0);
    const b = rect(200, 0);
    const c = rect(400, 0);
    select([a.id, b.id]);
    const group = groupSelection()!;
    deleteSelection();
    expect(all().map((e) => e.id)).toEqual([c.id]);

    const d = rect(0, 0);
    const e = rect(200, 0);
    select([d.id, e.id]);
    const second = groupSelection()!;
    select([d.id, e.id]);
    deleteSelection();
    expect(el(second.id)).toBeUndefined();
    expect(el(group.id)).toBeUndefined();
  });

  it('locking a group locks its members; styles go to the members', () => {
    const a = rect(0, 0);
    const b = rect(200, 0);
    select([a.id, b.id]);
    groupSelection();
    updateSelection({ opacity: 0.5 });
    expect(el(a.id)?.opacity).toBe(0.5);
    setSelectionLocked(true);
    nudgeSelection(10, 0);
    expect(el(a.id)?.x).toBe(0);
  });

  it('duplicates a group with new members', () => {
    const a = rect(0, 0);
    const b = rect(200, 0);
    select([a.id, b.id]);
    const group = groupSelection()!;
    duplicateSelection();
    const [copy] = selected();
    expect(copy).not.toBe(group.id);
    const members = all().filter((e) => e.parentId === copy);
    expect(members.map((m) => m.x).sort((x, y) => x - y)).toEqual([24, 224]);
  });

  it('grouping and ungrouping are single undo steps', () => {
    const stop = connectHistory();
    const a = rect(0, 0);
    const b = rect(200, 0);
    select([a.id, b.id]);
    const group = groupSelection()!;
    undo();
    expect(el(group.id)).toBeUndefined();
    expect(el(a.id)?.parentId).toBeNull();
    stop();
  });
});

describe('frames', () => {
  beforeEach(start);

  it('captures elements under a new frame, moves them with it and releases dragged-out ones', () => {
    const inside = rect(100, 100);
    const outside = rect(2_000, 0);
    const frame = addFrame({ x: 0, y: 0, width: 800, height: 600 })!;
    expect(el(frame.id)).toMatchObject({ type: 'FRAME', properties: { title: 'Frame 1' } });
    expect(el(inside.id)?.parentId).toBe(frame.id);
    expect(el(outside.id)?.parentId).toBeNull();

    select([frame.id]);
    nudgeSelection(50, 0);
    expect(el(inside.id)?.x).toBe(150);

    translateElements([inside.id], 2_000, 0);
    expect(el(inside.id)?.parentId).toBeNull();
    translateElements([outside.id], -1_900, 100);
    expect(el(outside.id)?.parentId).toBe(frame.id);
  });

  it('new elements placed in a frame join it; frames render below everything', () => {
    const frame = addFrame({ x: 0, y: 0, width: 400, height: 400 })!;
    const note = addElement('STICKY_NOTE', { x: 50, y: 50, width: 100, height: 100 })!;
    expect(el(note.id)?.parentId).toBe(frame.id);
    const later = addFrame({ x: 1_000, y: 0, width: 400, height: 400 })!;
    expect(useCanvasStore.getState().order).toEqual([frame.id, later.id, note.id]);
  });

  it('deleting a frame deletes its contents; select all takes top-level items only', () => {
    rect(100, 100);
    const loose = rect(2_000, 0);
    const frame = addFrame({ x: 0, y: 0, width: 800, height: 600 })!;
    selectAll();
    expect(selected().sort()).toEqual([loose.id, frame.id].sort());
    select([frame.id]);
    deleteSelection();
    expect(all().map((e) => e.id)).toEqual([loose.id]);
  });
});

describe('align and distribute', () => {
  beforeEach(start);

  it('aligns and distributes the selection, moving groups as a whole', () => {
    const a = rect(0, 0);
    const b = rect(300, 40);
    const c = rect(1_000, 80);
    select([a.id, b.id, c.id]);
    alignSelection('top');
    expect([a, b, c].map((e) => el(e.id)?.y)).toEqual([0, 0, 0]);
    distributeSelection('horizontal');
    expect(el(b.id)?.x).toBe(500);
  });
});

describe('clipboard', () => {
  beforeEach(start);

  it('copies the selection with group members and pastes fresh copies at a point', () => {
    const a = rect(0, 0);
    const b = rect(200, 0);
    select([a.id, b.id]);
    const group = groupSelection()!;
    const text = serializeSelection()!;
    const content = parseClipboard(text)!;
    expect(content.elements.map((e) => e.id).sort()).toEqual([a.id, b.id, group.id].sort());

    const roots = pasteElements(content, { x: 1_150, y: 550 }, { x: 0, y: 0 });
    expect(roots).toHaveLength(1);
    const pasted = el(roots[0]!)!;
    expect(pasted).toMatchObject({ type: 'GROUP', x: 1_000, y: 500, width: 300 });
    expect(all()).toHaveLength(6);
  });

  it('pastes next to the originals without a pointer, and ignores foreign text', () => {
    const a = rect(0, 0);
    select([a.id]);
    const content = parseClipboard(serializeSelection()!)!;
    const [copy] = pasteElements(content, null, { x: 0, y: 0 });
    expect(el(copy!)).toMatchObject({ x: 24, y: 24 });
    expect(parseClipboard('hello')).toBeNull();
    expect(parseClipboard('{"kind":"board-elements","version":2}')).toBeNull();
  });
});
