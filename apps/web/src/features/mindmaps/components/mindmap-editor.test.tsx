import type { Board, UserProfile } from '@board/contracts';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { useMapViewportStore } from '../stores/map-viewport-store';
import { useMindMapStore } from '../stores/mindmap-store';
import { BOARD, snapshot, topic, USER } from '../test-fixtures';
import { MindMapEditor } from './mindmap-editor';

const sync = vi.hoisted(() => ({ connect: vi.fn(), disconnect: vi.fn() }));
vi.mock('../sync/connect-mindmap-sync', () => ({
  connectMindMapSync: (...args: unknown[]) => {
    sync.connect(...args);
    return { sync: {}, disconnect: sync.disconnect };
  },
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, className }: { children: ReactNode; className?: string }) => (
    <a href="/" className={className}>
      {children}
    </a>
  ),
}));

/** jsdom has no canvas: a 2D context whose methods do nothing and whose glyphs are 8 px wide. */
function fakeContext(): CanvasRenderingContext2D {
  const target: Record<string | symbol, unknown> = {
    measureText: (text: string) => ({ width: text.length * 8 }),
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    createLinearGradient: () => ({ addColorStop: () => undefined }),
    createRadialGradient: () => ({ addColorStop: () => undefined }),
    createPattern: () => ({}),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
  };
  return new Proxy(target, {
    get: (object, key) => (key in object ? object[key] : () => undefined),
    set: (object, key, value) => {
      object[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

const board = {
  id: BOARD,
  workspaceId: USER,
  workspaceName: 'Team',
  ownerId: USER,
  name: 'Roadmap',
  description: '',
  kind: 'MIND_MAP',
  thumbnailUrl: null,
  visibility: 'WORKSPACE',
  status: 'ACTIVE',
  version: 1,
  role: 'OWNER',
  permissions: { canEdit: true, canComment: true, canManage: true, canDelete: true },
  isFavorite: false,
  createdAt: '2026-12-02T10:00:00.000Z',
  updatedAt: '2026-12-02T10:00:00.000Z',
  archivedAt: null,
} as Board;
const user: UserProfile = {
  id: USER,
  email: 'ada@example.com',
  displayName: 'Ada',
  createdAt: '2026-12-02T10:00:00.000Z',
};

function renderEditor(options: { canEdit?: boolean } = {}) {
  const permissions = { ...board.permissions, canEdit: options.canEdit ?? true };
  return render(
    <MindMapEditor
      board={{ ...board, permissions }}
      user={user}
      snapshot={snapshot([topic('a', BOARD, 'a0', { side: 'RIGHT', title: 'Alpha' })])}
      viewState={{ collapsed: [] }}
    />,
  );
}

const press = (key: string, init: KeyboardEventInit = {}) =>
  act(() => {
    fireEvent.keyDown(window, { key, ...init });
  });

describe('MindMapEditor', () => {
  beforeAll(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(fakeContext);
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
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  it('renders the map with its toolbar and connects the sync for the session', () => {
    const { unmount } = renderEditor();
    expect(screen.getByRole('heading', { name: 'Roadmap' })).toBeTruthy();
    expect(screen.getByTestId('mindmap-canvas').querySelector('canvas')).not.toBeNull();
    const layouts = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Layout' });
    expect([...layouts.options].map((o) => o.text)).toEqual([
      'Mind map',
      'Logic chart',
      'Org chart',
    ]);
    expect(screen.getByTestId('save-status').textContent).toBe('Saved');
    expect(sync.connect).toHaveBeenCalledWith(BOARD, expect.anything(), USER, expect.anything());

    unmount();
    expect(sync.disconnect).toHaveBeenCalledOnce();
    expect(useMindMapStore.getState().session).toBeNull();
  });

  it('writes a child topic from the keyboard: Tab, typing, Enter', () => {
    renderEditor();
    press('Tab');
    const editor = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Topic title' });
    fireEvent.change(editor, { target: { value: 'Child' } });
    act(() => {
      fireEvent.keyDown(editor, { key: 'Enter' });
    });

    const titles = () => Object.values(useMindMapStore.getState().topics).map((t) => t.title);
    expect(titles()).toContain('Child');
    expect(screen.queryByRole('textbox', { name: 'Topic title' })).toBeNull();

    // The title is one undo step (renamed on commit only), the creation another.
    press('z', { ctrlKey: true });
    expect(titles()).toEqual(['Central', 'Alpha', '']);
    press('z', { ctrlKey: true });
    expect(titles()).toEqual(['Central', 'Alpha']);
  });

  it('starts editing with a typed character replacing the title', () => {
    renderEditor();
    press('ą');
    const editor = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Topic title' });
    expect(editor.value).toBe('ą');
  });

  it('does not create or edit topics on a read-only map, but navigates', () => {
    renderEditor({ canEdit: false });
    press('Tab');
    press('a');
    expect(screen.queryByRole('textbox', { name: 'Topic title' })).toBeNull();
    expect(Object.keys(useMindMapStore.getState().topics)).toHaveLength(2);
    press('ArrowRight');
    expect(useMindMapStore.getState().primary).toBe('a');
  });

  it('opens the shortcuts from the toolbar, and with ? when nothing is selected', () => {
    renderEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }));
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();

    act(() => useMindMapStore.getState().select([], null));
    press('?', { shiftKey: true });
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeTruthy();
  });

  it('starts editing in a focused field before a dead key returns, so the composition lands there', () => {
    renderEditor();
    fireEvent.keyDown(window, { key: 'Dead', code: 'BracketLeft' });
    const editor = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Topic title' });
    expect(document.activeElement).toBe(editor);
    expect(editor.value).toBe('');
  });

  it('leaves Tab, Enter and Space on focused controls alone', () => {
    renderEditor();
    const button = screen.getByRole('button', { name: 'Keyboard shortcuts' });
    button.focus();
    for (const key of ['Tab', 'Enter', ' ']) {
      expect(fireEvent.keyDown(button, { key })).toBe(true); // not prevented
    }
    expect(Object.keys(useMindMapStore.getState().topics)).toHaveLength(2);
    expect(useMindMapStore.getState().editing).toBeNull();
  });

  it('keeps the view where the user put it on remote changes and folding, and follows the selection', () => {
    renderEditor();
    const away = { x: -5_000, y: -5_000, zoom: 1 };
    act(() => useMapViewportStore.setState({ viewport: away }));
    const alpha = useMindMapStore.getState().topics.a!;
    act(() =>
      useMindMapStore
        .getState()
        .applyAuthoritative([{ ...alpha, title: 'Renamed elsewhere', version: 2 }]),
    );
    act(() => useMindMapStore.getState().toggleCollapsed('a'));
    expect(useMapViewportStore.getState().viewport).toEqual(away);

    act(() => useMindMapStore.getState().select(['a'], 'a'));
    expect(useMapViewportStore.getState().viewport).not.toEqual(away);
  });
});
