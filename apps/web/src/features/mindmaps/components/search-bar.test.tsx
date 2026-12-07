import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { computeMapLayout } from '../model/use-layout';
import { useMapViewportStore } from '../stores/map-viewport-store';
import { useMindMapStore } from '../stores/mindmap-store';
import { useSidePanelStore } from '../stores/side-panel-store';
import { BOARD, fakeCanvasContext, mindMapBoard, profile, snapshot, topic } from '../test-fixtures';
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

const store = () => useMindMapStore.getState();

/** Central → Alpha (folded, with Żółw, Second and Third), Beta (note mentions a turtle) and Gamma (labelled). */
function renderEditor(options: { outline?: boolean } = {}) {
  render(
    <MindMapEditor
      board={mindMapBoard}
      user={profile}
      snapshot={snapshot([
        topic('a', BOARD, 'a0', { side: 'RIGHT', title: 'Alpha' }),
        topic('a1', 'a', 'a0', { title: 'Żółw' }),
        topic('a2', 'a', 'a1', { title: 'Second' }),
        topic('a3', 'a', 'a2', { title: 'Third' }),
        topic('b', BOARD, 'a1', { side: 'RIGHT', title: 'Beta', note: 'Zolw facts' }),
        topic('c', BOARD, 'a2', { side: 'LEFT', title: 'Gamma', labels: ['ŻÓŁW'] }),
      ])}
      viewState={{ collapsed: ['a'] }}
    />,
  );
  if (options.outline) fireEvent.click(screen.getByRole('button', { name: 'Outline' }));
}

const openSearch = () =>
  act(() => {
    fireEvent.keyDown(window, { key: 'f', code: 'KeyF', ctrlKey: true });
  });
const field = () => screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search topics' });
const type = (text: string) => fireEvent.change(field(), { target: { value: text } });
const pressInField = (key: string, init: KeyboardEventInit = {}) =>
  act(() => {
    fireEvent.keyDown(field(), { key, ...init });
  });
const row = (name: string) => screen.queryByRole('treeitem', { name });

describe('SearchBar', () => {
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

  it('finds Żółw for "zolw" inside a folded branch, and folds it again on Escape', () => {
    renderEditor({ outline: true });
    expect(row('Żółw')).toBeNull();

    openSearch();
    expect(document.activeElement).toBe(field());
    type('zolw');

    expect(screen.getByText('1 / 3')).toBeTruthy();
    expect(row('Żółw')?.getAttribute('aria-selected')).toBe('true');
    expect(row('Alpha')?.getAttribute('aria-expanded')).toBe('true');
    // Unfolded for the search only: the user's folding (saved as view state) is unchanged.
    expect(store().collapsed).toEqual(new Set(['a']));

    pressInField('Escape');
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(row('Żółw')).toBeNull();
    expect(row('Alpha')?.getAttribute('aria-expanded')).toBe('false');
    // The hit folded away: the selection goes to its folded ancestor.
    expect(store().selection).toEqual(['a']);
  });

  it('goes to the next hit with Enter and the previous one with Shift + Enter, wrapping', () => {
    renderEditor({ outline: true });
    openSearch();
    type('zolw');

    pressInField('Enter');
    expect(screen.getByText('2 / 3')).toBeTruthy();
    expect(store().primary).toBe('b');
    pressInField('Enter');
    expect(store().primary).toBe('c');
    pressInField('Enter');
    expect(screen.getByText('1 / 3')).toBeTruthy();
    expect(store().primary).toBe('a1');
    pressInField('Enter', { shiftKey: true });
    expect(screen.getByText('3 / 3')).toBeTruthy();
    expect(store().primary).toBe('c');
  });

  it('shows 0 / 0 without matches and keeps the selection', () => {
    renderEditor({ outline: true });
    openSearch();
    type('nothing here');
    expect(screen.getByText('0 / 0')).toBeTruthy();
    expect(store().selection).toEqual([BOARD]);
  });

  it('keeps a branch unfolded once the user edited inside it', () => {
    renderEditor({ outline: true });
    openSearch();
    type('zolw');
    act(() => store().rename('a1', 'Turtle'));

    pressInField('Escape');
    expect(row('Turtle')).toBeTruthy();
    expect(store().collapsed.has('a')).toBe(false);
  });

  it('centres the map on the hit, where it is once the folding changed', () => {
    const expectCentred = (id: string, collapsed: Set<string>) => {
      const box = computeMapLayout(store().topics, BOARD, collapsed)!.layout.boxes.get(id)!;
      const { viewport } = useMapViewportStore.getState();
      expect(viewport.x).toBeCloseTo(500 - (box.x + box.width / 2) * viewport.zoom);
      expect(viewport.y).toBeCloseTo(350 - (box.y + box.height / 2) * viewport.zoom);
    };
    renderEditor();
    openSearch();
    type('zolw');
    expect(store().primary).toBe('a1');
    expectCentred('a1', new Set());

    // Alpha folds again when the search moves on: Beta is centred where it is drawn then.
    pressInField('Enter');
    expect(store().primary).toBe('b');
    expectCentred('b', new Set(['a']));
  });

  it('opens from a focused button too, but not from a text field', () => {
    renderEditor();
    const button = screen.getByRole('button', { name: 'Keyboard shortcuts' });
    button.focus();
    act(() => {
      fireEvent.keyDown(button, { key: 'f', code: 'KeyF', ctrlKey: true });
    });
    expect(document.activeElement).toBe(field());
    pressInField('Escape');

    const outside = document.createElement('input');
    document.body.append(outside);
    act(() => {
      fireEvent.keyDown(outside, { key: 'f', code: 'KeyF', ctrlKey: true });
    });
    expect(screen.queryByRole('searchbox')).toBeNull();
    outside.remove();
  });

  it('closes with Escape while a search button or the map has the focus, folding the branch again', () => {
    renderEditor({ outline: true });
    openSearch();
    type('zolw');
    const next = screen.getByRole('button', { name: 'Next match' });
    next.focus();
    act(() => {
      fireEvent.keyDown(next, { key: 'Escape' });
    });
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(row('Alpha')?.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(screen.getByRole('button', { name: 'Map' }));
    openSearch();
    type('zolw');
    expect(store().searchRevealed.has('a')).toBe(true);
    const canvas = screen.getByTestId('mindmap-canvas');
    canvas.focus();
    act(() => {
      fireEvent.keyDown(canvas, { key: 'Escape' });
    });
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(store().searchRevealed.size).toBe(0);
    expect(store().selection).toEqual(['a']);
  });

  it('stays open on Escape while a title is edited, in the context menu and in a panel popover', () => {
    renderEditor();
    openSearch();
    type('zolw');
    const searchOpen = () => expect(screen.queryByRole('searchbox')).not.toBeNull();

    // Title editing: Escape cancels the edit only.
    act(() => store().startEditing('b'));
    const title = screen.getByRole('textbox', { name: 'Topic title' });
    act(() => {
      fireEvent.keyDown(title, { key: 'Escape' });
    });
    expect(store().editing).toBeNull();
    searchOpen();

    // Context menu: Escape closes the menu only.
    fireEvent.contextMenu(screen.getByTestId('mindmap-canvas'));
    const menu = screen.getByRole('menu');
    act(() => {
      fireEvent.keyDown(menu, { key: 'Escape' });
    });
    expect(screen.queryByRole('menu')).toBeNull();
    searchOpen();

    // Side-panel popover: Escape closes the popover only.
    act(() => useSidePanelStore.getState().openPopover('labels'));
    const close = screen.getByRole('dialog', { name: 'Labels' }).querySelector('button')!;
    close.focus();
    act(() => {
      fireEvent.keyDown(close, { key: 'Escape' });
    });
    expect(screen.queryByRole('dialog', { name: 'Labels' })).toBeNull();
    searchOpen();
    expect(store().searchRevealed.has('a')).toBe(true);
  });

  it('closes with the Close button, folding the branch again', () => {
    renderEditor({ outline: true });
    openSearch();
    type('zolw');
    fireEvent.click(screen.getByRole('button', { name: 'Close search' }));
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(row('Żółw')).toBeNull();
  });

  it('folds the previous hit again when the query is cleared or matches nothing', () => {
    renderEditor({ outline: true });
    openSearch();
    type('zolw');
    expect(row('Żółw')).toBeTruthy();
    type('');
    expect(row('Żółw')).toBeNull();
    expect(row('Alpha')?.getAttribute('aria-expanded')).toBe('false');

    type('zolw');
    expect(row('Żółw')).toBeTruthy();
    type('zolwx');
    expect(screen.getByText('0 / 0')).toBeTruthy();
    expect(row('Żółw')).toBeNull();
    expect(store().collapsed).toEqual(new Set(['a']));
  });

  it('focuses the open search again with Mod + F', () => {
    renderEditor();
    openSearch();
    type('zolw');
    act(() => (document.activeElement as HTMLElement).blur());
    openSearch();
    expect(document.activeElement).toBe(field());
    expect(field().value).toBe('zolw');
  });
  it('searches only inside the focus', () => {
    renderEditor({ outline: true });
    act(() => store().enterFocus('a'));
    openSearch();
    type('zolw');
    // Beta's note and Gamma's label match too, but they are outside the focus.
    expect(screen.getByText('1 / 1')).toBeTruthy();
    expect(store().primary).toBe('a1');
    expect(store().focusId).toBe('a');
  });
});
