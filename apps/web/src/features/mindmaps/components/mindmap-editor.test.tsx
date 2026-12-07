import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { MindMapSnapshot, MindMapTopic } from '@board/contracts';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { useSyncStore } from '~/lib/sync/sync-store';

import { computeMapLayout, DEFAULT_APPEARANCE } from '../model/use-layout';
import { useMapViewportStore } from '../stores/map-viewport-store';
import { useMindMapStore } from '../stores/mindmap-store';
import { useStructureToolStore } from '../stores/structure-tool-store';
import { SIDE_PANEL_STORAGE_KEY, useSidePanelStore } from '../stores/side-panel-store';
import {
  BOARD,
  boundary,
  fakeCanvasContext,
  mindMapBoard as board,
  profile as user,
  relationship,
  snapshot,
  topic,
  USER,
} from '../test-fixtures';
import { MindMapEditor } from './mindmap-editor';

const sync = vi.hoisted(() => ({ connect: vi.fn(), disconnect: vi.fn() }));
// The header bell needs a QueryClient; these tests do not exercise notifications.
vi.mock('~/features/notifications/components/notification-bell', () => ({
  NotificationBell: () => null,
}));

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

function renderEditor(options: { canEdit?: boolean; snapshot?: MindMapSnapshot } = {}) {
  const permissions = { ...board.permissions, canEdit: options.canEdit ?? true };
  return render(
    <MindMapEditor
      board={{ ...board, permissions }}
      user={user}
      snapshot={
        options.snapshot ?? snapshot([topic('a', BOARD, 'a0', { side: 'RIGHT', title: 'Alpha' })])
      }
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
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useSidePanelStore.setState({ open: false, tab: 'format', popover: null });
  });
  afterEach(cleanup);

  it('renders the map with its toolbar and connects the sync for the session', () => {
    const { unmount } = renderEditor();
    expect(screen.getByRole('heading', { name: 'Roadmap' })).toBeTruthy();
    expect(screen.getByTestId('mindmap-canvas').querySelector('canvas')).not.toBeNull();
    const layouts = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Layout' });
    expect([...layouts.options].map((o) => o.text)).toEqual([
      'Mind map',
      'Logic chart (right)',
      'Logic chart (left)',
      'Org chart',
      'Tree',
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

  it('opens the export from the More menu, on read-only maps too', async () => {
    renderEditor({ canEdit: false });
    const more = screen.getByRole('button', { name: 'More' });
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(more);
    expect(more.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Export…' }), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(more);

    fireEvent.click(more);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export…' }));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Export' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download PNG' })).toBeTruthy();

    // Closing the dialog gives the focus back to the More button, not to the page.
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    // Radix moves the focus on close in a timeout.
    await waitFor(() => expect(document.activeElement).toBe(more));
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

  it('shows a failing offline queue until the editor closes, whatever the save status does', () => {
    const { unmount } = renderEditor();
    const options = sync.connect.mock.calls[0]![3] as {
      onPersistFailure: (message: string) => void;
    };
    act(() => options.onPersistFailure('Offline protection unavailable: test'));
    act(() => useSyncStore.getState().setStatus('saving'));
    act(() => useSyncStore.getState().setStatus('saved'));

    expect(screen.getByTestId('persist-notice').textContent).toBe(
      'Offline protection unavailable: test',
    );
    expect(screen.getByTestId('save-status').textContent).toBe('Saved');
    unmount();
    expect(screen.queryByTestId('persist-notice')).toBeNull();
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

  it('sets and clears the priority with Mod + 1 / Mod + 0, keeping the keys from the browser', () => {
    renderEditor();
    act(() => useMindMapStore.getState().select(['a'], 'a'));
    let notPrevented = true;
    act(() => {
      notPrevented = fireEvent.keyDown(window, { key: '1', code: 'Digit1', ctrlKey: true });
    });
    expect(notPrevented).toBe(false);
    expect(useMindMapStore.getState().topics.a?.markers).toEqual(['priority-1']);
    press('0', { code: 'Digit0', ctrlKey: true });
    expect(useMindMapStore.getState().topics.a?.markers).toEqual([]);
  });

  it('opens the labels popover with Mod + L (not the address bar) and adds a label', () => {
    renderEditor();
    act(() => useMindMapStore.getState().select(['a'], 'a'));
    let notPrevented = true;
    act(() => {
      notPrevented = fireEvent.keyDown(window, { key: 'l', code: 'KeyL', ctrlKey: true });
    });
    expect(notPrevented).toBe(false);
    const field = screen.getByRole('textbox', { name: 'New label' });
    expect(document.activeElement).toBe(field);
    fireEvent.change(field, { target: { value: ' Urgent ' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(useMindMapStore.getState().topics.a?.labels).toEqual(['Urgent']);
    fireEvent.change(field, { target: { value: 'urgent' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(screen.getByRole('alert').textContent).toBe('This label is already on the topic.');
    expect(useMindMapStore.getState().topics.a?.labels).toEqual(['Urgent']);
  });

  it('saves a hyperlink from the Mod + K popover', () => {
    renderEditor();
    act(() => useMindMapStore.getState().select(['a'], 'a'));
    press('k', { code: 'KeyK', ctrlKey: true });
    const field = screen.getByRole('textbox', { name: 'Link address' });
    fireEvent.change(field, { target: { value: 'ftp://example.com/file' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(useMindMapStore.getState().topics.a?.hyperlink).toBeNull();
    fireEvent.change(field, { target: { value: 'example.com/page' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(useMindMapStore.getState().topics.a?.hyperlink).toBe('https://example.com/page');
    expect(screen.queryByRole('dialog', { name: 'Hyperlink' })).toBeNull();
  });

  it('a half-typed label lands on its own topic when another topic is selected', () => {
    renderEditor();
    act(() => useMindMapStore.getState().select(['a'], 'a'));
    press('l', { code: 'KeyL', ctrlKey: true });
    fireEvent.change(screen.getByRole('textbox', { name: 'New label' }), {
      target: { value: ' Half ' },
    });
    act(() => useMindMapStore.getState().select([BOARD], BOARD));
    expect(useMindMapStore.getState().topics.a?.labels).toEqual(['Half']);
    expect(useMindMapStore.getState().topics[BOARD]?.labels).toEqual([]);
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'New label' }).value).toBe('');

    // Escape discards the draft; an invalid one (a duplicate) is dropped.
    fireEvent.change(screen.getByRole('textbox', { name: 'New label' }), {
      target: { value: 'x'.repeat(10) },
    });
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'New label' }), { key: 'Escape' });
    expect(useMindMapStore.getState().topics[BOARD]?.labels).toEqual([]);
    act(() => useMindMapStore.getState().select(['a'], 'a'));
    press('l', { code: 'KeyL', ctrlKey: true });
    fireEvent.change(screen.getByRole('textbox', { name: 'New label' }), {
      target: { value: 'half' },
    });
    act(() => useMindMapStore.getState().select([BOARD], BOARD));
    expect(useMindMapStore.getState().topics.a?.labels).toEqual(['Half']);
  });

  it('a half-typed valid link lands on its own topic when another topic is selected', () => {
    renderEditor();
    act(() => useMindMapStore.getState().select(['a'], 'a'));
    press('k', { code: 'KeyK', ctrlKey: true });
    fireEvent.change(screen.getByRole('textbox', { name: 'Link address' }), {
      target: { value: 'example.com/half' },
    });
    act(() => useMindMapStore.getState().select([BOARD], BOARD));
    expect(useMindMapStore.getState().topics.a?.hyperlink).toBe('https://example.com/half');
    expect(useMindMapStore.getState().topics[BOARD]?.hyperlink).toBeNull();

    // Invalid drafts are dropped; Escape discards the draft.
    fireEvent.change(screen.getByRole('textbox', { name: 'Link address' }), {
      target: { value: 'ftp://example.com/file' },
    });
    act(() => useMindMapStore.getState().select(['a'], 'a'));
    expect(useMindMapStore.getState().topics[BOARD]?.hyperlink).toBeNull();
    fireEvent.change(screen.getByRole('textbox', { name: 'Link address' }), {
      target: { value: 'example.com/other' },
    });
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Link address' }), { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Hyperlink' })).toBeNull();
    expect(useMindMapStore.getState().topics.a?.hyperlink).toBe('https://example.com/half');

    // "Remove link" is not undone by the address still in the field.
    press('k', { code: 'KeyK', ctrlKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Remove link' }));
    expect(screen.queryByRole('dialog', { name: 'Hyperlink' })).toBeNull();
    expect(useMindMapStore.getState().topics.a?.hyperlink).toBeNull();
  });

  it('an untouched hyperlink popover does not revert a link changed elsewhere', () => {
    renderEditor();
    const setLink = (hyperlink: string | null) =>
      act(() =>
        useMindMapStore.getState().applyAuthoritative([
          {
            ...useMindMapStore.getState().topics.a!,
            hyperlink,
            version: useMindMapStore.getState().topics.a!.version + 1,
          },
        ]),
      );
    setLink('https://x.example/');
    act(() => useMindMapStore.getState().select(['a'], 'a'));
    press('k', { code: 'KeyK', ctrlKey: true });
    setLink('https://y.example/');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(useMindMapStore.getState().topics.a?.hyperlink).toBe('https://y.example/');

    // Removed elsewhere while open: closing keeps it removed.
    press('k', { code: 'KeyK', ctrlKey: true });
    setLink(null);
    act(() => useMindMapStore.getState().select([BOARD], BOARD));
    expect(useMindMapStore.getState().topics.a?.hyperlink).toBeNull();

    // A typed change is still saved.
    act(() => useMindMapStore.getState().select(['a'], 'a'));
    fireEvent.change(screen.getByRole('textbox', { name: 'Link address' }), {
      target: { value: 'z.example' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(useMindMapStore.getState().topics.a?.hyperlink).toBe('https://z.example/');
  });

  it('toggles the side panel from the toolbar and remembers it', () => {
    renderEditor();
    expect(screen.queryByRole('complementary', { name: 'Topic panel' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Side panel' }));
    expect(screen.getByRole('complementary', { name: 'Topic panel' })).toBeTruthy();
    expect(localStorage.getItem(SIDE_PANEL_STORAGE_KEY)).toBe('open');
    fireEvent.click(screen.getByRole('button', { name: 'Close panel' }));
    expect(screen.queryByRole('complementary', { name: 'Topic panel' })).toBeNull();
    expect(localStorage.getItem(SIDE_PANEL_STORAGE_KEY)).toBe('closed');
  });

  it('toggles markers from the Markers tab, one per group', () => {
    renderEditor();
    act(() => useMindMapStore.getState().select(['a'], 'a'));
    act(() => useSidePanelStore.getState().setOpen(true));
    fireEvent.click(screen.getByRole('tab', { name: 'Markers' }));
    fireEvent.click(screen.getByRole('button', { name: 'priority 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'priority 3' }));
    expect(useMindMapStore.getState().topics.a?.markers).toEqual(['priority-3']);
    expect(screen.getByRole('button', { name: 'priority 3' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
  });

  it('switches the theme from the toolbar and styles a topic from the Format tab', () => {
    renderEditor();
    fireEvent.change(screen.getByRole('combobox', { name: 'Theme' }), {
      target: { value: 'dark' },
    });
    expect(useMindMapStore.getState().settings?.theme).toBe('dark');

    act(() => useMindMapStore.getState().select(['a'], 'a'));
    act(() => useSidePanelStore.getState().setOpen(true));
    // Main topics are bold in the theme: the toggle turns it off.
    fireEvent.click(screen.getByRole('button', { name: 'Bold' }));
    expect(useMindMapStore.getState().topics.a?.style.bold).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Fill #fb7185' }));
    expect(useMindMapStore.getState().topics.a?.style).toEqual({ bold: false, fill: '#fb7185' });
    fireEvent.click(screen.getByRole('button', { name: 'Reset style' }));
    expect(useMindMapStore.getState().topics.a?.style).toEqual({});
  });

  it('shows the panel read-only on a view-only map', () => {
    renderEditor({ canEdit: false });
    act(() => useSidePanelStore.getState().setOpen(true));
    act(() => useMindMapStore.getState().select(['a'], 'a'));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Bold' }).disabled).toBe(true);
    press('l', { code: 'KeyL', ctrlKey: true });
    expect(screen.queryByRole('dialog', { name: 'Labels' })).toBeNull();
  });

  it('opens the note with Mod + Shift + Enter', () => {
    renderEditor();
    act(() => useMindMapStore.getState().select(['a'], 'a'));
    press('Enter', { ctrlKey: true, shiftKey: true });
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Note' })).toBe(
      document.activeElement,
    );
    // Not inserting a parent (that is Mod + Enter).
    expect(Object.keys(useMindMapStore.getState().topics)).toHaveLength(2);
  });

  describe('drafts when the selection moves before the field is left', () => {
    function renderTwo(extra: Partial<MindMapTopic> = {}) {
      render(
        <MindMapEditor
          board={board}
          user={user}
          snapshot={snapshot([
            topic('a', BOARD, 'a0', { side: 'RIGHT', title: 'Alpha', ...extra }),
            topic('b', BOARD, 'a1', { side: 'LEFT', title: 'Beta', ...extra }),
          ])}
          viewState={{ collapsed: [] }}
        />,
      );
      act(() => useMindMapStore.getState().select(['a'], 'a'));
      act(() => useSidePanelStore.getState().setOpen(true));
    }
    const topics = () => useMindMapStore.getState().topics;

    it('saves a typed note on the topic it was typed for', () => {
      renderTwo();
      fireEvent.click(screen.getByRole('tab', { name: 'Notes' }));
      fireEvent.change(screen.getByRole('textbox', { name: 'Note' }), {
        target: { value: 'For A' },
      });
      act(() => useMindMapStore.getState().select(['b'], 'b'));
      expect(topics().a?.note).toBe('For A');
      expect(topics().b?.note).toBe('');
    });

    it('saves a typed font size on the topics it was typed for', () => {
      renderTwo();
      const field = screen.getByRole('spinbutton', { name: 'Font size' });
      fireEvent.change(field, { target: { value: '30' } });
      act(() => useMindMapStore.getState().select(['b'], 'b'));
      expect(topics().a?.style.fontSize).toBe(30);
      expect(topics().b?.style).toEqual({});
      // B's field shows B's size, and leaving it changes nothing.
      fireEvent.blur(screen.getByRole('spinbutton', { name: 'Font size' }));
      expect(topics().b?.style).toEqual({});
    });

    it('saves a typed image width on the topic it was typed for', () => {
      renderTwo({ image: { assetId: BOARD, width: 100 } });
      fireEvent.change(screen.getByRole('spinbutton', { name: 'Image width' }), {
        target: { value: '200' },
      });
      act(() => useMindMapStore.getState().select(['b'], 'b'));
      expect(topics().a?.image?.width).toBe(200);
      expect(topics().b?.image?.width).toBe(100);
    });
  });

  it('enables Reset style when any selected topic has overrides', () => {
    render(
      <MindMapEditor
        board={board}
        user={user}
        snapshot={snapshot([
          topic('a', BOARD, 'a0', { side: 'RIGHT' }),
          topic('b', BOARD, 'a1', { side: 'LEFT', style: { italic: true } }),
        ])}
        viewState={{ collapsed: [] }}
      />,
    );
    act(() => useMindMapStore.getState().select(['b', 'a'], 'a'));
    act(() => useSidePanelStore.getState().setOpen(true));
    const reset = screen.getByRole<HTMLButtonElement>('button', { name: 'Reset style' });
    expect(reset.disabled).toBe(false);
    fireEvent.click(reset);
    expect(useMindMapStore.getState().topics.b?.style).toEqual({});
  });

  it('shows why an image file cannot be uploaded', async () => {
    renderEditor();
    act(() => useMindMapStore.getState().select(['a'], 'a'));
    act(() => useSidePanelStore.getState().setOpen(true));
    const file = new File(['plain'], 'notes.txt', { type: 'text/plain' });
    fireEvent.change(screen.getByLabelText('Image file'), { target: { files: [file] } });
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Only PNG, JPEG, WebP and GIF images can be added.',
    );
    expect(useMindMapStore.getState().topics.a?.image).toBeNull();
  });

  it('rejects a hyperlink longer than the API allows after normalising', () => {
    renderEditor();
    act(() => useMindMapStore.getState().select(['a'], 'a'));
    press('k', { code: 'KeyK', ctrlKey: true });
    fireEvent.change(screen.getByRole('textbox', { name: 'Link address' }), {
      target: { value: `example.com/${'ą'.repeat(400)}` },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert').textContent).toBe('Links can be at most 2048 characters.');
    expect(useMindMapStore.getState().topics.a?.hyperlink).toBeNull();
  });

  describe('structure', () => {
    const structured = () =>
      snapshot(
        [
          topic('a', BOARD, 'a0', { side: 'RIGHT', title: 'Alpha' }),
          topic('a1', 'a', 'a0', { title: 'A1' }),
          topic('a2', 'a', 'a1', { title: 'A2' }),
        ],
        {
          relationships: [relationship('r', 'a1', 'a2')],
          boundaries: [boundary('g', 'a', ['a1'])],
        },
      );
    const state = () => useMindMapStore.getState();
    afterEach(() => useStructureToolStore.setState({ relationshipFrom: null, editing: null }));

    it('Mod + R starts the relationship tool (not a reload); Escape cancels it', () => {
      renderEditor({ snapshot: structured() });
      act(() => state().select(['a1'], 'a1'));
      let notPrevented = true;
      act(() => {
        notPrevented = fireEvent.keyDown(window, { key: 'r', code: 'KeyR', ctrlKey: true });
      });
      expect(notPrevented).toBe(false);
      expect(useStructureToolStore.getState().relationshipFrom).toBe('a1');
      expect(
        screen.getByRole('button', { name: 'Relationship' }).getAttribute('aria-pressed'),
      ).toBe('true');
      expect(screen.getByText('Click a topic to connect it. Esc cancels.')).toBeTruthy();
      press('Escape');
      expect(useStructureToolStore.getState().relationshipFrom).toBeNull();
    });

    it('Mod + Shift + B adds a boundary and Mod + ] a summary whose topic is edited', () => {
      renderEditor({ snapshot: structured() });
      act(() => state().select(['a1', 'a2'], 'a2'));
      press('B', { code: 'KeyB', ctrlKey: true, shiftKey: true });
      expect(Object.values(state().boundaries).map((b) => b.memberIds)).toContainEqual([
        'a1',
        'a2',
      ]);
      act(() => state().select(['a1', 'a2'], 'a2'));
      press(']', { code: 'BracketRight', ctrlKey: true });
      const summary = Object.values(state().summaries)[0]!;
      expect(summary.memberIds).toEqual(['a1', 'a2']);
      expect(state().editing?.id).toBe(summary.topicId);
      expect(screen.getByRole('textbox', { name: 'Topic title' })).toBeTruthy();
    });

    it('the bottom tools add a boundary and a summary for the selection', () => {
      renderEditor({ snapshot: structured() });
      act(() => state().select(['a2'], 'a2'));
      fireEvent.click(screen.getByRole('button', { name: 'Boundary' }));
      expect(Object.values(state().boundaries).map((b) => b.memberIds)).toContainEqual(['a2']);
      act(() => state().select(['a2'], 'a2'));
      fireEvent.click(screen.getByRole('button', { name: 'Summary' }));
      expect(Object.values(state().summaries)).toHaveLength(1);
      act(() => state().select(['a2'], 'a2'));
      const relationshipTool = screen.getByRole('button', { name: 'Relationship' });
      fireEvent.click(relationshipTool);
      expect(relationshipTool.getAttribute('aria-pressed')).toBe('true');
      expect(useStructureToolStore.getState().relationshipFrom).toBe('a2');
      fireEvent.click(relationshipTool);
      expect(relationshipTool.getAttribute('aria-pressed')).toBe('false');
    });

    it('Escape ends the relationship tool started from the focused toolbar button', () => {
      renderEditor({ snapshot: structured() });
      act(() => state().select(['a1'], 'a1'));
      const relationshipTool = screen.getByRole('button', { name: 'Relationship' });
      act(() => relationshipTool.focus());
      fireEvent.click(relationshipTool);
      expect(document.activeElement).toBe(relationshipTool);
      expect(useStructureToolStore.getState().relationshipFrom).toBe('a1');
      act(() => {
        fireEvent.keyDown(relationshipTool, { key: 'Escape' });
      });
      expect(useStructureToolStore.getState().relationshipFrom).toBeNull();
    });

    it('the relationship tool ends when the outline view opens', () => {
      renderEditor({ snapshot: structured() });
      act(() => state().select(['a1'], 'a1'));
      fireEvent.click(screen.getByRole('button', { name: 'Relationship' }));
      fireEvent.click(screen.getByRole('button', { name: 'Outline' }));
      expect(useStructureToolStore.getState().relationshipFrom).toBeNull();
    });

    it('Delete removes the selected relationship or boundary, and undo brings it back', () => {
      renderEditor({ snapshot: structured() });
      act(() => state().selectStructure({ kind: 'relationships', id: 'r' }));
      press('Delete');
      expect(state().relationships.r).toBeUndefined();
      expect(state().topics.a1).toBeDefined();
      act(() => state().selectStructure({ kind: 'boundaries', id: 'g' }));
      press('Backspace');
      expect(state().boundaries.g).toBeUndefined();
      press('z', { ctrlKey: true });
      expect(state().boundaries.g).toBeDefined();
      press('z', { ctrlKey: true });
      expect(state().relationships.r).toBeDefined();
    });

    it('a read-only map offers no structure tools and its keys change nothing', () => {
      renderEditor({ snapshot: structured(), canEdit: false });
      for (const name of ['Relationship', 'Boundary', 'Summary'])
        expect(screen.getByRole<HTMLButtonElement>('button', { name }).disabled).toBe(true);
      act(() => state().select(['a1', 'a2'], 'a2'));
      press('r', { code: 'KeyR', ctrlKey: true });
      press('B', { code: 'KeyB', ctrlKey: true, shiftKey: true });
      press(']', { code: 'BracketRight', ctrlKey: true });
      expect(useStructureToolStore.getState().relationshipFrom).toBeNull();
      expect(Object.keys(state().boundaries)).toEqual(['g']);
      expect(state().summaries).toEqual({});
      act(() => state().selectStructure({ kind: 'relationships', id: 'r' }));
      press('Delete');
      expect(state().relationships.r).toBeDefined();
    });
  });

  describe('clipboard', () => {
    const state = () => useMindMapStore.getState();
    const transfer = (initial: Record<string, string> = {}) => {
      const data = new Map(Object.entries(initial));
      return {
        data,
        getData: (type: string) => data.get(type) ?? '',
        setData: (type: string, value: string) => void data.set(type, value),
      };
    };
    const titles = () => Object.values(state().topics).map((t) => t.title);

    it('leaves Mod + C / X / V to the browser, whose events copy and paste topics', () => {
      renderEditor();
      act(() => state().select(['a'], 'a'));
      for (const key of ['c', 'x', 'v']) {
        let notPrevented = false;
        act(() => {
          notPrevented = fireEvent.keyDown(window, {
            key,
            code: `Key${key.toUpperCase()}`,
            ctrlKey: true,
          });
        });
        expect(notPrevented).toBe(true);
      }

      const data = transfer();
      let notPrevented = true;
      act(() => {
        notPrevented = fireEvent.copy(window, { clipboardData: data });
      });
      expect(notPrevented).toBe(false);
      expect(data.getData('text/plain')).toContain('Alpha');

      act(() => {
        notPrevented = fireEvent.paste(window, { clipboardData: data });
      });
      expect(notPrevented).toBe(false);
      expect(titles().filter((t) => t === 'Alpha')).toHaveLength(2);
    });

    it('pastes text as an outline under the selection and undoes it in one step', () => {
      renderEditor();
      act(() => state().select(['a'], 'a'));
      act(() => {
        fireEvent.paste(window, { clipboardData: transfer({ 'text/plain': 'One\n  Two\nThree' }) });
      });
      const one = Object.values(state().topics).find((t) => t.title === 'One');
      expect(one?.parentId).toBe('a');
      expect(Object.values(state().topics).find((t) => t.title === 'Two')?.parentId).toBe(one?.id);
      press('z', { ctrlKey: true });
      expect(titles()).toEqual(['Central', 'Alpha']);
    });

    it('leaves a paste into the title being edited to the field', () => {
      renderEditor();
      act(() => state().select(['a'], 'a'));
      press('F2');
      const editor = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Topic title' });
      let notPrevented = false;
      act(() => {
        notPrevented = fireEvent.paste(editor, { clipboardData: transfer({ 'text/plain': 'X' }) });
      });
      expect(notPrevented).toBe(true);
      expect(titles()).toEqual(['Central', 'Alpha']);
    });

    it('shows the notice when the paste is too large', () => {
      renderEditor();
      const text = Array.from({ length: 2001 }, (_, i) => `Line ${i}`).join('\n');
      act(() => {
        fireEvent.paste(window, { clipboardData: transfer({ 'text/plain': text }) });
      });
      expect(screen.getByTestId('history-notice').textContent).toBe(
        'Too many topics to paste (2001). The limit is 2000.',
      );
      expect(titles()).toEqual(['Central', 'Alpha']);
    });

    it('duplicates with Mod + D, keeping the key from the browser (bookmark)', () => {
      renderEditor();
      act(() => state().select(['a'], 'a'));
      let notPrevented = true;
      act(() => {
        notPrevented = fireEvent.keyDown(window, { key: 'd', code: 'KeyD', ctrlKey: true });
      });
      expect(notPrevented).toBe(false);
      expect(titles().filter((t) => t === 'Alpha')).toHaveLength(2);
    });

    it('lets read-only users copy, but not cut, paste or duplicate', () => {
      renderEditor({ canEdit: false });
      act(() => state().select(['a'], 'a'));
      const data = transfer();
      act(() => {
        fireEvent.copy(window, { clipboardData: data });
      });
      expect(data.getData('text/plain')).toContain('Alpha');
      let notPrevented = false;
      act(() => {
        notPrevented = fireEvent.cut(window, { clipboardData: transfer() });
      });
      expect(notPrevented).toBe(true);
      act(() => {
        notPrevented = fireEvent.paste(window, { clipboardData: data });
      });
      expect(notPrevented).toBe(true);
      act(() => {
        notPrevented = fireEvent.keyDown(window, { key: 'd', code: 'KeyD', ctrlKey: true });
      });
      expect(notPrevented).toBe(true);
      expect(titles()).toEqual(['Central', 'Alpha']);
    });
  });
  describe('focus and zen', () => {
    const focusMap = () =>
      snapshot(
        [
          topic('a', BOARD, 'a0', { side: 'RIGHT', title: 'Alpha' }),
          topic('a1', 'a', 'a0', { title: 'A1' }),
          topic('a1x', 'a1', 'a0', { title: 'Deep' }),
          topic('b', BOARD, 'a1', { side: 'LEFT', title: 'Beta' }),
        ],
        { relationships: [relationship('r', 'a1x', 'b')] },
      );
    const state = () => useMindMapStore.getState();
    const crumbs = () =>
      screen.queryByRole('navigation', { name: 'Focus path' })
        ? [...screen.getByRole('navigation', { name: 'Focus path' }).querySelectorAll('li')].map(
            (li) => li.textContent,
          )
        : null;
    const focusKey = () =>
      act(() => {
        fireEvent.keyDown(window, { key: 'F', code: 'KeyF', ctrlKey: true, shiftKey: true });
      });
    const zenKey = () =>
      act(() => {
        fireEvent.keyDown(window, { key: '>', code: 'Period', ctrlKey: true, shiftKey: true });
      });
    afterEach(() => useStructureToolStore.setState({ relationshipFrom: null, editing: null }));

    it('Mod + Shift + F focuses the selected topic with a breadcrumb; Escape returns to the map', () => {
      renderEditor({ snapshot: focusMap() });
      act(() => state().select(['a1'], 'a1'));
      let notPrevented = true;
      act(() => {
        notPrevented = fireEvent.keyDown(window, {
          key: 'F',
          code: 'KeyF',
          ctrlKey: true,
          shiftKey: true,
        });
      });
      expect(notPrevented).toBe(false);
      expect(state().focusId).toBe('a1');
      expect(crumbs()).toEqual(['Central', 'Alpha', 'A1']);

      press('Escape');
      expect(state().focusId).toBeNull();
      expect(crumbs()).toBeNull();
    });

    it('Mod + Shift + F on the focus topic shows the whole map again', () => {
      renderEditor({ snapshot: focusMap() });
      act(() => state().select(['a'], 'a'));
      focusKey();
      expect(state().focusId).toBe('a');
      focusKey();
      expect(state().focusId).toBeNull();
    });

    it('each crumb is clickable: an ancestor focuses it, the central topic leaves the focus', () => {
      renderEditor({ snapshot: focusMap() });
      act(() => state().enterFocus('a1x'));
      expect(crumbs()).toEqual(['Central', 'Alpha', 'A1', 'Deep']);
      fireEvent.click(screen.getByRole('button', { name: 'Alpha' }));
      expect(state().focusId).toBe('a');
      expect(crumbs()).toEqual(['Central', 'Alpha']);
      fireEvent.click(screen.getByRole('button', { name: 'Central' }));
      expect(state().focusId).toBeNull();
    });

    it('Enter on the focus topic adds a child (no sibling outside the focus)', () => {
      renderEditor({ snapshot: focusMap() });
      act(() => state().enterFocus('a'));
      act(() => state().select(['a'], 'a'));
      press('Enter');
      const added = state().editing?.id;
      expect(added).toBeDefined();
      expect(state().topics[added!]?.parentId).toBe('a');
    });

    it('Home selects the focus topic and the arrows stay inside the focus', () => {
      renderEditor({ snapshot: focusMap() });
      act(() => state().enterFocus('a1'));
      act(() => state().select(['a1x'], 'a1x'));
      press('Home');
      expect(state().primary).toBe('a1');
      for (const key of ['ArrowLeft', 'ArrowUp', 'ArrowDown']) {
        press(key);
        expect(state().primary).toBe('a1');
      }
      press('ArrowRight');
      expect(state().primary).toBe('a1x');
      press('ArrowRight');
      expect(state().primary).toBe('a1x');
    });

    it('leaving the focus centres the former focus topic at the current zoom', () => {
      renderEditor({ snapshot: focusMap() });
      act(() => state().enterFocus('a1'));
      act(() => useMapViewportStore.setState((s) => ({ viewport: { ...s.viewport, zoom: 1.7 } })));
      act(() => state().exitFocus());
      const box = computeMapLayout(
        state().topics,
        BOARD,
        new Set(),
        DEFAULT_APPEARANCE,
        () => undefined,
        {
          relationships: state().relationships,
        },
      )!.layout.boxes.get('a1')!;
      const { viewport } = useMapViewportStore.getState();
      expect(viewport.zoom).toBe(1.7);
      expect(viewport.x).toBeCloseTo(500 - (box.x + box.width / 2) * 1.7);
      expect(viewport.y).toBeCloseTo(350 - (box.y + box.height / 2) * 1.7);
    });

    it('the outline shows the focus topic as its root', () => {
      renderEditor({ snapshot: focusMap() });
      fireEvent.click(screen.getByRole('button', { name: 'Outline' }));
      act(() => state().enterFocus('a'));
      const rows = screen.getAllByRole('treeitem');
      expect(rows[0]?.getAttribute('aria-labelledby')).toBe('outline-topic-a-title');
      expect(screen.queryByRole('treeitem', { name: 'Central' })).toBeNull();
      expect(screen.queryByRole('treeitem', { name: 'Beta' })).toBeNull();
      expect(screen.getByRole('treeitem', { name: 'Deep' })).toBeTruthy();
      expect(crumbs()).toEqual(['Central', 'Alpha']);
    });

    it('zen hides the toolbar, the side panel and the breadcrumb; Exit zen and Escape leave it', () => {
      useSidePanelStore.setState({ open: true });
      renderEditor({ snapshot: focusMap() });
      act(() => state().enterFocus('a'));
      zenKey();
      expect(state().zen).toBe(true);
      expect(screen.queryByRole('heading', { name: 'Roadmap' })).toBeNull();
      expect(screen.queryByRole('complementary', { name: 'Topic panel' })).toBeNull();
      expect(crumbs()).toBeNull();
      const exit = screen.getByRole('button', { name: 'Exit zen' });
      expect(exit.getAttribute('data-visible')).toBe('false');
      // Pointer events: a pen or a touch drag to the top edge brings it up as well as a mouse.
      act(() => {
        fireEvent.pointerMove(window, { clientX: 300, clientY: 4 });
      });
      expect(exit.getAttribute('data-visible')).toBe('true');
      act(() => {
        fireEvent.pointerMove(window, { clientX: 300, clientY: 400 });
      });
      expect(exit.getAttribute('data-visible')).toBe('false');
      // On touch screens (coarse pointer) it stays on screen, dimmed, so zen can always be left.
      expect(exit.className).toContain('pointer-coarse:opacity-60');
      expect(exit.className).toContain('pointer-coarse:pointer-events-auto');

      fireEvent.click(exit);
      expect(state().zen).toBe(false);
      expect(screen.getByRole('heading', { name: 'Roadmap' })).toBeTruthy();
      expect(crumbs()).toEqual(['Central', 'Alpha']);

      zenKey();
      press('Escape');
      expect(state().zen).toBe(false);
      expect(state().focusId).toBe('a');
    });

    it('Escape leaves one level per press: relationship tool, zen, focus', () => {
      renderEditor({ snapshot: focusMap() });
      act(() => state().enterFocus('a'));
      act(() => state().select(['a1'], 'a1'));
      zenKey();
      press('r', { code: 'KeyR', ctrlKey: true });
      expect(useStructureToolStore.getState().relationshipFrom).toBe('a1');

      press('Escape');
      expect(useStructureToolStore.getState().relationshipFrom).toBeNull();
      expect(state().zen).toBe(true);
      press('Escape');
      expect(state().zen).toBe(false);
      expect(state().focusId).toBe('a');
      press('Escape');
      expect(state().focusId).toBeNull();
    });

    it('Escape closes an open search before leaving zen', () => {
      renderEditor({ snapshot: focusMap() });
      zenKey();
      press('f', { code: 'KeyF', ctrlKey: true });
      expect(screen.getByRole('searchbox', { name: 'Search topics' })).toBeTruthy();
      press('Escape');
      expect(screen.queryByRole('searchbox')).toBeNull();
      expect(state().zen).toBe(true);
      press('Escape');
      expect(state().zen).toBe(false);
    });

    it('focus and zen work on read-only maps', () => {
      renderEditor({ canEdit: false, snapshot: focusMap() });
      act(() => state().select(['a'], 'a'));
      focusKey();
      expect(state().focusId).toBe('a');
      zenKey();
      expect(state().zen).toBe(true);
    });

    it('focus and zen are in the More menu', () => {
      renderEditor({ snapshot: focusMap() });
      act(() => state().select(['a'], 'a'));
      fireEvent.click(screen.getByRole('button', { name: 'More' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Focus on topic' }));
      expect(state().focusId).toBe('a');
      fireEvent.click(screen.getByRole('button', { name: 'More' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Exit focus' }));
      expect(state().focusId).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'More' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Zen mode' }));
      expect(state().zen).toBe(true);
    });

    it('lists the focus and zen keys in the shortcuts dialog', () => {
      renderEditor();
      fireEvent.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }));
      const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
      expect(dialog.textContent).toContain('Mod + Shift + F');
      expect(dialog.textContent).toContain('Mod + Shift + .');
    });
  });
});
