import type { EntityElement } from '@board/contracts';
import { beforeEach, describe, expect, it } from 'vitest';

import { connectHistory, undo } from '../history/history-store';
import { orderedElements, setTool } from '../model/editor-commands';
import { DEFAULT_SIZE } from '../model/element-model';
import { resetEditorStores, useCanvasStore, useSelectionStore, useToolStore } from '../stores';
import { TOOLS, type ToolContext } from './index';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

const at = (x: number, y: number): ToolContext => ({
  screen: { x, y },
  world: { x, y },
  shiftKey: false,
  altKey: false,
  targetId: null,
});

function gesture(from: [number, number], to: [number, number]): void {
  TOOLS.entity.onPointerDown(at(...from));
  TOOLS.entity.onPointerMove(at(...to));
  TOOLS.entity.onPointerUp(at(...to));
}

const entities = () => orderedElements().filter((e): e is EntityElement => e.type === 'ENTITY');

describe('entity tool', () => {
  beforeEach(() => {
    resetEditorStores();
    useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: true });
    setTool('entity');
  });

  it('a click places a 240-wide entity centred on the pointer and opens the name editor', () => {
    gesture([500, 300], [500, 300]);
    const [entity] = entities();
    expect(entity?.width).toBe(240);
    expect(entity?.height).toBeCloseTo(DEFAULT_SIZE.ENTITY.height);
    expect(entity?.x).toBe(380);
    expect(entity?.y).toBeCloseTo(300 - DEFAULT_SIZE.ENTITY.height / 2);
    expect(entity?.properties.name).toBe('table');
    expect(useToolStore.getState().activeTool).toBe('select');
    expect(useToolStore.getState().interaction).toEqual({
      mode: 'EDITING_ENTITY',
      elementId: entity?.id,
      target: 'name',
    });
    expect(useSelectionStore.getState().selectedIds).toEqual([entity?.id]);
  });

  it('a drag sets the width only; the height stays derived', () => {
    gesture([100, 100], [400, 500]);
    const [entity] = entities();
    expect(entity?.x).toBe(100);
    expect(entity?.y).toBe(100);
    expect(entity?.width).toBe(300);
    expect(entity?.height).toBeCloseTo(DEFAULT_SIZE.ENTITY.height);
  });

  it('a narrow drag keeps the 120 minimum width', () => {
    gesture([100, 100], [150, 200]);
    expect(entities()[0]?.width).toBe(120);
  });

  it('creating is one undo step', () => {
    const stop = connectHistory();
    gesture([500, 300], [500, 300]);
    expect(entities()).toHaveLength(1);
    undo();
    expect(entities()).toHaveLength(0);
    stop();
  });
});
