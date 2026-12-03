import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useMindMapStore } from '../stores/mindmap-store';
import { useStructureToolStore } from '../stores/structure-tool-store';
import { seedStructureTestMap } from '../structure-test-map';
import { SESSION } from '../test-fixtures';
import { TopicContextMenu } from './topic-context-menu';

const store = () => useMindMapStore.getState();

function openMenu(canEdit = true) {
  useMindMapStore.setState({ session: { ...SESSION, canEdit } });
  render(
    <TopicContextMenu>
      <div data-testid="area">map</div>
    </TopicContextMenu>,
  );
  fireEvent.contextMenu(screen.getByTestId('area'));
}

describe('TopicContextMenu structure entries', () => {
  beforeEach(() => void seedStructureTestMap());
  afterEach(() => {
    cleanup();
    useStructureToolStore.setState({ relationshipFrom: null });
  });

  it('offers relationship, boundary and summary for a selected topic', () => {
    act(() => store().select(['a1'], 'a1'));
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: /Add relationship/ }));
    expect(useStructureToolStore.getState().relationshipFrom).toBe('a1');
  });

  it('adds a summary from the menu', () => {
    act(() => store().select(['b1'], 'b1'));
    openMenu();
    expect(screen.getByRole('menuitem', { name: /Add boundary/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: /Add summary/ }));
    expect(Object.values(store().summaries).map((s) => s.memberIds)).toContainEqual(['b1']);
  });

  it('deletes a selected relationship', () => {
    act(() => store().selectStructure({ kind: 'relationships', id: 'r' }));
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: /Delete relationship/ }));
    expect(store().relationships.r).toBeUndefined();
  });

  it('offers nothing that changes a read-only map', () => {
    act(() => store().selectStructure({ kind: 'boundaries', id: 'g' }));
    openMenu(false);
    expect(screen.queryByRole('menuitem', { name: /Delete boundary/ })).toBeNull();
    act(() => store().select(['a1'], 'a1'));
    expect(screen.queryByRole('menuitem', { name: /Add relationship/ })).toBeNull();
  });
});
