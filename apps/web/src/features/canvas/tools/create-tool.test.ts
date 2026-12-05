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

describe('UML state diagram tools', () => {
  beforeEach(() => {
    resetEditorStores();
    useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: true });
  });

  const click = (
    tool:
      | 'uml-state'
      | 'uml-initial'
      | 'uml-final'
      | 'uml-choice'
      | 'uml-fork'
      | 'uml-lifeline'
      | 'uml-actor',
  ) => {
    setTool(tool);
    TOOLS[tool].onPointerDown(at(500, 300));
    TOOLS[tool].onPointerUp(at(500, 300));
    return orderedElements().at(-1)!;
  };

  it('a state is a rounded white rectangle whose text editor opens', () => {
    const state = click('uml-state');
    expect(state).toMatchObject({ type: 'RECTANGLE', width: 160, height: 80, x: 420, y: 260 });
    expect(state.properties).toMatchObject({
      borderRadius: 16,
      fillColor: '#ffffff',
      strokeColor: '#111827',
      text: '',
    });
    expect(useToolStore.getState().interaction).toEqual({
      mode: 'EDITING_TEXT',
      elementId: state.id,
    });
  });

  it('places the initial and final states, the choice and the fork bar', () => {
    expect(click('uml-initial')).toMatchObject({
      type: 'ELLIPSE',
      width: 28,
      height: 28,
      properties: { fillColor: '#111827' },
    });
    expect(useToolStore.getState().interaction.mode).toBe('IDLE');
    expect(click('uml-final')).toMatchObject({
      type: 'FINAL_STATE',
      width: 32,
      height: 32,
      properties: { fillColor: '#ffffff', strokeColor: '#111827' },
    });
    expect(click('uml-choice')).toMatchObject({ type: 'DIAMOND', width: 40, height: 40 });
    expect(click('uml-fork')).toMatchObject({
      type: 'RECTANGLE',
      width: 120,
      height: 8,
      properties: { fillColor: '#111827', borderRadius: 2 },
    });
  });

  it('a drag sizes a preset element like any shape', () => {
    setTool('uml-state');
    TOOLS['uml-state'].onPointerDown(at(100, 100));
    TOOLS['uml-state'].onPointerMove(at(300, 220));
    TOOLS['uml-state'].onPointerUp(at(300, 220));
    expect(orderedElements().at(-1)).toMatchObject({ width: 200, height: 120 });
  });

  it('places a lifeline or an actor centred on the pointer and opens the name editor', () => {
    const lifeline = click('uml-lifeline');
    expect(lifeline).toMatchObject({
      type: 'LIFELINE',
      x: 440,
      y: 120,
      width: 120,
      height: 360,
      properties: { kind: 'object', name: 'participant', activations: [] },
    });
    expect(useToolStore.getState().interaction).toEqual({
      mode: 'EDITING_LIFELINE',
      elementId: lifeline.id,
    });
    expect(click('uml-actor')).toMatchObject({ type: 'LIFELINE', properties: { kind: 'actor' } });
  });
});

describe('BPMN tools', () => {
  beforeEach(() => {
    resetEditorStores();
    useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: true });
  });

  const click = (
    tool:
      | 'bpmn-task'
      | 'bpmn-start'
      | 'bpmn-intermediate'
      | 'bpmn-end'
      | 'bpmn-exclusive'
      | 'bpmn-parallel'
      | 'bpmn-inclusive',
  ) => {
    setTool(tool);
    TOOLS[tool].onPointerDown(at(500, 300));
    TOOLS[tool].onPointerUp(at(500, 300));
    return orderedElements().at(-1)!;
  };

  it('a task is a rounded white rectangle whose text editor opens', () => {
    const task = click('bpmn-task');
    expect(task).toMatchObject({
      type: 'RECTANGLE',
      width: 140,
      height: 80,
      properties: { borderRadius: 10, fillColor: '#ffffff', strokeColor: '#111827' },
    });
    expect(useToolStore.getState().interaction).toEqual({
      mode: 'EDITING_TEXT',
      elementId: task.id,
    });
  });

  it('places events with thin, double and thick rings and the three gateways', () => {
    expect(click('bpmn-start')).toMatchObject({
      type: 'ELLIPSE',
      width: 36,
      properties: { strokeWidth: 2, fillColor: '#ffffff' },
    });
    expect(click('bpmn-intermediate')).toMatchObject({ type: 'INTERMEDIATE_EVENT', width: 36 });
    expect(click('bpmn-end')).toMatchObject({ type: 'ELLIPSE', properties: { strokeWidth: 5 } });
    for (const [tool, type] of [
      ['bpmn-exclusive', 'GATEWAY_EXCLUSIVE'],
      ['bpmn-parallel', 'GATEWAY_PARALLEL'],
      ['bpmn-inclusive', 'GATEWAY_INCLUSIVE'],
    ] as const) {
      expect(click(tool)).toMatchObject({
        type,
        width: 50,
        height: 50,
        properties: { fillColor: '#ffffff', strokeColor: '#111827' },
      });
    }
    expect(useToolStore.getState().interaction.mode).toBe('IDLE');
  });
});
