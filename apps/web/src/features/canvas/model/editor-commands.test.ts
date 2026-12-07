import type { EntityElement } from '@board/contracts';
import { beforeEach, describe, expect, it } from 'vitest';

import { useCommentComposerStore } from '~/features/comments/composer-store';

import { connectHistory, redo, undo } from '../history/history-store';
import {
  resetEditorStores,
  subscribeCanvasChanges,
  useCanvasStore,
  useSelectionStore,
  useToolStore,
  useToolStyleStore,
  useViewportStore,
} from '../stores';
import { TOOLS, type ToolContext } from '../tools';
import {
  addConnector,
  addElement,
  addFrame,
  addNextStep,
  addFreehand,
  addTextAt,
  attachableElementAt,
  cancel,
  commitConnectorLabel,
  commitText,
  deleteSelection,
  duplicateSelection,
  eraseStrokesAt,
  moveConnectorEnd,
  nudgeSelection,
  orderedElements,
  PASTED_TEXT_MAX_WIDTH,
  reorderSelection,
  selectAll,
  selectForContextMenu,
  setSelectionLocked,
  setTool,
  startConnectorLabelEditing,
  startTextEditing,
  updateSelection,
  updateTextAppearance,
} from './editor-commands';
import { groupSelection } from './arrange-commands';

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

  it('keeps the type of a duplicated flowchart symbol', () => {
    const a = addElement('SUBPROCESS', { x: 0, y: 0, width: 160, height: 120 })!;
    useSelectionStore.getState().select([a.id]);
    duplicateSelection();
    const all = orderedElements();
    expect(all).toHaveLength(2);
    expect(all[1]).toMatchObject({ type: 'SUBPROCESS' });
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

  it('Escape closes an open comment composer or thread before leaving the tool', () => {
    useToolStore.getState().setTool('comment');
    useCommentComposerStore.getState().open({ elementId: null, x: 0, y: 0 });
    cancel();
    expect(useCommentComposerStore.getState().anchor).toBeNull();
    expect(useToolStore.getState().activeTool).toBe('comment');
    useCommentComposerStore.getState().openThread('thread-1');
    cancel();
    expect(useCommentComposerStore.getState().openThreadId).toBeNull();
    expect(useToolStore.getState().activeTool).toBe('comment');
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

describe('connectors', () => {
  beforeEach(() => start());

  const free = (x: number, y: number) => ({ elementId: null, anchor: 'auto' as const, x, y });
  const attached = (elementId: string) => ({ elementId, anchor: 'auto' as const, x: 0, y: 0 });

  function connect() {
    const a = addElement('RECTANGLE', { x: 0, y: 0, width: 100, height: 50 })!;
    const b = addElement('RECTANGLE', { x: 300, y: 0, width: 100, height: 50 })!;
    const connector = addConnector(attached(a.id), attached(b.id))!;
    return { a, b, connector };
  }

  const props = (id: string) => {
    const element = useCanvasStore.getState().elements[id]!;
    if (element.type !== 'CONNECTOR') throw new Error('expected a connector');
    return element;
  };

  it('attaches to facing sides and follows moved elements', () => {
    const { b, connector } = connect();
    expect(props(connector.id).properties).toMatchObject({
      source: { x: 100, y: 25 },
      target: { x: 300, y: 25 },
    });
    expect(props(connector.id)).toMatchObject({ x: 100, y: 25, width: 200, height: 1 });
    // Moved down-right: the closest side midpoints are now A's right side and B's left side.
    useCanvasStore.getState().update({ [b.id]: { x: 300, y: 300 } });
    expect(props(connector.id).properties).toMatchObject({
      source: { x: 100, y: 25 },
      target: { x: 300, y: 325 },
    });
    // Directly below: bottom to top.
    useCanvasStore.getState().update({ [b.id]: { x: 0, y: 300 } });
    expect(props(connector.id).properties).toMatchObject({
      source: { x: 50, y: 50 },
      target: { x: 50, y: 300 },
    });
  });

  it('never connects an element to itself', () => {
    const a = addElement('RECTANGLE', { x: 0, y: 0, width: 100, height: 50 })!;
    expect(addConnector(attached(a.id), attached(a.id))).toBeNull();
  });

  function entityWith(x: number, fks: boolean[]): EntityElement {
    const created = addElement('ENTITY', { x, y: 0, width: 240, height: 100 }) as EntityElement;
    const columns = fks.map((fk, i) => ({
      id: `c${i}`,
      name: `c${i}`,
      type: 'int',
      pk: false,
      fk,
    }));
    useCanvasStore.getState().update({ [created.id]: { properties: { columns } } });
    return useCanvasStore.getState().elements[created.id] as EntityElement;
  }
  const column = (elementId: string, columnId: string) => ({ ...attached(elementId), columnId });

  it('connects two different columns of one entity, never one column to itself', () => {
    const e = entityWith(0, [false, false]);
    expect(addConnector(column(e.id, 'c0'), column(e.id, 'c0'))).toBeNull();
    expect(addConnector(column(e.id, 'c0'), attached(e.id))).toBeNull();
    expect(addConnector(attached(e.id), attached(e.id))).toBeNull();
    expect(addConnector(column(e.id, 'c1'), column(e.id, 'c0'))).not.toBeNull();
  });

  it('never makes a self-relation on a non-entity, even with column ids', () => {
    const a = addElement('RECTANGLE', { x: 0, y: 0, width: 100, height: 50 })!;
    expect(addConnector(column(a.id, 'x'), column(a.id, 'y'))).toBeNull();
  });

  it('keeps the source entity attachable (self-relations), but not other sources', () => {
    const e = entityWith(0, [false]);
    expect(attachableElementAt({ x: 100, y: 45 }, e.id)).toBe(e.id);
    const a = addElement('RECTANGLE', { x: 0, y: 200, width: 100, height: 50 })!;
    expect(attachableElementAt({ x: 50, y: 225 }, a.id)).toBeNull();
  });

  it('never re-attaches a dragged end to the entity its other end is on', () => {
    const e = entityWith(0, [false, false]);
    const b = entityWith(400, [false]);
    const created = addConnector(column(e.id, 'c0'), column(b.id, 'c0'))!;
    moveConnectorEnd(created.id, 'target', { x: 100, y: 72 });
    expect(props(created.id).properties.target.elementId).not.toBe(e.id);
  });

  it.each([
    { name: 'source FK', fks: [true, false], heads: ['er-many', 'er-only-one'] },
    { name: 'target FK only', fks: [false, true], heads: ['er-only-one', 'er-many'] },
    { name: 'neither FK', fks: [false, false], heads: ['er-many', 'er-only-one'] },
    { name: 'both FK', fks: [true, true], heads: ['er-many', 'er-only-one'] },
  ])('gives column-to-column relations default ER heads ($name)', ({ fks, heads }) => {
    const a = entityWith(0, [fks[0]!]);
    const b = entityWith(400, [fks[1]!]);
    const created = addConnector(column(a.id, 'c0'), column(b.id, 'c0'))!;
    expect(props(created.id).properties).toMatchObject({
      startArrowhead: heads[0],
      endArrowhead: heads[1],
    });
  });

  it('keeps the default heads when an end is not on a column', () => {
    const a = entityWith(0, [true]);
    const b = entityWith(400, [false]);
    const created = addConnector(column(a.id, 'c0'), attached(b.id))!;
    expect(props(created.id).properties).toMatchObject({
      startArrowhead: 'none',
      endArrowhead: 'arrow',
    });
  });

  it('deletes connectors together with a connected element (cascade policy)', () => {
    const { a, connector } = connect();
    useSelectionStore.getState().select([a.id]);
    deleteSelection();
    expect(useCanvasStore.getState().elements[connector.id]).toBeUndefined();
  });

  it('remaps duplicated connectors to the duplicated elements', () => {
    const { a, b, connector } = connect();
    useSelectionStore.getState().select([a.id, b.id, connector.id]);
    duplicateSelection();
    const copies = useSelectionStore.getState().selectedIds;
    const copy = props(
      copies.find((id) => useCanvasStore.getState().elements[id]!.type === 'CONNECTOR')!,
    );
    expect(copy.properties.source.elementId).not.toBe(a.id);
    expect(copies).toContain(copy.properties.source.elementId);
    expect(copies).toContain(copy.properties.target.elementId);
  });

  it('re-attaches or frees an end when its handle is dropped', () => {
    const { connector } = connect();
    const c = addElement('ELLIPSE', { x: 0, y: 300, width: 100, height: 100 })!;
    moveConnectorEnd(connector.id, 'target', { x: 50, y: 350 });
    expect(props(connector.id).properties.target.elementId).toBe(c.id);
    moveConnectorEnd(connector.id, 'target', { x: 900, y: 900 });
    expect(props(connector.id).properties.target).toMatchObject({
      elementId: null,
      x: 900,
      y: 900,
    });
  });

  it('finds attachable elements under a point, skipping connectors', () => {
    const { a, connector } = connect();
    expect(attachableElementAt({ x: 50, y: 25 })).toBe(a.id);
    expect(attachableElementAt({ x: 200, y: 25 })).toBeNull();
    expect(attachableElementAt({ x: 50, y: 25 }, a.id)).toBeNull();
    expect(connector).toBeTruthy();
  });

  it('connector tool: drag from one element to another', () => {
    const a = addElement('RECTANGLE', { x: 0, y: 0, width: 100, height: 50 })!;
    const b = addElement('RECTANGLE', { x: 300, y: 0, width: 100, height: 50 })!;
    setTool('connector');
    TOOLS.connector.onPointerDown(at(50, 25));
    TOOLS.connector.onPointerMove(at(320, 20));
    expect(useToolStore.getState().interaction).toMatchObject({
      mode: 'CONNECTING_ELEMENTS',
      targetId: b.id,
    });
    TOOLS.connector.onPointerUp(at(320, 20));
    const created = orderedElements().find((e) => e.type === 'CONNECTOR');
    if (created?.type !== 'CONNECTOR') throw new Error('expected a connector');
    expect(created.properties.source.elementId).toBe(a.id);
    expect(created.properties.target.elementId).toBe(b.id);
    expect(useToolStore.getState().activeTool).toBe('select');
  });

  it('connector tool: a click on empty canvas creates nothing', () => {
    TOOLS.connector.onPointerDown(at(500, 500));
    TOOLS.connector.onPointerUp(at(502, 500));
    expect(orderedElements()).toHaveLength(0);
    expect(free(0, 0).elementId).toBeNull();
  });
});

describe('pen, highlighter and eraser', () => {
  beforeEach(() => start());

  it('pen tool records a simplified stroke and stays active', () => {
    setTool('pen');
    TOOLS.pen.onPointerDown(at(0, 0));
    for (let x = 1; x <= 100; x++) TOOLS.pen.onPointerMove(at(x, 0));
    TOOLS.pen.onPointerUp(at(100, 0));
    const [stroke] = orderedElements();
    if (stroke?.type !== 'FREEHAND') throw new Error('expected a stroke');
    // A straight line simplifies to its two ends.
    expect(stroke.properties.points).toHaveLength(4);
    expect(useToolStore.getState().activeTool).toBe('pen');
    expect(useSelectionStore.getState().selectedIds).toEqual([]);
  });

  it('scales stroke points with the element size', () => {
    const stroke = addFreehand(
      [
        { x: 0, y: 0 },
        { x: 100, y: 100 },
      ],
      'pen',
    )!;
    useCanvasStore.getState().update({ [stroke.id]: { width: stroke.width * 2 } });
    const updated = useCanvasStore.getState().elements[stroke.id]!;
    if (updated.type !== 'FREEHAND' || stroke.type !== 'FREEHAND')
      throw new Error('expected strokes');
    expect(updated.properties.points[2]).toBeCloseTo(stroke.properties.points[2]! * 2);
    expect(updated.properties.points[3]).toBeCloseTo(stroke.properties.points[3]!);
  });

  it('eraser removes strokes it touches, but not other elements or locked strokes', () => {
    const stroke = addFreehand(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      'pen',
    )!;
    const locked = addFreehand(
      [
        { x: 0, y: 50 },
        { x: 100, y: 50 },
      ],
      'pen',
    )!;
    useCanvasStore.getState().update({ [locked.id]: { locked: true } });
    const note = addElement('STICKY_NOTE', { x: 0, y: -20, width: 100, height: 100 })!;
    eraseStrokesAt({ x: 50, y: 30 }, 5);
    expect(useCanvasStore.getState().elements[stroke.id]).toBeDefined();
    eraseStrokesAt({ x: 50, y: 4 }, 5);
    eraseStrokesAt({ x: 50, y: 52 }, 5);
    const ids = orderedElements().map((e) => e.id);
    expect(ids).not.toContain(stroke.id);
    expect(ids).toContain(locked.id);
    expect(ids).toContain(note.id);
  });
});

describe('connector labels', () => {
  beforeEach(() => start());

  const end = (elementId: string) => ({ elementId, anchor: 'auto' as const, x: 0, y: 0 });
  function connector() {
    const a = addElement('RECTANGLE', { x: 0, y: 0, width: 100, height: 50 })!;
    const b = addElement('RECTANGLE', { x: 300, y: 0, width: 100, height: 50 })!;
    return addConnector(end(a.id), end(b.id))!;
  }
  const props = (id: string) => {
    const element = useCanvasStore.getState().elements[id]!;
    if (element.type !== 'CONNECTOR') throw new Error('expected a connector');
    return element.properties;
  };

  it('commitConnectorLabel patches only the edited slot', () => {
    const stop = connectHistory();
    const { id } = connector();
    commitConnectorLabel(id, 'start', '1');
    commitConnectorLabel(id, 'end', '0..*  ');
    expect(props(id)).toMatchObject({ startLabel: '1', middleLabel: '', endLabel: '0..*' });
    // Quick consecutive edits of one element form a single undo step (UndoHistory merge window).
    undo();
    expect(props(id)).toMatchObject({ startLabel: '', middleLabel: '', endLabel: '' });
    stop();
  });

  it('commitConnectorLabel with unchanged text records no change', () => {
    const { id } = connector();
    commitConnectorLabel(id, 'middle', 'yes');
    let changes = 0;
    const stop = subscribeCanvasChanges(() => changes++);
    commitConnectorLabel(id, 'middle', 'yes');
    stop();
    expect(changes).toBe(0);
  });

  it('commitConnectorLabel ends label editing', () => {
    const { id } = connector();
    startConnectorLabelEditing(id, 'middle');
    expect(useToolStore.getState().interaction).toEqual({
      mode: 'EDITING_LABEL',
      elementId: id,
      slot: 'middle',
    });
    commitConnectorLabel(id, 'middle', 'yes');
    expect(useToolStore.getState().interaction).toEqual({ mode: 'IDLE' });
  });

  it('startConnectorLabelEditing ignores locked connectors and viewers', () => {
    const { id } = connector();
    useSelectionStore.getState().select([id]);
    setSelectionLocked(true);
    startConnectorLabelEditing(id, 'middle');
    expect(useToolStore.getState().interaction.mode).toBe('IDLE');

    const other = connector();
    useCanvasStore.getState().setCanEdit(false);
    startConnectorLabelEditing(other.id, 'middle');
    expect(useToolStore.getState().interaction.mode).toBe('IDLE');
  });
});

describe('tool styles', () => {
  beforeEach(() => {
    start();
    useToolStyleStore.getState().reset();
  });

  it('pen and highlighter strokes take the colour and width chosen for the tool', () => {
    useToolStyleStore.getState().setStroke('pen', { color: '#dc2626', width: 6 });
    useToolStyleStore.getState().setStroke('highlighter', { color: '#4ade80' });
    const pen = addFreehand(
      [
        { x: 0, y: 0 },
        { x: 10, y: 10 },
      ],
      'pen',
    )!;
    const highlight = addFreehand(
      [
        { x: 0, y: 0 },
        { x: 10, y: 10 },
      ],
      'highlighter',
    )!;
    expect(pen.type === 'FREEHAND' && pen.properties).toMatchObject({
      strokeColor: '#dc2626',
      strokeWidth: 6,
    });
    expect(highlight.type === 'FREEHAND' && highlight.properties).toMatchObject({
      strokeColor: '#4ade80',
      strokeWidth: 20,
    });
    expect(highlight.opacity).toBeLessThan(1);
  });

  it('new text boxes take the text tool style', () => {
    useToolStyleStore
      .getState()
      .setText({ textStyle: 'heading1', fontSize: 48, fontWeight: 'bold', fontStyle: 'italic' });
    const text = addElement('TEXT', { x: 0, y: 0, width: 240, height: 48 })!;
    expect(text.type === 'TEXT' && text.properties).toMatchObject({
      textStyle: 'heading1',
      fontSize: 48,
      fontWeight: 'bold',
      fontStyle: 'italic',
    });
    const note = addElement('STICKY_NOTE', { x: 0, y: 0, width: 200, height: 200 })!;
    expect(note.type === 'STICKY_NOTE' && note.properties.fontSize).toBe(20);
  });

  it('updateTextAppearance changes the style in one change and fits the height to the new size', () => {
    const text = addElement('TEXT', { x: 0, y: 0, width: 240, height: 32 })!;
    commitText(text.id, 'Hello');
    const changes: unknown[] = [];
    const unsubscribe = subscribeCanvasChanges((change) => changes.push(change));
    updateTextAppearance([text.id], { textStyle: 'heading1', fontSize: 48, fontWeight: 'bold' });
    unsubscribe();
    expect(changes).toHaveLength(1);
    const styled = useCanvasStore.getState().elements[text.id]!;
    expect(styled.type === 'TEXT' && styled.properties).toMatchObject({
      textStyle: 'heading1',
      fontSize: 48,
      fontWeight: 'bold',
    });
    expect(styled.height).toBeGreaterThanOrEqual(48);
  });

  it('updateTextAppearance skips locked text boxes and other types', () => {
    const text = addElement('TEXT', { x: 0, y: 0, width: 240, height: 48 })!;
    const note = addElement('STICKY_NOTE', { x: 0, y: 0, width: 200, height: 200 })!;
    useCanvasStore.getState().update({ [text.id]: { locked: true } });
    updateTextAppearance([text.id, note.id], { fontWeight: 'bold' });
    const elements = useCanvasStore.getState().elements;
    expect(elements[text.id]!.type === 'TEXT' && elements[text.id]!.properties).toMatchObject({
      fontWeight: 'normal',
    });
    expect(elements[note.id]!.properties).not.toHaveProperty('fontWeight');
  });
});

describe('pasted text', () => {
  beforeEach(() => {
    start();
    useToolStyleStore.getState().reset();
  });

  it('becomes a selected text box centred on the point', () => {
    const text = addTextAt('Shopping list\r\nMilk', { x: 100, y: 100 })!;
    expect(text.type).toBe('TEXT');
    expect(text.type === 'TEXT' && text.properties.text).toBe('Shopping list\nMilk');
    expect(text.x + text.width / 2).toBeCloseTo(100, 0);
    expect(text.y + text.height / 2).toBeCloseTo(100, 0);
    expect(text.height).toBeGreaterThanOrEqual(48);
    expect(selected()).toEqual([text.id]);
  });

  it('wraps long text at the maximum width', () => {
    const text = addTextAt('word '.repeat(200), { x: 0, y: 0 })!;
    expect(text.width).toBeLessThanOrEqual(PASTED_TEXT_MAX_WIDTH + 1);
    expect(text.height).toBeGreaterThan(100);
  });

  it('ignores blank text and read-only boards', () => {
    expect(addTextAt('   \n ', { x: 0, y: 0 })).toBeNull();
    start(false);
    expect(addTextAt('Hello', { x: 0, y: 0 })).toBeNull();
    expect(ids()).toEqual([]);
  });
});

describe('context menu selection', () => {
  beforeEach(() => start());

  it('selects the right-clicked element unless it is already selected', () => {
    const a = addElement('RECTANGLE', { x: 0, y: 0, width: 50, height: 50 })!;
    const b = addElement('RECTANGLE', { x: 100, y: 0, width: 50, height: 50 })!;
    useSelectionStore.getState().select([a.id, b.id]);
    selectForContextMenu(b.id);
    expect(selected()).toEqual([a.id, b.id]);
    const c = addElement('ELLIPSE', { x: 200, y: 0, width: 50, height: 50 })!;
    useSelectionStore.getState().select([a.id]);
    selectForContextMenu(c.id);
    expect(selected()).toEqual([c.id]);
  });

  it('clears the selection on empty canvas', () => {
    const a = addElement('RECTANGLE', { x: 0, y: 0, width: 50, height: 50 })!;
    useSelectionStore.getState().select([a.id]);
    selectForContextMenu(null);
    expect(selected()).toEqual([]);
  });
});

describe('addNextStep', () => {
  beforeEach(() => start());

  const RECT = { x: 0, y: 0, width: 160, height: 120 };
  const all = () => Object.values(useCanvasStore.getState().elements);
  const byType = (type: string) => all().filter((e) => e.type === type);

  const propsOf = (id: string) =>
    (useCanvasStore.getState().elements[id] as unknown as { properties: Record<string, unknown> })
      .properties;

  function styledSource() {
    const source = addElement('RECTANGLE', RECT)!;
    updateSelection((e) => ({
      properties: {
        ...(e as unknown as { properties: object }).properties,
        fillColor: '#bfdbfe',
        strokeWidth: 4,
        text: 'A',
      },
    }));
    return source;
  }

  it('adds a styled copy beside the source, connects it and starts text editing', () => {
    const source = styledSource();
    setTool('rectangle');
    const step = addNextStep(source.id, 'right')!;
    expect(step).toMatchObject({ type: 'RECTANGLE', x: 240, y: 0, width: 160, height: 120 });
    const sourceProps = propsOf(source.id);
    expect(sourceProps).toMatchObject({ fillColor: '#bfdbfe', strokeWidth: 4, text: 'A' });
    expect(propsOf(step.id)).toMatchObject({
      fillColor: '#bfdbfe',
      strokeWidth: 4,
      textColor: sourceProps.textColor,
      fontSize: sourceProps.fontSize,
      text: '',
    });
    const [connector] = byType('CONNECTOR');
    expect(connector!.properties).toMatchObject({
      source: { elementId: source.id, anchor: 'right', x: 160, y: 60 },
      target: { elementId: step.id, anchor: 'left' },
    });
    expect(selected()).toEqual([step.id]);
    expect(useToolStore.getState().interaction).toEqual({
      mode: 'EDITING_TEXT',
      elementId: step.id,
    });
    expect(useToolStore.getState().activeTool).toBe('select');
  });

  describe('keeping the new step in view', () => {
    beforeEach(() => useViewportStore.getState().setScreen({ width: 800, height: 600 }));

    it('pans the viewport the minimal distance when the step lands beyond the screen edge', () => {
      const source = addElement('RECTANGLE', { x: 600, y: 100, width: 160, height: 120 })!;
      const step = addNextStep(source.id, 'right')!;
      expect(step).toMatchObject({ x: 840, width: 160 });
      // Right edge 1000 must end up 48px inside the 800px screen: 752 - 1000.
      expect(useViewportStore.getState().viewport).toMatchObject({ x: -248, y: 0, zoom: 1 });
    });

    it('pans vertically when the step lands below the screen', () => {
      const source = addElement('RECTANGLE', { x: 100, y: 400, width: 160, height: 120 })!;
      addNextStep(source.id, 'bottom');
      // The step spans y 600..720; its bottom must sit 48px above the 600px screen edge: 552 - 720.
      expect(useViewportStore.getState().viewport).toMatchObject({ x: 0, y: -168, zoom: 1 });
    });

    it('does not pan when the step is already visible', () => {
      const source = addElement('RECTANGLE', { x: 0, y: 100, width: 160, height: 120 })!;
      addNextStep(source.id, 'right');
      expect(useViewportStore.getState().viewport).toMatchObject({ x: 0, y: 0, zoom: 1 });
    });
  });

  it('is one undo step', () => {
    const stop = connectHistory();
    const source = addElement('RECTANGLE', RECT)!;
    const step = addNextStep(source.id, 'bottom')!;
    expect(all()).toHaveLength(3);
    undo();
    expect(all().map((e) => e.id)).toEqual([source.id]);
    redo();
    expect(all()).toHaveLength(3);
    expect(useCanvasStore.getState().elements[step.id]).toBeDefined();
    stop();
  });

  it('keeps the source frame as parent and ignores the frame as an obstacle', () => {
    const frame = addFrame({ x: -50, y: -50, width: 600, height: 400 })!;
    const source = addElement('RECTANGLE', RECT)!;
    expect(useCanvasStore.getState().elements[source.id]!.parentId).toBe(frame.id);
    const step = addNextStep(source.id, 'right')!;
    expect(step).toMatchObject({ x: 240, y: 0, parentId: frame.id });
    expect(byType('CONNECTOR')[0]!.parentId).toBe(frame.id);
  });

  it('keeps the source group as parent', () => {
    const a = addElement('RECTANGLE', RECT)!;
    const b = addElement('RECTANGLE', { x: 0, y: 400, width: 160, height: 120 })!;
    useSelectionStore.getState().select([a.id, b.id]);
    const group = groupSelection()!;
    // A group source is not locked, so the step goes in the same group.
    const step = addNextStep(a.id, 'right')!;
    expect(step.parentId).toBe(group.id);
  });

  it('skips connectors but not other elements when looking for a free spot', () => {
    const source = addElement('RECTANGLE', RECT)!;
    const other = addElement('RECTANGLE', { x: 600, y: 600, width: 50, height: 50 })!;
    addConnector(
      { elementId: source.id, anchor: 'right', x: 160, y: 60 },
      { elementId: other.id, anchor: 'left', x: 600, y: 625 },
    );
    expect(addNextStep(source.id, 'right')).toMatchObject({ x: 240 });
    start();
    const s = addElement('RECTANGLE', RECT)!;
    addElement('STICKY_NOTE', { x: 260, y: 20, width: 40, height: 40 });
    expect(addNextStep(s.id, 'right')).toMatchObject({ x: 480 });
  });

  it('creates an unlocked, unrotated step', () => {
    const source = addElement('RECTANGLE', RECT)!;
    expect(addNextStep(source.id, 'right')).toMatchObject({ locked: false, rotation: 0 });
  });

  it('returns null for an invisible source or one inside a locked group', () => {
    const hidden = addElement('RECTANGLE', RECT)!;
    updateSelection({ visible: false });
    const a = addElement('RECTANGLE', { x: 0, y: 400, width: 160, height: 120 })!;
    const b = addElement('RECTANGLE', { x: 0, y: 700, width: 160, height: 120 })!;
    useSelectionStore.getState().select([a.id, b.id]);
    groupSelection();
    setSelectionLocked(true);
    const before = all().length;
    expect(addNextStep(hidden.id, 'right')).toBeNull();
    expect(addNextStep(a.id, 'right')).toBeNull();
    expect(all()).toHaveLength(before);
  });

  it('returns null and adds nothing for locked, rotated, wrong-type and read-only sources', () => {
    const locked = addElement('RECTANGLE', RECT)!;
    setSelectionLocked(true);
    const rotated = addElement('RECTANGLE', { x: 0, y: 300, width: 160, height: 120 })!;
    updateSelection({ rotation: 15 });
    const text = addTextAt('hi', { x: 600, y: 600 })!;
    const before = all().length;
    expect(addNextStep(locked.id, 'right')).toBeNull();
    expect(addNextStep(rotated.id, 'right')).toBeNull();
    expect(addNextStep(text.id, 'right')).toBeNull();
    expect(addNextStep('missing', 'right')).toBeNull();
    expect(all()).toHaveLength(before);

    start();
    const source = addElement('RECTANGLE', RECT)!;
    useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: false });
    useCanvasStore.getState().add([source]);
    expect(addNextStep(source.id, 'right')).toBeNull();
    expect(all()).toHaveLength(1);
  });
});
