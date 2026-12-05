import type { ConnectorElement, LifelineElement } from '@board/contracts';
import { beforeEach, describe, expect, it } from 'vitest';

import { connectHistory, undo } from '../history/history-store';
import { resetEditorStores, useCanvasStore, useToolStore } from '../stores';
import { TOOLS, type ToolContext } from '../tools';
import { connectorGeometry } from './connectors';
import {
  activateElement,
  addConnector,
  addElement,
  moveConnectorEnd,
  orderedElements,
  setTool,
  translateElements,
  updateElements,
} from './editor-commands';
import {
  addActivation,
  deleteActivation,
  renameLifeline,
  setLifelineKind,
  updateActivation,
} from './lifeline-commands';
import { MESSAGE_KIND_STYLE, messageKindOf, messageRow } from './lifeline-layout';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
/** Object head of a font-14 lifeline: 14 × 2.6. */
const HEAD = 36.4;

const at = (x: number, y: number): ToolContext => ({
  screen: { x, y },
  world: { x, y },
  shiftKey: false,
  altKey: false,
  targetId: null,
});

const lifeline = (id: string) => useCanvasStore.getState().elements[id] as LifelineElement;
const connectors = () =>
  orderedElements().filter((e): e is ConnectorElement => e.type === 'CONNECTOR');

/** Lifeline at (x, 0), 120 × 360: its line is at x + 60. */
function makeLifeline(x: number): LifelineElement {
  return addElement('LIFELINE', { x, y: 0, width: 120, height: 360 }) as LifelineElement;
}

function drag(from: [number, number], to: [number, number]): void {
  setTool('connector');
  TOOLS.connector.onPointerDown(at(...from));
  TOOLS.connector.onPointerMove(at(...to));
  TOOLS.connector.onPointerUp(at(...to));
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

describe('lifeline commands', () => {
  it('renames and changes the head kind, each one undo step', () => {
    const l = makeLifeline(0);
    stop = connectHistory();
    renameLifeline(l.id, 'Order service');
    setLifelineKind(l.id, 'actor');
    expect(lifeline(l.id).properties).toMatchObject({ name: 'Order service', kind: 'actor' });
    undo();
    expect(lifeline(l.id).properties).toMatchObject({ name: 'Order service', kind: 'object' });
    undo();
    expect(lifeline(l.id).properties.name).toBe('participant');
  });

  it('adds activation bars below each other, edits and deletes them', () => {
    const l = makeLifeline(0);
    stop = connectHistory();
    const first = addActivation(l.id);
    const second = addActivation(l.id);
    const [a, b] = lifeline(l.id).properties.activations;
    expect(a).toMatchObject({ id: first, height: 60 });
    expect(a!.top).toBeCloseTo(HEAD + 20);
    expect(b?.id).toBe(second);
    expect(b!.top).toBeCloseTo(a!.top + a!.height + 20);
    updateActivation(l.id, first, { top: 0, height: 2 });
    // Kept below the head and at least the minimum height.
    expect(lifeline(l.id).properties.activations[0]).toMatchObject({ top: HEAD, height: 8 });
    deleteActivation(l.id, second);
    expect(lifeline(l.id).properties.activations).toHaveLength(1);
    undo();
    expect(lifeline(l.id).properties.activations).toHaveLength(2);
  });

  it('double-click on the head renames, on the line adds a bar centred on the click', () => {
    const l = makeLifeline(0);
    activateElement(l.id, { x: 60, y: 10 });
    expect(useToolStore.getState().interaction).toMatchObject({
      mode: 'EDITING_LIFELINE',
      elementId: l.id,
    });
    useToolStore.getState().setInteraction({ mode: 'IDLE' });
    activateElement(l.id, { x: 60, y: 200 });
    expect(lifeline(l.id).properties.activations).toEqual([
      expect.objectContaining({ top: 170, height: 60 }),
    ]);
  });
});

describe('sequence messages', () => {
  it('draws a message horizontally from the source height to another lifeline', () => {
    const a = makeLifeline(0);
    const b = makeLifeline(300);
    drag([60, 120], [360, 180]);
    const [message] = connectors();
    expect(message?.properties.source).toMatchObject({ elementId: a.id, lifelineY: 120 });
    expect(message?.properties.target).toMatchObject({ elementId: b.id, lifelineY: 120 });
    expect(message?.properties).toMatchObject({
      routing: 'straight',
      startArrowhead: 'none',
      ...MESSAGE_KIND_STYLE.synchronous,
    });
    const { start, end } = connectorGeometry(message!, useCanvasStore.getState().elements);
    expect(start).toEqual({ x: 60, y: 120 });
    expect(end).toEqual({ x: 360, y: 120 });
  });

  it('starts on the edge of an activation bar', () => {
    const a = makeLifeline(0);
    makeLifeline(300);
    activateElement(a.id, { x: 60, y: 120 });
    drag([60, 120], [360, 120]);
    const { start } = connectorGeometry(connectors()[0]!, useCanvasStore.getState().elements);
    expect(start).toEqual({ x: 66, y: 120 });
  });

  it('follows the lifeline when it moves and clamps to the line when it is shortened', () => {
    const a = makeLifeline(0);
    makeLifeline(300);
    drag([60, 300], [360, 300]);
    const message = connectors()[0]!;
    translateElements([a.id], 0, 50);
    let geometry = connectorGeometry(message, useCanvasStore.getState().elements);
    expect(geometry.start).toEqual({ x: 60, y: 350 });
    updateElements({ [a.id]: { height: 200 } });
    geometry = connectorGeometry(message, useCanvasStore.getState().elements)!;
    expect(geometry.start).toEqual({ x: 60, y: 250 });
  });

  it('makes a self-message between two heights of one lifeline, not closer than 8', () => {
    const a = makeLifeline(0);
    drag([60, 100], [60, 104]);
    expect(connectors()).toHaveLength(0);
    drag([60, 100], [60, 160]);
    const [message] = connectors();
    expect(message?.properties.source).toMatchObject({ elementId: a.id, lifelineY: 100 });
    expect(message?.properties.target).toMatchObject({ elementId: a.id, lifelineY: 160 });
  });

  it('re-attaches a dragged end at the new height', () => {
    makeLifeline(0);
    const b = makeLifeline(300);
    drag([60, 100], [360, 100]);
    const message = connectors()[0]!;
    moveConnectorEnd(message.id, 'target', { x: 360, y: 220 });
    const target = (useCanvasStore.getState().elements[message.id] as ConnectorElement).properties
      .target;
    expect(target).toMatchObject({ elementId: b.id, lifelineY: 220 });
    moveConnectorEnd(message.id, 'target', { x: 800, y: 220 });
    const free = (useCanvasStore.getState().elements[message.id] as ConnectorElement).properties
      .target;
    expect(free.elementId).toBeNull();
    expect(free).not.toHaveProperty('lifelineY');
  });

  it('a lifeline-to-shape connector keeps the default routing and heads', () => {
    const a = makeLifeline(0);
    const box = addElement('RECTANGLE', { x: 400, y: 0, width: 100, height: 100 })!;
    const created = addConnector(
      { elementId: a.id, anchor: 'auto', x: 0, y: 0, lifelineY: 100 },
      { elementId: box.id, anchor: 'auto', x: 0, y: 0 },
      'orthogonal',
    ) as ConnectorElement;
    expect(created.properties.routing).toBe('orthogonal');
  });

  it('names the message kind of a connector style', () => {
    expect(messageKindOf({ endArrowhead: 'open-arrow', strokeStyle: 'dashed' })).toBe('reply');
    expect(messageKindOf({ endArrowhead: 'open-arrow', strokeStyle: 'solid' })).toBe(
      'asynchronous',
    );
    expect(messageKindOf({ endArrowhead: 'arrow', strokeStyle: 'dotted' })).toBeNull();
  });

  it('clamps a message row into the head to the head bottom', () => {
    const a = makeLifeline(0);
    expect(messageRow(lifeline(a.id), 5)).toMatchObject({ top: HEAD, height: 0 });
  });
});
