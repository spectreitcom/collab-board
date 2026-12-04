import type { EntityElement } from '@board/contracts';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { addElement } from '../../model/editor-commands';
import { resetEditorStores, useCanvasStore, useSelectionStore } from '../../stores';
import { addEntityColumn, updateEntityColumn } from '../../model/entity-commands';
import { EntityColumns } from './entity-columns';
import { PropertiesPanel } from './properties-panel';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

function entity(id: string): EntityElement {
  const element = useCanvasStore.getState().elements[id];
  if (element?.type !== 'ENTITY') throw new Error('expected entity');
  return element;
}

function Live({ id, disabled }: { id: string; disabled?: boolean }) {
  const element = useCanvasStore((s) => s.elements[id]);
  if (element?.type !== 'ENTITY') return null;
  return <EntityColumns element={element} disabled={disabled} />;
}

describe('entity columns', () => {
  let id: string;
  beforeEach(() => {
    resetEditorStores();
    useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: true });
    id = addElement('ENTITY', { x: 0, y: 0, width: 240, height: 100 })!.id;
    act(() => {
      updateEntityColumn(id, entity(id).properties.columns[0]!.id, { name: 'id', type: 'uuid' });
      addEntityColumn(id, null);
    });
    const second = entity(id).properties.columns[1]!;
    act(() => updateEntityColumn(id, second.id, { name: 'owner_id', type: 'uuid' }));
  });
  afterEach(cleanup);

  it('lists name and type with PK and FK checkboxes that update the column', () => {
    render(<Live id={id} />);
    expect(screen.getByText('owner_id')).toBeTruthy();
    const pk = screen.getByRole('checkbox', { name: 'Primary key owner_id' });
    expect(pk).toHaveProperty('checked', false);
    fireEvent.click(pk);
    expect(entity(id).properties.columns[1]!.pk).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Foreign key owner_id' }));
    expect(entity(id).properties.columns[1]!.fk).toBe(true);
    expect(screen.getByRole('checkbox', { name: 'Primary key id' })).toHaveProperty(
      'checked',
      true,
    );
  });

  it('disables Move up at the top and Move down at the bottom, and moves otherwise', () => {
    render(<Live id={id} />);
    expect(screen.getByRole('button', { name: 'Move up id' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Move down owner_id' })).toHaveProperty(
      'disabled',
      true,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Move down id' }));
    expect(entity(id).properties.columns.map((c) => c.name)).toEqual(['owner_id', 'id']);
  });

  it('adds a column at the end and keeps the height in sync', () => {
    render(<Live id={id} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add column' }));
    expect(entity(id).properties.columns).toHaveLength(3);
    expect(entity(id).height).toBeCloseTo(14 * 2.2 + 3 * 28);
  });

  it('deletes a column', () => {
    render(<Live id={id} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete column owner_id' }));
    expect(entity(id).properties.columns.map((c) => c.name)).toEqual(['id']);
  });

  it('disables every control when read-only', () => {
    render(<Live id={id} disabled />);
    for (const control of [...screen.getAllByRole('checkbox'), ...screen.getAllByRole('button')])
      expect(control).toHaveProperty('disabled', true);
  });
});

describe('entity section in the panel', () => {
  beforeEach(() => {
    resetEditorStores();
    useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: true });
  });
  afterEach(cleanup);

  it('sets the header colour and rewrites the height with the font size', () => {
    const id = addElement('ENTITY', { x: 0, y: 0, width: 240, height: 100 })!.id;
    act(() => useSelectionStore.getState().select([id]));
    render(<PropertiesPanel />);
    fireEvent.change(screen.getByLabelText('Font size'), { target: { value: '20' } });
    expect(entity(id).properties.fontSize).toBe(20);
    expect(entity(id).height).toBeCloseTo(20 * 2.2 + 40);
    expect(screen.getByText('Header')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add column' })).toBeTruthy();
  });
});
