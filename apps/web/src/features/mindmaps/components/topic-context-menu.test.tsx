import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

describe('TopicContextMenu clipboard entries', () => {
  beforeEach(() => void seedStructureTestMap());
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('duplicates the selected topic', () => {
    act(() => store().select(['b1'], 'b1'));
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: /Duplicate/ }));
    expect(Object.values(store().topics).filter((t) => t.title === 'B1')).toHaveLength(2);
  });

  it('pastes the system clipboard text under the selected topic', async () => {
    vi.stubGlobal('navigator', {
      ...navigator,
      clipboard: { readText: () => Promise.resolve('Pasted one\n  Pasted two') },
    });
    act(() => store().select(['b1'], 'b1'));
    openMenu();
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: /Paste/ }));
      await Promise.resolve();
    });
    const pasted = Object.values(store().topics).find((t) => t.title === 'Pasted one');
    expect(pasted?.parentId).toBe('b1');
  });

  it('offers only copy on a read-only map', () => {
    act(() => store().select(['b1'], 'b1'));
    openMenu(false);
    expect(screen.getByRole('menuitem', { name: /Copy/ })).toBeTruthy();
    for (const name of [/Cut/, /Paste/, /Duplicate/])
      expect(screen.queryByRole('menuitem', { name })).toBeNull();
  });

  it('does not offer cut or duplicate on the central topic', () => {
    act(() => store().select([SESSION.boardId], SESSION.boardId));
    openMenu();
    expect(screen.getByRole('menuitem', { name: /Copy/ })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: /Paste/ })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: /Cut/ })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: /Duplicate/ })).toBeNull();
  });
});

describe('TopicContextMenu focus entries', () => {
  beforeEach(() => void seedStructureTestMap());
  afterEach(cleanup);

  it('focuses a topic, and offers only child actions and Exit focus on the focus topic', () => {
    act(() => store().select(['a'], 'a'));
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: /Focus on topic/ }));
    expect(store().focusId).toBe('a');
    cleanup();

    act(() => store().select(['a'], 'a'));
    openMenu();
    expect(screen.getByRole('menuitem', { name: /Add child topic/ })).toBeTruthy();
    for (const name of [/Add sibling/, /Add parent/, /Add boundary/, /Duplicate/, /Collapse/]) {
      expect(screen.queryByRole('menuitem', { name })).toBeNull();
    }
    fireEvent.click(screen.getByRole('menuitem', { name: /Exit focus/ }));
    expect(store().focusId).toBeNull();
  });

  it('offers focus on read-only maps, but not on the central topic', () => {
    act(() => store().select(['b'], 'b'));
    openMenu(false);
    expect(screen.getByRole('menuitem', { name: /Focus on topic/ })).toBeTruthy();
    cleanup();
    act(() => store().select([store().session!.boardId], store().session!.boardId));
    openMenu(false);
    expect(screen.queryByRole('menuitem', { name: /Focus on topic/ })).toBeNull();
  });
});
