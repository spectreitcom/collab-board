import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { useMindMapStore } from '../stores/mindmap-store';
import {
  BOARD,
  boundary,
  fakeCanvasContext,
  mindMapBoard,
  profile,
  relationship,
  snapshot,
  summary,
  topic,
} from '../test-fixtures';
import { MindMapEditor } from './mindmap-editor';

// The header bell needs a QueryClient; these tests do not exercise notifications.
vi.mock('~/features/notifications/components/notification-bell', () => ({
  NotificationBell: () => null,
}));

vi.mock('../sync/connect-mindmap-sync', () => ({
  connectMindMapSync: () => ({ sync: {}, disconnect: () => undefined }),
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, className }: { children: ReactNode; className?: string }) => (
    <a href="/" className={className}>
      {children}
    </a>
  ),
}));

/** Central → Alpha (folded, with Alpha 1) and Beta. */
function renderOutline(options: { canEdit?: boolean } = {}) {
  const permissions = { ...mindMapBoard.permissions, canEdit: options.canEdit ?? true };
  render(
    <MindMapEditor
      board={{ ...mindMapBoard, permissions }}
      user={profile}
      snapshot={snapshot([
        topic('a', BOARD, 'a0', { side: 'RIGHT', title: 'Alpha' }),
        topic('a1', 'a', 'a0', { title: 'Alpha 1' }),
        topic('b', BOARD, 'a1', { side: 'RIGHT', title: 'Beta' }),
      ])}
      viewState={{ collapsed: ['a'] }}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Outline' }));
  return screen.getByRole('tree', { name: 'Outline' });
}

const press = (key: string, init: KeyboardEventInit = {}) =>
  act(() => {
    fireEvent.keyDown(window, { key, ...init });
  });

const row = (name: string) => screen.getByRole('treeitem', { name });
const selectedRow = () =>
  screen.getAllByRole('treeitem').filter((item) => item.getAttribute('aria-selected') === 'true');

describe('OutlineView', () => {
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
  });
  afterEach(cleanup);

  it('renders the visible topics as a nested tree with levels, folding and selection', () => {
    renderOutline();
    expect(screen.queryByTestId('mindmap-canvas')).toBeNull();
    const central = row('Central');
    expect(central.getAttribute('aria-level')).toBe('1');
    expect(central.getAttribute('aria-expanded')).toBe('true');
    expect(central.getAttribute('aria-selected')).toBe('true');
    const alpha = row('Alpha');
    expect(alpha.getAttribute('aria-level')).toBe('2');
    expect(alpha.getAttribute('aria-expanded')).toBe('false');
    expect(row('Beta').hasAttribute('aria-expanded')).toBe(false);
    // Folded children are not rendered.
    expect(screen.queryByRole('treeitem', { name: 'Alpha 1' })).toBeNull();
  });

  it('adds an indented row in edit mode when Tab is pressed on the selected row', () => {
    renderOutline();
    fireEvent.click(within(row('Beta')).getByText('Beta'));
    press('Tab');

    const editor = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Topic title' });
    const editedRow = editor.closest('[role="treeitem"]')!;
    expect(editedRow.getAttribute('aria-level')).toBe('3');
    expect(editedRow.parentElement?.closest('[role="treeitem"]')).toBe(row('Beta'));
    expect(document.activeElement).toBe(editor);

    fireEvent.change(editor, { target: { value: 'Child' } });
    act(() => {
      fireEvent.keyDown(editor, { key: 'Enter' });
    });
    expect(screen.queryByRole('textbox', { name: 'Topic title' })).toBeNull();
    expect(row('Child').getAttribute('aria-level')).toBe('3');
    expect(row('Child').getAttribute('aria-selected')).toBe('true');
    const created = Object.values(useMindMapStore.getState().topics).find(
      (t) => t.title === 'Child',
    );
    expect(created?.parentId).toBe('b');
  });

  it('moves with the arrows by rows: down skips folded children, left goes to the parent', () => {
    renderOutline();
    press('ArrowDown');
    expect(selectedRow()).toEqual([row('Alpha')]);
    press('ArrowDown');
    expect(selectedRow()).toEqual([row('Beta')]);
    press('ArrowDown');
    expect(selectedRow()).toEqual([row('Beta')]);
    press('ArrowUp');
    expect(selectedRow()).toEqual([row('Alpha')]);
    press('ArrowLeft');
    expect(selectedRow()).toEqual([row('Central')]);
    press('ArrowRight');
    expect(selectedRow()).toEqual([row('Alpha')]);

    // Unfolded, the child is the next row.
    press('/', { ctrlKey: true, code: 'Slash' });
    expect(row('Alpha').getAttribute('aria-expanded')).toBe('true');
    press('ArrowDown');
    expect(selectedRow()).toEqual([row('Alpha 1')]);
  });

  it('keeps the selection when the view is switched', () => {
    renderOutline();
    fireEvent.click(within(row('Beta')).getByText('Beta'));
    press('o', { ctrlKey: true, shiftKey: true });
    expect(screen.getByTestId('mindmap-canvas')).toBeTruthy();
    expect(useMindMapStore.getState().primary).toBe('b');
    press('o', { ctrlKey: true, shiftKey: true });
    expect(selectedRow()).toEqual([row('Beta')]);
  });

  it('edits titles with the same commit semantics: Escape keeps the old title', () => {
    renderOutline();
    fireEvent.doubleClick(within(row('Beta')).getByText('Beta'));
    const editor = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Topic title' });
    expect(editor.value).toBe('Beta');
    fireEvent.change(editor, { target: { value: 'Gamma' } });
    act(() => {
      fireEvent.keyDown(editor, { key: 'Escape' });
    });
    expect(useMindMapStore.getState().topics.b?.title).toBe('Beta');

    press('F2');
    const again = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Topic title' });
    fireEvent.change(again, { target: { value: 'Gamma' } });
    act(() => {
      fireEvent.keyDown(again, { key: 'Tab' });
    });
    expect(useMindMapStore.getState().topics.b?.title).toBe('Gamma');
    // Tab committed and added a child in edit mode.
    const child = screen.getByRole('textbox', { name: 'Topic title' }).closest('[role="treeitem"]');
    expect(child?.getAttribute('aria-level')).toBe('3');
  });

  it('lists summary topics after their last member (Σ) and floating topics after the main tree', () => {
    render(
      <MindMapEditor
        board={{ ...mindMapBoard, permissions: { ...mindMapBoard.permissions, canEdit: false } }}
        user={profile}
        snapshot={snapshot(
          [
            topic('a', BOARD, 'a0', { side: 'RIGHT', title: 'Alpha' }),
            topic('a1', 'a', 'a0', { title: 'Alpha 1' }),
            topic('a2', 'a', 'a1', { title: 'Alpha 2' }),
            topic('s', 'a', 'a0', { title: 'Sum', summaryId: 'sum' }),
            topic('f', null, 'a0', { title: 'Loose', floatingPosition: { x: 300, y: 200 } }),
            topic('f1', 'f', 'a0', { title: 'Loose child' }),
          ],
          {
            relationships: [relationship('r', 'a1', 'f', { label: 'Link label' })],
            boundaries: [boundary('g', 'a', ['a1', 'a2'], { title: 'Group title' })],
            summaries: [summary('sum', 'a', ['a1'], 's')],
          },
        )}
        viewState={{ collapsed: [] }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Outline' }));
    const tree = screen.getByRole('tree', { name: 'Outline' });

    expect(screen.getAllByRole('treeitem').map((item) => item.id)).toEqual([
      `outline-topic-${BOARD}`,
      'outline-topic-a',
      'outline-topic-a1',
      'outline-topic-s',
      'outline-topic-a2',
      'outline-topic-f',
      'outline-topic-f1',
    ]);
    expect(row('Σ Sum').getAttribute('aria-level')).toBe('3');

    const floating = within(tree).getByRole('group', { name: 'Floating topics' });
    expect(
      within(floating).getByRole('treeitem', { name: 'Loose' }).getAttribute('aria-level'),
    ).toBe('1');
    expect(within(floating).getByRole('treeitem', { name: 'Loose child' })).toBeTruthy();
    expect(screen.queryByText('Link label')).toBeNull();
    expect(screen.queryByText('Group title')).toBeNull();
  });

  it('folds a summary topic with children by its chevron and by the keyboard', () => {
    render(
      <MindMapEditor
        board={mindMapBoard}
        user={profile}
        snapshot={snapshot(
          [
            topic('a', BOARD, 'a0', { side: 'RIGHT', title: 'Alpha' }),
            topic('a1', 'a', 'a0', { title: 'Alpha 1' }),
            topic('s', 'a', 'a1', { title: 'Sum', summaryId: 'sum' }),
            topic('s1', 's', 'a0', { title: 'Sum child' }),
          ],
          { summaries: [summary('sum', 'a', ['a1'], 's')] },
        )}
        viewState={{ collapsed: [] }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Outline' }));
    expect(row('Σ Sum').getAttribute('aria-expanded')).toBe('true');

    fireEvent.click(within(row('Σ Sum')).getByRole('button', { name: 'Collapse' }));
    expect(row('Σ Sum').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('treeitem', { name: 'Sum child' })).toBeNull();

    fireEvent.click(within(row('Σ Sum')).getByText('Σ Sum'));
    press('/', { ctrlKey: true, code: 'Slash' });
    expect(row('Σ Sum').getAttribute('aria-expanded')).toBe('true');
    expect(row('Sum child')).toBeTruthy();
  });

  it('lets read-only users navigate and fold, but not edit', () => {
    renderOutline({ canEdit: false });
    press('ArrowDown');
    fireEvent.click(within(row('Alpha')).getByRole('button', { name: 'Expand' }));
    expect(row('Alpha').getAttribute('aria-expanded')).toBe('true');
    expect(row('Alpha 1')).toBeTruthy();
    press('Tab');
    fireEvent.doubleClick(within(row('Alpha')).getByText('Alpha'));
    expect(screen.queryByRole('textbox', { name: 'Topic title' })).toBeNull();
    expect(Object.keys(useMindMapStore.getState().topics)).toHaveLength(4);
  });
});
