import type { FrameElement } from '@board/contracts';
import { beforeEach, describe, expect, it } from 'vitest';

import { connectHistory, undo } from '../history/history-store';
import { resetEditorStores, useCanvasStore, useToolStore } from '../stores';
import { TOOLS, type ToolContext } from '../tools';
import { activateElement, addElement, orderedElements, setTool } from './editor-commands';
import { addLane, deleteLane, moveLane, renameLane, setLaneHeight } from './pool-commands';
import { bandsOf, laneHeaderAt } from './pool-layout';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

const at = (x: number, y: number): ToolContext => ({
  screen: { x, y },
  world: { x, y },
  shiftKey: false,
  altKey: false,
  targetId: null,
});

const frame = (id: string) => useCanvasStore.getState().elements[id] as FrameElement;
const lanes = (id: string) => frame(id).properties.lanes ?? [];
const heights = (id: string) => bandsOf(frame(id)).map((band) => Math.round(band.height));

/** Click with the pool tool at (500, 300): an 800 × 400 pool at (100, 100). */
function placePool(): FrameElement {
  setTool('bpmn-pool');
  TOOLS['bpmn-pool'].onPointerDown(at(500, 300));
  TOOLS['bpmn-pool'].onPointerUp(at(500, 300));
  return orderedElements().find((e): e is FrameElement => e.type === 'FRAME')!;
}

let stop: (() => void) | null = null;

beforeEach(() => {
  resetEditorStores();
  useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: true });
  return () => {
    stop?.();
    stop = null;
  };
});

describe('pool tool', () => {
  it('places an 800 × 400 pool with two equal lanes and captures elements under it', () => {
    const task = addElement('RECTANGLE', { x: 300, y: 300, width: 140, height: 80 })!;
    const pool = placePool();
    expect(pool).toMatchObject({ x: 100, y: 100, width: 800, height: 400 });
    expect(pool.properties.title).toBe('Pool 1');
    expect(lanes(pool.id).map((l) => l.name)).toEqual(['Lane 1', 'Lane 2']);
    expect(heights(pool.id)).toEqual([200, 200]);
    expect(useCanvasStore.getState().elements[task.id]?.parentId).toBe(pool.id);
    expect(useToolStore.getState().activeTool).toBe('select');
  });

  it('the frame tool still makes a frame without lanes', () => {
    setTool('frame');
    TOOLS.frame.onPointerDown(at(500, 300));
    TOOLS.frame.onPointerUp(at(500, 300));
    const created = orderedElements().find((e): e is FrameElement => e.type === 'FRAME')!;
    expect(created.properties.lanes).toBeUndefined();
    expect(created.properties.title).toBe('Frame 1');
  });
});

describe('pool commands', () => {
  it('a lane height change resizes the pool, the other lanes keep theirs; one undo step', () => {
    const pool = placePool();
    stop = connectHistory();
    const [first] = lanes(pool.id);
    setLaneHeight(pool.id, first!.id, 300);
    expect(heights(pool.id)).toEqual([300, 200]);
    expect(frame(pool.id).height).toBe(500);
    undo();
    expect(heights(pool.id)).toEqual([200, 200]);
    expect(frame(pool.id).height).toBe(400);
  });

  it('keeps a lane at least 20 high', () => {
    const pool = placePool();
    setLaneHeight(pool.id, lanes(pool.id)[0]!.id, 2);
    expect(heights(pool.id)).toEqual([20, 200]);
  });

  it('adds a lane with the average height and deletes lanes, never the last one', () => {
    const pool = placePool();
    stop = connectHistory();
    const added = addLane(pool.id);
    expect(lanes(pool.id).map((l) => l.name)).toEqual(['Lane 1', 'Lane 2', 'Lane 3']);
    expect(heights(pool.id)).toEqual([200, 200, 200]);
    expect(frame(pool.id).height).toBe(600);
    deleteLane(pool.id, lanes(pool.id)[0]!.id);
    deleteLane(pool.id, lanes(pool.id)[0]!.id);
    expect(lanes(pool.id).map((l) => l.id)).toEqual([added]);
    deleteLane(pool.id, added);
    expect(lanes(pool.id)).toHaveLength(1);
    expect(frame(pool.id).height).toBe(200);
    undo();
    expect(lanes(pool.id)).toHaveLength(2);
  });

  it('renames and reorders lanes', () => {
    const pool = placePool();
    const [a, b] = lanes(pool.id);
    renameLane(pool.id, a!.id, 'Sales');
    moveLane(pool.id, a!.id, 1);
    expect(lanes(pool.id).map((l) => l.name)).toEqual([b!.name, 'Sales']);
    moveLane(pool.id, a!.id, 1);
    expect(lanes(pool.id)[1]!.id).toBe(a!.id);
  });

  it('scales lanes with the pool', () => {
    const pool = placePool();
    useCanvasStore.getState().update({ [pool.id]: { height: 800 } });
    expect(heights(pool.id)).toEqual([400, 400]);
  });
});

describe('lane editing', () => {
  it('a double-click ending the click that placed a task does not edit the pool under it', () => {
    const pool = placePool();
    setTool('bpmn-task');
    TOOLS['bpmn-task'].onPointerDown(at(400, 200));
    TOOLS['bpmn-task'].onPointerUp(at(400, 200));
    const task = orderedElements().at(-1)!;
    activateElement(pool.id, { x: 400, y: 200 });
    expect(useToolStore.getState().interaction).toEqual({
      mode: 'EDITING_TEXT',
      elementId: task.id,
    });
  });

  it('a double-click on a lane header opens its name editor; elsewhere the frame title', () => {
    const pool = placePool();
    const second = lanes(pool.id)[1]!;
    expect(laneHeaderAt(frame(pool.id), { x: 110, y: 450 })).toBe(second.id);
    expect(laneHeaderAt(frame(pool.id), { x: 200, y: 450 })).toBeNull();
    activateElement(pool.id, { x: 110, y: 450 });
    expect(useToolStore.getState().interaction).toEqual({
      mode: 'EDITING_LANE',
      elementId: pool.id,
      laneId: second.id,
    });
  });
});
