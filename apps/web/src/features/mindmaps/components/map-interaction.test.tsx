import { type Point, worldToScreen } from '@board/canvas-engine';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import Konva from 'konva';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  cancelEditingStructure,
  cancelRelationship,
  startRelationship,
} from '../model/structure-commands';
import { useMapViewportStore } from '../stores/map-viewport-store';
import { subscribeMindMapChanges, useMindMapStore } from '../stores/mindmap-store';
import { useStructureToolStore } from '../stores/structure-tool-store';
import { seedStructureTestMap } from '../structure-test-map';
import { fakeCanvasContext, SESSION } from '../test-fixtures';
import { MapView } from './map-view';
import type { MapLayout } from '../model/use-layout';

const store = () => useMindMapStore.getState();
const stage = () => Konva.stages.at(-1)!;
const toScreen = (world: Point) => worldToScreen(world, useMapViewportStore.getState().viewport);
const centreOf = (map: MapLayout, id: string): Point => {
  const box = map.layout.boxes.get(id)!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** Presses `node` at the world point `at`, moves the pointer through `path` (world) and releases there. */
function drag(node: Konva.Node, at: Point, path: Point[] = [], release = true) {
  const from = toScreen(at);
  act(() => {
    node.fire(
      'pointerdown',
      { evt: { button: 0, shiftKey: false, clientX: from.x, clientY: from.y } },
      true,
    );
  });
  let last = from;
  for (const point of path) {
    last = toScreen(point);
    const { x, y } = last;
    act(() => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y }));
    });
  }
  if (release)
    act(() => {
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: last.x, clientY: last.y }));
    });
}

function doubleClick(node: Konva.Node, at: Point) {
  const { x, y } = toScreen(at);
  act(() => {
    node.fire('dblclick', { evt: { button: 0, clientX: x, clientY: y } }, true);
  });
}

let changes: number;
let stopChanges: () => void;

beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(fakeCanvasContext);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(700);
});
afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  useMindMapStore.setState({ topics: {}, editing: null, structureSelection: null });
});
beforeEach(() => {
  changes = 0;
  stopChanges = subscribeMindMapChanges(() => changes++);
});
afterEach(() => {
  stopChanges();
  cancelRelationship();
  useStructureToolStore.setState({ editing: null });
  cleanup();
});

function renderMap(canEdit = true): MapLayout {
  const map = seedStructureTestMap();
  useMindMapStore.setState({ session: { ...SESSION, canEdit } });
  useMapViewportStore.setState({ viewport: { x: 500, y: 350, zoom: 1 } });
  render(<MapView map={map} />);
  return map;
}

describe('MapView relationships', () => {
  it('relationship tool: the next click on a topic creates it from the selected topic', () => {
    const map = renderMap();
    act(() => store().select(['a2'], 'a2'));
    act(() => void startRelationship());
    drag(stage().findOne('#b1')!, centreOf(map, 'b1'));

    const created = Object.values(store().relationships).find((r) => r.fromTopicId === 'a2');
    expect(created?.toTopicId).toBe('b1');
    expect(store().structureSelection).toEqual({ kind: 'relationships', id: created!.id });
    expect(useStructureToolStore.getState().relationshipFrom).toBeNull();
  });

  it('a click on empty space ends the relationship tool without creating anything', () => {
    renderMap();
    act(() => store().select(['a2'], 'a2'));
    act(() => void startRelationship());
    drag(stage(), { x: 5_000, y: 5_000 });
    expect(useStructureToolStore.getState().relationshipFrom).toBeNull();
    expect(changes).toBe(0);
  });

  it('shows two control handles on the selected relationship; dragging one changes its controls once', () => {
    const map = renderMap();
    act(() => store().selectStructure({ kind: 'relationships', id: 'r' }));
    const handles = stage().find('.relationship-handle');
    expect(handles).toHaveLength(2);
    const curve = map.layout.relationships.find((r) => r.id === 'r')!;
    const at = { x: curve.points[2]!, y: curve.points[3]! };
    drag(handles[0]!, at, [
      { x: at.x + 20, y: at.y },
      { x: at.x + 30, y: at.y + 40 },
    ]);
    expect(store().relationships.r?.controls[0]).toEqual({
      dx: at.x + 30 - curve.points[0]!,
      dy: at.y + 40 - curve.points[1]!,
    });
    expect(changes).toBe(1);
    // Still selected: the handle press is not a click on empty space.
    expect(store().structureSelection).toEqual({ kind: 'relationships', id: 'r' });
  });

  it('a cancelled handle drag, or Escape during it, saves nothing', () => {
    const map = renderMap();
    act(() => store().selectStructure({ kind: 'relationships', id: 'r' }));
    const curve = map.layout.relationships.find((r) => r.id === 'r')!;
    const at = { x: curve.points[2]!, y: curve.points[3]! };
    const before = store().relationships.r!.controls;
    drag(stage().find('.relationship-handle')[0]!, at, [{ x: at.x + 30, y: at.y + 40 }], false);
    act(() => {
      window.dispatchEvent(new MouseEvent('pointercancel'));
    });
    drag(stage().find('.relationship-handle')[0]!, at, [{ x: at.x + 30, y: at.y + 40 }], false);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    act(() => {
      const { x, y } = toScreen({ x: at.x + 30, y: at.y + 40 });
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: x, clientY: y }));
    });
    expect(store().relationships.r!.controls).toEqual(before);
    expect(changes).toBe(0);
  });

  it('with the relationship tool on, a click on empty space only ends the tool', () => {
    renderMap();
    act(() => store().select(['a2'], 'a2'));
    act(() => void startRelationship());
    drag(stage(), { x: 5_000, y: 5_000 });
    expect(useStructureToolStore.getState().relationshipFrom).toBeNull();
    expect(store().selection).toEqual(['a2']);
  });

  it('edits the label on double click', () => {
    const map = renderMap();
    const curve = map.layout.relationships.find((r) => r.id === 'r')!;
    doubleClick(stage().findOne('.relationship-line')!, curve.labelAt);
    const field = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Relationship label' });
    expect(field.value).toBe('depends on');
    fireEvent.change(field, { target: { value: 'blocks' } });
    act(() => {
      fireEvent.keyDown(field, { key: 'Enter' });
    });
    expect(store().relationships.r?.label).toBe('blocks');
    expect(screen.queryByRole('textbox', { name: 'Relationship label' })).toBeNull();
  });

  it('pressing a relationship selects it and a drag from there pans the map', () => {
    const map = renderMap();
    const curve = map.layout.relationships.find((r) => r.id === 'r')!;
    const before = useMapViewportStore.getState().viewport;
    drag(stage().findOne('.relationship-line')!, curve.labelAt, [
      { x: curve.labelAt.x + 50, y: curve.labelAt.y },
    ]);
    expect(store().structureSelection).toEqual({ kind: 'relationships', id: 'r' });
    expect(useMapViewportStore.getState().viewport.x).toBe(before.x + 50);
  });
});

describe('MapView boundaries', () => {
  it('edits the boundary title on double click', () => {
    const map = renderMap();
    const geometry = map.layout.boundaries.find((g) => g.id === 'g')!;
    doubleClick(stage().findOne('.boundary-outline')!, geometry.titleAnchor);
    const field = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Boundary title' });
    expect(field.value).toBe('Group');
    fireEvent.change(field, { target: { value: 'Team' } });
    act(() => {
      fireEvent.keyDown(field, { key: 'Enter' });
    });
    expect(store().boundaries.g?.title).toBe('Team');
  });
});

describe('MapView floating topics', () => {
  it('a double click on empty canvas creates a floating topic at the pointer and edits it', () => {
    const map = renderMap();
    const root = centreOf(map, map.tree.rootId);
    const at = { x: root.x + 250, y: root.y - 200 };
    drag(stage(), at);
    drag(stage(), at);
    doubleClick(stage(), at);
    const id = store().editing!.id;
    expect(store().topics[id]).toMatchObject({
      parentId: null,
      floatingPosition: { x: 250, y: -200 },
    });
    // The title editor opens over its box in the next layout (this test keeps the first one).
    expect(store().editing).toEqual({ id });
  });

  it('two quick pans, or a click then a pan, never create a floating topic', () => {
    const map = renderMap();
    const root = centreOf(map, map.tree.rootId);
    const at = { x: root.x + 250, y: root.y - 200 };
    const away = { x: at.x + 40, y: at.y };
    drag(stage(), at, [away]);
    drag(stage(), at, [away]);
    doubleClick(stage(), away);
    drag(stage(), at);
    drag(stage(), at, [away]);
    doubleClick(stage(), away);
    expect(changes).toBe(0);
  });

  it('a double click on a relationship handle edits its label; on a summary bracket it creates nothing', () => {
    const map = renderMap();
    act(() => store().selectStructure({ kind: 'relationships', id: 'r' }));
    const handle = stage().find('.relationship-handle')[0]!;
    const curve = map.layout.relationships.find((r) => r.id === 'r')!;
    const at = { x: curve.points[2]!, y: curve.points[3]! };
    drag(handle, at);
    drag(handle, at);
    doubleClick(handle, at);
    // The handles of a short curve cover its middle, where an empty label would be: they open the label editor too.
    expect(useStructureToolStore.getState().editing).toEqual({ kind: 'relationships', id: 'r' });
    expect(screen.getByRole('textbox', { name: 'Relationship label' })).toBeTruthy();
    act(() => cancelEditingStructure());
    const bracket = map.layout.summaries[0]!.bracket;
    const tip = { x: bracket[0]!, y: bracket[1]! };
    drag(stage(), tip);
    drag(stage(), tip);
    doubleClick(stage(), tip);
    expect(changes).toBe(0);
  });

  it('dragging a topic far from every box detaches it, with the drop indicator saying so', () => {
    const map = renderMap();
    const start = centreOf(map, 'b1');
    const far = { x: start.x - 600, y: start.y - 400 };
    drag(stage().findOne('#b1')!, start, [far], false);
    expect(stage().findOne('.drop-label')?.getAttr('text')).toBe('Detach as floating topic');
    act(() => {
      const { x, y } = toScreen(far);
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: x, clientY: y }));
    });
    const root = centreOf(map, map.tree.rootId);
    expect(store().topics.b1).toMatchObject({
      parentId: null,
      floatingPosition: { x: far.x - root.x, y: far.y - root.y },
    });
  });

  it('dragging a floating topic onto a topic attaches it', () => {
    const map = renderMap();
    drag(stage().findOne('#f')!, centreOf(map, 'f'), [centreOf(map, 'b')]);
    expect(store().topics.f).toMatchObject({ parentId: 'b', floatingPosition: null });
  });

  it('a floating topic dropped back where it was changes nothing', () => {
    const map = renderMap();
    const f = centreOf(map, 'f');
    drag(stage().findOne('#f')!, f, [{ x: f.x + 30, y: f.y }, f]);
    expect(store().topics.f?.floatingPosition).toEqual({ x: 0, y: 300 });
    expect(changes).toBe(0);
  });

  it('a floating topic nudged by a few pixels moves there', () => {
    const map = renderMap();
    const f = centreOf(map, 'f');
    drag(stage().findOne('#f')!, f, [{ x: f.x + 12, y: f.y - 8 }]);
    expect(store().topics.f?.floatingPosition).toEqual({ x: 12, y: 292 });
    expect(changes).toBe(1);
  });
});

describe('MapView on a read-only map', () => {
  it('selects and follows but changes nothing', () => {
    const map = renderMap(false);
    const root = centreOf(map, map.tree.rootId);
    doubleClick(stage(), { x: root.x + 250, y: root.y - 200 });
    const curve = map.layout.relationships.find((r) => r.id === 'r')!;
    doubleClick(stage().findOne('.relationship-line')!, curve.labelAt);
    expect(screen.queryByRole('textbox')).toBeNull();

    act(() => store().selectStructure({ kind: 'relationships', id: 'r' }));
    expect(stage().find('.relationship-handle')).toHaveLength(0);

    const start = centreOf(map, 'b1');
    drag(stage().findOne('#b1')!, start, [{ x: start.x - 600, y: start.y - 400 }]);
    expect(store().topics.b1?.parentId).toBe('b');
    expect(store().primary).toBe('b1');
    expect(changes).toBe(0);
  });
});
