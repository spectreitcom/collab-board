import { beforeEach, describe, expect, it } from 'vitest';

import {
  resetEditorStores,
  useCanvasStore,
  useSelectionStore,
  useToolStore,
  useViewportStore,
} from '../stores';
import { TOOLS, type ToolContext } from '../tools';
import {
  addElement,
  cancel,
  commitText,
  deleteSelection,
  duplicateSelection,
  nudgeSelection,
  orderedElements,
  reorderSelection,
  selectAll,
  setSelectionLocked,
  setTool,
  startTextEditing,
  updateSelection,
} from './editor-commands';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

function start(canEdit = true) {
  resetEditorStores();
  useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit });
}

const at = (x: number, y: number, extra: Partial<ToolContext> = {}): ToolContext => ({
  screen: { x, y },
  world: { x, y },
  shiftKey: false,
  altKey: false,
  targetId: null,
  ...extra,
});

const ids = () => orderedElements().map((e) => e.id);
const selected = () => useSelectionStore.getState().selectedIds;

describe('editor commands', () => {
  beforeEach(() => start());

  it('adds elements on top and selects them', () => {
    const a = addElement('RECTANGLE', { x: 0, y: 0, width: 50, height: 50 })!;
    const b = addElement('ELLIPSE', { x: 10, y: 10, width: 50, height: 50 })!;
    expect(ids()).toEqual([a.id, b.id]);
    expect(selected()).toEqual([b.id]);
  });

  it('changes nothing on a read-only board', () => {
    start(false);
    expect(addElement('STICKY_NOTE', { x: 0, y: 0, width: 50, height: 50 })).toBeNull();
    setTool('sticky');
    expect(useToolStore.getState().activeTool).toBe('select');
    setTool('hand');
    expect(useToolStore.getState().activeTool).toBe('hand');
  });

  it('skips locked elements when editing the selection, but can unlock them', () => {
    const a = addElement('RECTANGLE', { x: 0, y: 0, width: 50, height: 50 })!;
    const b = addElement('RECTANGLE', { x: 100, y: 0, width: 50, height: 50 })!;
    useSelectionStore.getState().select([a.id]);
    setSelectionLocked(true);
    useSelectionStore.getState().select([a.id, b.id]);
    nudgeSelection(5, 0);
    const { elements } = useCanvasStore.getState();
    expect(elements[a.id]!.x).toBe(0);
    expect(elements[b.id]!.x).toBe(105);
    deleteSelection();
    expect(ids()).toEqual([a.id]);
    setSelectionLocked(false);
    expect(useCanvasStore.getState().elements[a.id]!.locked).toBe(false);
  });

  it('reorders the selection with fractional keys', () => {
    const a = addElement('RECTANGLE', { x: 0, y: 0, width: 50, height: 50 })!;
    const b = addElement('RECTANGLE', { x: 0, y: 0, width: 50, height: 50 })!;
    const c = addElement('RECTANGLE', { x: 0, y: 0, width: 50, height: 50 })!;
    useSelectionStore.getState().select([a.id]);
    reorderSelection('front');
    expect(ids()).toEqual([b.id, c.id, a.id]);
    reorderSelection('backward');
    expect(ids()).toEqual([b.id, a.id, c.id]);
  });

  it('duplicates with an offset, above everything, and selects the copies', () => {
    const a = addElement('STICKY_NOTE', { x: 0, y: 0, width: 100, height: 100 })!;
    addElement('RECTANGLE', { x: 300, y: 0, width: 50, height: 50 });
    useSelectionStore.getState().select([a.id]);
    duplicateSelection();
    const all = orderedElements();
    const copy = all[all.length - 1]!;
    expect(all).toHaveLength(3);
    expect(copy.id).not.toBe(a.id);
    expect(copy).toMatchObject({ type: 'STICKY_NOTE', x: 24, y: 24 });
    expect(selected()).toEqual([copy.id]);
  });

  it('clamps invalid updates to the contract limits', () => {
    const a = addElement('STICKY_NOTE', { x: 0, y: 0, width: 100, height: 100 })!;
    updateSelection({ width: 1, opacity: 3, rotation: -45 });
    expect(useCanvasStore.getState().elements[a.id]).toMatchObject({
      width: 40,
      opacity: 1,
      rotation: 315,
    });
  });

  it('cancels the gesture, then the selection, then the tool', () => {
    addElement('RECTANGLE', { x: 0, y: 0, width: 50, height: 50 });
    setTool('rectangle');
    useToolStore.getState().setInteraction({ mode: 'PANNING' });
    cancel();
    expect(useToolStore.getState().interaction.mode).toBe('IDLE');
    cancel();
    expect(selected()).toEqual([]);
    cancel();
    expect(useToolStore.getState().activeTool).toBe('select');
  });
});

describe('tools', () => {
  beforeEach(() => start());

  it('select tool: marquee selects intersecting visible elements, Shift adds', () => {
    const a = addElement('RECTANGLE', { x: 0, y: 0, width: 50, height: 50 })!;
    const b = addElement('RECTANGLE', { x: 200, y: 0, width: 50, height: 50 })!;
    useSelectionStore.getState().clear();
    TOOLS.select.onPointerDown(at(-10, -10));
    TOOLS.select.onPointerMove(at(60, 60));
    expect(useToolStore.getState().interaction.mode).toBe('SELECTING');
    TOOLS.select.onPointerUp(at(60, 60));
    expect(selected()).toEqual([a.id]);

    TOOLS.select.onPointerDown(at(190, -10, { shiftKey: true }));
    TOOLS.select.onPointerUp(at(260, 60, { shiftKey: true }));
    expect(selected()).toEqual([a.id, b.id]);
  });

  it('select tool: clicking selects, Shift-click toggles, empty click clears', () => {
    const a = addElement('RECTANGLE', { x: 0, y: 0, width: 50, height: 50 })!;
    const b = addElement('RECTANGLE', { x: 100, y: 0, width: 50, height: 50 })!;
    TOOLS.select.onPointerDown(at(10, 10, { targetId: a.id }));
    expect(selected()).toEqual([a.id]);
    TOOLS.select.onPointerDown(at(110, 10, { targetId: b.id, shiftKey: true }));
    expect(selected()).toEqual([a.id, b.id]);
    TOOLS.select.onPointerDown(at(500, 500));
    TOOLS.select.onPointerUp(at(500, 500));
    expect(selected()).toEqual([]);
  });

  it('create tool: a click places a default-size element and opens the text editor for notes', () => {
    setTool('sticky');
    TOOLS.sticky.onPointerDown(at(100, 100));
    TOOLS.sticky.onPointerUp(at(101, 100));
    const [note] = orderedElements();
    expect(note).toMatchObject({ type: 'STICKY_NOTE', x: 0, y: 0, width: 200, height: 200 });
    const tools = useToolStore.getState();
    expect(tools.activeTool).toBe('select');
    expect(tools.interaction).toEqual({ mode: 'EDITING_TEXT', elementId: note!.id });
  });

  it('create tool: dragging draws the element; Shift makes it square', () => {
    TOOLS.rectangle.onPointerDown(at(0, 0));
    TOOLS.rectangle.onPointerMove(at(100, 40));
    TOOLS.rectangle.onPointerUp(at(100, 40, { shiftKey: true }));
    expect(orderedElements()[0]).toMatchObject({ x: 0, y: 0, width: 100, height: 100 });
  });

  it('hand tool pans the viewport by the pointer delta', () => {
    TOOLS.hand.onPointerDown(at(10, 10));
    TOOLS.hand.onPointerMove(at(30, 5));
    TOOLS.hand.onPointerUp(at(30, 5));
    expect(useViewportStore.getState().viewport).toMatchObject({ x: 20, y: -5, zoom: 1 });
    expect(useToolStore.getState().interaction.mode).toBe('IDLE');
  });

  it('select all ignores hidden elements', () => {
    const a = addElement('RECTANGLE', { x: 0, y: 0, width: 50, height: 50 })!;
    const b = addElement('RECTANGLE', { x: 0, y: 0, width: 50, height: 50 })!;
    useCanvasStore.getState().update({ [b.id]: { visible: false } });
    selectAll();
    expect(selected()).toEqual([a.id]);
  });
});

describe('text editing', () => {
  beforeEach(() => start());

  it('keeps the new text and grows text boxes to their content height', () => {
    const text = addElement('TEXT', { x: 0, y: 0, width: 240, height: 48 })!;
    startTextEditing(text.id);
    expect(useToolStore.getState().interaction).toEqual({
      mode: 'EDITING_TEXT',
      elementId: text.id,
    });
    commitText(text.id, 'Two lines\nof text', 64);
    expect(useCanvasStore.getState().elements[text.id]).toMatchObject({
      height: 64,
      properties: { text: 'Two lines\nof text' },
    });
    expect(useToolStore.getState().interaction.mode).toBe('IDLE');
  });

  it('removes text boxes left empty, but keeps empty sticky notes', () => {
    const text = addElement('TEXT', { x: 0, y: 0, width: 240, height: 48 })!;
    const note = addElement('STICKY_NOTE', { x: 0, y: 0, width: 200, height: 200 })!;
    commitText(text.id, '   ');
    commitText(note.id, '');
    expect(orderedElements().map((e) => e.id)).toEqual([note.id]);
  });

  it('does not edit locked elements', () => {
    const note = addElement('STICKY_NOTE', { x: 0, y: 0, width: 200, height: 200 })!;
    setSelectionLocked(true);
    startTextEditing(note.id);
    expect(useToolStore.getState().interaction.mode).toBe('IDLE');
  });
});
