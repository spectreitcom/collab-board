import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { addConnector, addElement, addFrame } from '../../model/editor-commands';
import { resetEditorStores, useCanvasStore, useSelectionStore } from '../../stores';
import { PropertiesPanel } from './properties-panel';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const end = (elementId: string) => ({ elementId, anchor: 'auto' as const, x: 0, y: 0 });

function middleLabel(id: string): string | undefined {
  const element = useCanvasStore.getState().elements[id];
  return element?.type === 'CONNECTOR' ? element.properties.middleLabel : undefined;
}

describe('connector section', () => {
  beforeEach(() => {
    resetEditorStores();
    useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: true });
  });
  afterEach(cleanup);

  it('does not carry a label draft over to another selected connector', () => {
    const a = addElement('RECTANGLE', { x: 0, y: 0, width: 100, height: 50 })!;
    const b = addElement('RECTANGLE', { x: 300, y: 0, width: 100, height: 50 })!;
    const first = addConnector(end(a.id), end(b.id))!;
    const second = addConnector(end(b.id), end(a.id))!;
    act(() => useSelectionStore.getState().select([first.id]));
    render(<PropertiesPanel />);

    fireEvent.change(screen.getByLabelText('Middle label'), { target: { value: 'draft' } });
    // Selection changes while the input keeps focus (e.g. a floating toolbar action).
    act(() => useSelectionStore.getState().select([second.id]));
    expect(screen.getByLabelText('Middle label')).toHaveProperty('value', '');
    fireEvent.blur(screen.getByLabelText('Middle label'));
    expect(middleLabel(second.id)).toBe('');
  });
});

describe('text section', () => {
  beforeEach(() => {
    resetEditorStores();
    useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: true });
  });
  afterEach(cleanup);

  const textProps = (id: string) => {
    const element = useCanvasStore.getState().elements[id];
    if (element?.type !== 'TEXT') throw new Error('expected text');
    return element.properties;
  };

  it('applies a heading style, font size, bold and italic to the selected text box', () => {
    const text = addElement('TEXT', { x: 0, y: 0, width: 240, height: 48 })!;
    act(() => useSelectionStore.getState().select([text.id]));
    render(<PropertiesPanel />);

    fireEvent.change(screen.getByLabelText('Text style'), { target: { value: 'heading1' } });
    expect(textProps(text.id)).toMatchObject({
      textStyle: 'heading1',
      fontSize: 48,
      fontWeight: 'bold',
    });
    fireEvent.change(screen.getByLabelText('Font size'), { target: { value: '64' } });
    expect(textProps(text.id).fontSize).toBe(64);
    fireEvent.click(screen.getByRole('button', { name: 'Bold' }));
    expect(textProps(text.id).fontWeight).toBe('normal');
    fireEvent.click(screen.getByRole('button', { name: 'Italic' }));
    expect(textProps(text.id).fontStyle).toBe('italic');
    expect(screen.getByRole('button', { name: 'Italic' })).toHaveProperty('ariaPressed', 'true');
  });
});

describe('geometry section', () => {
  beforeEach(() => {
    resetEditorStores();
    useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: true });
  });
  afterEach(cleanup);

  it('hides rotation, height and aspect ratio for an entity (its height is derived)', () => {
    const entity = addElement('ENTITY', { x: 0, y: 0, width: 240, height: 100 })!;
    act(() => useSelectionStore.getState().select([entity.id]));
    render(<PropertiesPanel />);
    expect(screen.getByLabelText('Width')).toBeTruthy();
    expect(screen.queryByLabelText('Rotation')).toBeNull();
    expect(screen.queryByLabelText('Height')).toBeNull();
    expect(screen.queryByLabelText('Keep aspect ratio')).toBeNull();
  });

  it('keeps rotation, height and aspect ratio for a rectangle', () => {
    const rect = addElement('RECTANGLE', { x: 0, y: 0, width: 100, height: 50 })!;
    act(() => useSelectionStore.getState().select([rect.id]));
    render(<PropertiesPanel />);
    expect(screen.getByLabelText('Rotation')).toBeTruthy();
    expect(screen.getByLabelText('Height')).toBeTruthy();
    expect(screen.getByLabelText('Keep aspect ratio')).toBeTruthy();
  });
});

describe('sequence diagram sections', () => {
  beforeEach(() => {
    resetEditorStores();
    useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: true });
  });
  afterEach(cleanup);

  const element = (id: string) => useCanvasStore.getState().elements[id];

  it('sets the message kind of a connector on lifelines', () => {
    const a = addElement('LIFELINE', { x: 0, y: 0, width: 120, height: 360 })!;
    const b = addElement('LIFELINE', { x: 300, y: 0, width: 120, height: 360 })!;
    const message = addConnector(
      { ...end(a.id), lifelineY: 100 },
      { ...end(b.id), lifelineY: 100 },
    )!;
    act(() => useSelectionStore.getState().select([message.id]));
    render(<PropertiesPanel />);
    expect(screen.getByRole('radio', { name: 'Synchronous' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Reply' }));
    expect(element(message.id)?.properties).toMatchObject({
      endArrowhead: 'open-arrow',
      strokeStyle: 'dashed',
    });
  });

  it('shows no message kind for an ordinary connector', () => {
    const a = addElement('RECTANGLE', { x: 0, y: 0, width: 100, height: 50 })!;
    const b = addElement('RECTANGLE', { x: 300, y: 0, width: 100, height: 50 })!;
    const connector = addConnector(end(a.id), end(b.id))!;
    act(() => useSelectionStore.getState().select([connector.id]));
    render(<PropertiesPanel />);
    expect(screen.queryByRole('radiogroup', { name: 'Message kind' })).toBeNull();
  });

  it('edits the head kind and activations of a lifeline, without rotation', () => {
    const l = addElement('LIFELINE', { x: 0, y: 0, width: 120, height: 360 })!;
    act(() => useSelectionStore.getState().select([l.id]));
    render(<PropertiesPanel />);
    expect(screen.queryByLabelText('Rotation')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Actor' }));
    fireEvent.click(screen.getByRole('button', { name: /Add activation/ }));
    const lifeline = element(l.id);
    if (lifeline?.type !== 'LIFELINE') throw new Error('expected lifeline');
    expect(lifeline.properties.kind).toBe('actor');
    expect(lifeline.properties.activations).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Delete activation' }));
    const after = element(l.id);
    expect(after?.type === 'LIFELINE' && after.properties.activations).toEqual([]);
  });
});

describe('pool section', () => {
  beforeEach(() => {
    resetEditorStores();
    useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: true });
  });
  afterEach(cleanup);

  it('lists the lanes and edits a lane height, adds and deletes lanes', () => {
    const pool = addFrame({ x: 0, y: 0, width: 800, height: 400 }, true)!;
    act(() => useSelectionStore.getState().select([pool.id]));
    render(<PropertiesPanel />);
    const height = screen.getByLabelText('Height of Lane 1');
    fireEvent.change(height, { target: { value: '250' } });
    fireEvent.keyDown(height, { key: 'Enter' });
    expect(useCanvasStore.getState().elements[pool.id]?.height).toBe(450);
    fireEvent.click(screen.getByRole('button', { name: /Add lane/ }));
    expect(screen.getByLabelText('Name of Lane 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Lane 1' }));
    const after = useCanvasStore.getState().elements[pool.id];
    expect(after?.type === 'FRAME' && after.properties.lanes?.map((l) => l.name)).toEqual([
      'Lane 2',
      'Lane 3',
    ]);
  });

  it('shows no lanes for a plain frame', () => {
    const plain = addFrame({ x: 0, y: 0, width: 800, height: 400 })!;
    act(() => useSelectionStore.getState().select([plain.id]));
    render(<PropertiesPanel />);
    expect(screen.queryByRole('button', { name: /Add lane/ })).toBeNull();
  });
});
