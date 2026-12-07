import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { THEMES } from '@board/mindmap-engine';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type MindMapChange,
  subscribeMindMapChanges,
  useMindMapStore,
} from '../../stores/mindmap-store';
import { useSidePanelStore } from '../../stores/side-panel-store';
import {
  BOARD,
  fakeCanvasContext,
  mindMapBoard,
  profile,
  snapshot,
  topic,
} from '../../test-fixtures';
import { MindMapEditor } from '../mindmap-editor';

// The header bell needs a QueryClient; these tests do not exercise notifications.
vi.mock('~/features/notifications/components/notification-bell', () => ({
  NotificationBell: () => null,
}));

vi.mock('../../sync/connect-mindmap-sync', () => ({
  connectMindMapSync: () => ({ sync: {}, disconnect: () => undefined }),
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, className }: { children: ReactNode; className?: string }) => (
    <a href="/" className={className}>
      {children}
    </a>
  ),
}));

/** The editor with topic A selected and the Format tab open; returns the local changes reported from now on. */
function renderFormat(options: { canEdit?: boolean } = {}): MindMapChange[] {
  const permissions = { ...mindMapBoard.permissions, canEdit: options.canEdit ?? true };
  render(
    <MindMapEditor
      board={{ ...mindMapBoard, permissions }}
      user={profile}
      snapshot={snapshot([
        topic('a', BOARD, 'a0', { side: 'RIGHT', title: 'Alpha' }),
        topic('a1', 'a', 'a0', { title: 'Alpha 1' }),
      ])}
      viewState={{ collapsed: [] }}
    />,
  );
  act(() => useMindMapStore.getState().select(['a'], 'a'));
  act(() => useSidePanelStore.getState().setOpen(true));
  const changes: MindMapChange[] = [];
  unsubscribe = subscribeMindMapChanges((change) => changes.push(change));
  return changes;
}
let unsubscribe = () => {};

const settings = () => useMindMapStore.getState().settings;
const styleOf = (id: string) => useMindMapStore.getState().topics[id]?.style;
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const combobox = (name: string) => screen.getByRole<HTMLSelectElement>('combobox', { name });
const optionLabels = (select: HTMLSelectElement) => [...select.options].map((o) => o.text);

describe('FormatTab style options', () => {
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
    localStorage.clear();
    useSidePanelStore.setState({ open: false, tab: 'format', popover: null });
  });
  afterEach(() => {
    unsubscribe();
    cleanup();
  });

  describe('map', () => {
    it('picks a theme from twelve previews as one settings change', () => {
      const changes = renderFormat();
      const picker = screen.getByRole('group', { name: 'Map theme' });
      const themes = within(picker).getAllByRole('button');
      expect(themes.map((theme) => theme.textContent)).toEqual([
        'Default',
        'Dark',
        'Minimal',
        'Colourful',
        'Business',
        'Pastel',
        'Midnight',
        'Graphite',
        'Forest',
        'Ocean',
        'Sunset',
        'High contrast',
      ]);
      expect(
        within(picker).getByRole('button', { name: 'Default' }).getAttribute('aria-pressed'),
      ).toBe('true');

      fireEvent.click(within(picker).getByRole('button', { name: 'Ocean' }));
      expect(settings()?.theme).toBe('ocean');
      expect(changes).toHaveLength(1);
      expect(changes[0]?.settingsPrevious?.theme).toBe('default');
      expect(
        within(picker).getByRole('button', { name: 'Ocean' }).getAttribute('aria-pressed'),
      ).toBe('true');
      expect(
        within(picker).getByRole('button', { name: 'Default' }).getAttribute('aria-pressed'),
      ).toBe('false');
    });

    it('sets spacing and line width with segmented controls, one change each', () => {
      const changes = renderFormat();
      const spacing = screen.getByRole('group', { name: 'Spacing' });
      expect(
        within(spacing).getByRole('button', { name: 'Normal' }).getAttribute('aria-pressed'),
      ).toBe('true');
      fireEvent.click(within(spacing).getByRole('button', { name: 'Compact' }));
      expect(settings()?.spacing).toBe('COMPACT');
      expect(changes).toHaveLength(1);
      expect(changes[0]?.settingsPrevious?.spacing).toBe('NORMAL');

      const lineWidth = screen.getByRole('group', { name: 'Map line width' });
      fireEvent.click(within(lineWidth).getByRole('button', { name: 'Thick' }));
      expect(settings()?.lineWidth).toBe('THICK');
      expect(changes).toHaveLength(2);
    });

    it('offers five branch colourings, fonts, background patterns and tapered branches', () => {
      const changes = renderFormat();
      const coloring = combobox('Branch colouring');
      expect(optionLabels(coloring)).toEqual([
        'None',
        'Rainbow',
        'Single colour',
        'By level',
        'Rainbow fill',
      ]);
      fireEvent.change(coloring, { target: { value: 'LEVEL' } });
      expect(settings()?.branchColoring).toBe('LEVEL');

      const font = combobox('Font');
      expect(optionLabels(font)).toEqual(['Sans-serif', 'Serif', 'Monospace', 'Handwritten']);
      fireEvent.change(font, { target: { value: 'SERIF' } });
      expect(settings()?.fontFamily).toBe('SERIF');

      const pattern = combobox('Background pattern');
      expect(optionLabels(pattern)).toEqual(['None', 'Dots', 'Grid']);
      fireEvent.change(pattern, { target: { value: 'GRID' } });
      expect(settings()?.backgroundPattern).toBe('GRID');

      const tapered = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Tapered branches' });
      expect(tapered.checked).toBe(false);
      fireEvent.click(tapered);
      expect(settings()?.taperedBranches).toBe(true);
      expect(
        screen.getByRole<HTMLInputElement>('checkbox', { name: 'Tapered branches' }).checked,
      ).toBe(true);
      expect(changes).toHaveLength(4);
    });
  });

  describe('topic', () => {
    it('offers the theme rainbow and neutrals as palette colours', () => {
      const changes = renderFormat();
      for (const color of THEMES.default.rainbow) expect(button(`Fill ${color}`)).toBeTruthy();
      fireEvent.click(button(`Fill ${THEMES.default.rainbow[2]}`));
      expect(styleOf('a')).toEqual({ fill: THEMES.default.rainbow[2] });
      expect(changes).toHaveLength(1);
      expect(button(`Fill ${THEMES.default.rainbow[2]}`).getAttribute('aria-pressed')).toBe('true');
      fireEvent.click(button('Border #ffffff'));
      fireEvent.click(button('Text colour #1e293b'));
      expect(styleOf('a')).toEqual({
        fill: THEMES.default.rainbow[2],
        borderColor: '#ffffff',
        textColor: '#1e293b',
      });

      // The palette follows the map's theme.
      fireEvent.click(
        within(screen.getByRole('group', { name: 'Map theme' })).getByRole('button', {
          name: 'Dark',
        }),
      );
      expect(button(`Fill ${THEMES.dark.rainbow[0]}`)).toBeTruthy();
    });

    it('sets and resets the branch line colour (null) and width', () => {
      const changes = renderFormat();
      expect(button('Reset line colour').disabled).toBe(true);
      fireEvent.click(button(`Line colour ${THEMES.default.rainbow[5]}`));
      expect(styleOf('a')).toEqual({ lineColor: THEMES.default.rainbow[5] });
      fireEvent.click(button('Reset line colour'));
      expect(styleOf('a')).toEqual({ lineColor: null });
      expect(changes).toHaveLength(2);

      const width = screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Line width' });
      fireEvent.change(width, { target: { value: '3.2' } });
      fireEvent.keyDown(width, { key: 'Enter' });
      expect(styleOf('a')?.lineWidth).toBe(3);
      fireEvent.change(width, { target: { value: '40' } });
      fireEvent.blur(width);
      expect(styleOf('a')?.lineWidth).toBe(12);
      fireEvent.click(button('Reset line width'));
      expect(styleOf('a')?.lineWidth).toBeNull();
      expect(changes).toHaveLength(5);
    });

    it('sets the new shapes, border width and style, alignment and text decorations', () => {
      renderFormat();
      const shape = combobox('Shape');
      expect(optionLabels(shape)).toEqual(
        expect.arrayContaining(['Diamond', 'Hexagon', 'Capsule', 'Parallelogram', 'Cloud']),
      );
      fireEvent.change(shape, { target: { value: 'CLOUD' } });
      expect(styleOf('a')?.shape).toBe('CLOUD');

      const borderWidth = combobox('Border width');
      expect([...borderWidth.options].filter((o) => !o.disabled).map((o) => o.value)).toEqual([
        '0',
        '1',
        '2',
        '3',
        '4',
        '5',
        '6',
        '7',
        '8',
      ]);
      fireEvent.change(borderWidth, { target: { value: '4' } });
      expect(styleOf('a')?.borderWidth).toBe(4);
      expect(combobox('Border width').value).toBe('4');

      fireEvent.change(combobox('Border style'), { target: { value: 'DASHED' } });
      expect(styleOf('a')?.borderStyle).toBe('DASHED');

      const align = screen.getByRole('group', { name: 'Text alignment' });
      expect(
        within(align).getByRole('button', { name: 'Align centre' }).getAttribute('aria-pressed'),
      ).toBe('true');
      fireEvent.click(within(align).getByRole('button', { name: 'Align left' }));
      expect(styleOf('a')?.textAlign).toBe('LEFT');

      fireEvent.click(button('Underline'));
      fireEvent.click(button('Strikethrough'));
      expect(styleOf('a')).toMatchObject({ underline: true, strikethrough: true });
      expect(button('Underline').getAttribute('aria-pressed')).toBe('true');
    });

    it('saves a typed line width on the topic it was typed for, and nothing when untouched', () => {
      const changes = renderFormat();
      fireEvent.change(screen.getByRole('spinbutton', { name: 'Line width' }), {
        target: { value: '6' },
      });
      act(() => useMindMapStore.getState().select(['a1'], 'a1'));
      expect(styleOf('a')?.lineWidth).toBe(6);
      // A1 inherits A's width; leaving its field unchanged adds nothing.
      const width = screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Line width' });
      expect(width.value).toBe('6');
      fireEvent.blur(width);
      act(() => useMindMapStore.getState().select(['a'], 'a'));
      expect(styleOf('a1')).toEqual({});
      expect(changes).toHaveLength(1);
    });

    it('writes no line width on a Thin or Thick map until one is typed', () => {
      const changes = renderFormat();
      for (const width of ['Thin', 'Thick']) {
        fireEvent.click(
          within(screen.getByRole('group', { name: 'Map line width' })).getByRole('button', {
            name: width,
          }),
        );
        const field = screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Line width' });
        // The drawn width is not a multiple of 0.5 (e.g. 2.5 × 0.6 = 1.5, 1.5 × 1.6 = 2.4).
        fireEvent.focus(field);
        fireEvent.blur(field);
        fireEvent.keyDown(field, { key: 'Enter' });
        act(() => useMindMapStore.getState().select(['a1'], 'a1'));
        fireEvent.blur(screen.getByRole('spinbutton', { name: 'Line width' }));
        act(() => useMindMapStore.getState().select(['a'], 'a'));
        act(() => useSidePanelStore.getState().setOpen(false));
        act(() => useSidePanelStore.getState().setOpen(true));
      }
      expect(styleOf('a')).toEqual({});
      expect(styleOf('a1')).toEqual({});
      expect(changes.filter((change) => change.ids.length > 0)).toHaveLength(0);
    });

    it('applies a change to every selected topic as one step', () => {
      const changes = renderFormat();
      act(() => useMindMapStore.getState().select(['a', 'a1'], 'a'));
      fireEvent.click(button(`Line colour ${THEMES.default.rainbow[0]}`));
      expect(styleOf('a')?.lineColor).toBe(THEMES.default.rainbow[0]);
      expect(styleOf('a1')?.lineColor).toBe(THEMES.default.rainbow[0]);
      expect(changes).toHaveLength(1);
    });

    it('hides the line controls for the root, which has no incoming line', () => {
      renderFormat();
      expect(screen.getByRole('spinbutton', { name: 'Line width' })).toBeTruthy();
      act(() => useMindMapStore.getState().select([BOARD], BOARD));
      expect(combobox('Border width')).toBeTruthy();
      expect(screen.queryByRole('spinbutton', { name: 'Line width' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Reset line colour' })).toBeNull();
      expect(
        screen.queryByRole('button', { name: `Line colour ${THEMES.default.rainbow[0]}` }),
      ).toBeNull();
    });
  });

  it('disables every style control on a read-only map', () => {
    renderFormat({ canEdit: false });
    const picker = screen.getByRole('group', { name: 'Map theme' });
    for (const theme of within(picker).getAllByRole<HTMLButtonElement>('button'))
      expect(theme.disabled).toBe(true);
    expect(
      within(screen.getByRole('group', { name: 'Spacing' })).getByRole<HTMLButtonElement>(
        'button',
        { name: 'Compact' },
      ).disabled,
    ).toBe(true);
    expect(
      screen.getByRole<HTMLInputElement>('checkbox', { name: 'Tapered branches' }).disabled,
    ).toBe(true);
    expect(combobox('Font').disabled).toBe(true);
    expect(combobox('Border width').disabled).toBe(true);
    expect(button(`Fill ${THEMES.default.rainbow[0]}`).matches(':disabled')).toBe(true);
    expect(button('Underline').disabled).toBe(true);
    expect(screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Line width' }).disabled).toBe(
      true,
    );
  });
});
