import { describe, expect, it } from 'vitest';

import {
  MINDMAP_SHORTCUT_SECTIONS,
  type MindMapKeyInput,
  resolveMindMapShortcut,
} from './mindmap-shortcuts';

const key = (k: string, extra: Partial<MindMapKeyInput> = {}): MindMapKeyInput => ({
  key: k,
  code: '',
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  editing: false,
  isComposing: false,
  isMac: false,
  ...extra,
});
const mac = (k: string, extra: Partial<MindMapKeyInput> = {}) => key(k, { isMac: true, ...extra });
const editing = (k: string, extra: Partial<MindMapKeyInput> = {}) =>
  key(k, { editing: true, ...extra });

const ARROW_NAMES: Record<string, string> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
};

/** The key combinations a dialog row stands for: `A / B` alternatives share the modifiers of the first one. */
function expandRow(row: string): string[] {
  const [first, ...rest] = row.split(' / ');
  const cut = first!.lastIndexOf(' + ');
  const prefix = cut === -1 ? '' : first!.slice(0, cut + 3);
  const keys = [first!.slice(prefix.length), ...rest];
  return keys.flatMap((k) => {
    if (k === '1…9') return [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `${prefix}${n}`);
    if (k === 'Arrow keys') return Object.values(ARROW_NAMES).map((a) => `${prefix}${a}`);
    return [`${prefix}${k}`];
  });
}

interface Probe {
  input: MindMapKeyInput;
  label: string;
  /** The key reported without Shift. */
  plainKey: string;
}

/** Key presses on a US layout (Windows / Linux: Mod is Ctrl), with every modifier combination, also while editing. */
function probes(): Probe[] {
  const physical: { code: string; plain: string; shifted: string; name: string }[] = [
    ...'abcdefghijklmnopqrstuvwxyz'.split('').map((c) => ({
      code: `Key${c.toUpperCase()}`,
      plain: c,
      shifted: c.toUpperCase(),
      name: c.toUpperCase(),
    })),
    ...'0123456789'.split('').map((d) => ({ code: `Digit${d}`, plain: d, shifted: d, name: d })),
    { code: 'Slash', plain: '/', shifted: '?', name: '/' },
    { code: 'Period', plain: '.', shifted: '>', name: '.' },
    { code: 'BracketRight', plain: ']', shifted: '}', name: ']' },
    ...['Tab', 'Enter', 'Delete', 'Backspace', 'Home', 'Escape', 'F2'].map((k) => ({
      code: k,
      plain: k,
      shifted: k,
      name: k,
    })),
    { code: 'Space', plain: ' ', shifted: ' ', name: 'Space' },
    ...Object.entries(ARROW_NAMES).map(([k, name]) => ({ code: k, plain: k, shifted: k, name })),
  ];
  const result: Probe[] = [];
  for (const editingTitle of [false, true]) {
    for (const mod of [false, true]) {
      for (const alt of [false, true]) {
        for (const shift of [false, true]) {
          for (const p of physical) {
            // Shifted digits are other characters (`!`, `@`…), not digits.
            if (shift && /^Digit/.test(p.code)) continue;
            const label = [mod && 'Mod', alt && 'Alt', shift && 'Shift', p.name]
              .filter(Boolean)
              .join(' + ');
            result.push({
              label,
              plainKey: p.plain,
              input: key(shift ? p.shifted : p.plain, {
                code: p.code,
                ctrlKey: mod,
                altKey: alt,
                shiftKey: shift,
                editing: editingTitle,
              }),
            });
          }
        }
      }
    }
  }
  return result;
}

describe('resolveMindMapShortcut', () => {
  it('treats AltGr (Ctrl + Alt) characters on Windows as text', () => {
    expect(resolveMindMapShortcut(key('ą', { ctrlKey: true, altKey: true }))).toEqual({
      type: 'startEdit',
      text: 'ą',
    });
  });

  it('treats Option characters on macOS as text', () => {
    expect(resolveMindMapShortcut(mac('ś', { altKey: true }))).toEqual({
      type: 'startEdit',
      text: 'ś',
    });
  });

  it('does not treat plain Alt + letter on Windows and Linux as text', () => {
    // Only macOS Option and AltGr (Ctrl + Alt) produce characters; Alt + letter is a menu accelerator.
    expect(resolveMindMapShortcut(key('a', { altKey: true }))).toBeNull();
    expect(resolveMindMapShortcut(key('A', { altKey: true, shiftKey: true }))).toBeNull();
    expect(resolveMindMapShortcut(mac('å', { altKey: true }))).toEqual({
      type: 'startEdit',
      text: 'å',
    });
  });

  it('starts editing without text for dead keys and IME composition', () => {
    expect(resolveMindMapShortcut(key('Dead'))).toEqual({ type: 'startEdit', text: undefined });
    expect(resolveMindMapShortcut(key('a', { isComposing: true }))).toEqual({
      type: 'startEdit',
      text: undefined,
    });
    expect(resolveMindMapShortcut(key('Process'))).toEqual({ type: 'startEdit', text: undefined });
  });

  it('starts editing with the printable key, or without text on F2 and Space', () => {
    expect(resolveMindMapShortcut(key('a'))).toEqual({ type: 'startEdit', text: 'a' });
    expect(resolveMindMapShortcut(key('A', { shiftKey: true }))).toEqual({
      type: 'startEdit',
      text: 'A',
    });
    expect(resolveMindMapShortcut(key('?', { shiftKey: true }))).toEqual({
      type: 'startEdit',
      text: '?',
    });
    expect(resolveMindMapShortcut(key('F2'))).toEqual({ type: 'startEdit', text: undefined });
    expect(resolveMindMapShortcut(key(' '))).toEqual({ type: 'startEdit', text: undefined });
  });

  it('creates topics with Tab, Enter, Shift + Enter and Mod + Enter', () => {
    expect(resolveMindMapShortcut(key('Tab'))).toEqual({ type: 'addChild' });
    expect(resolveMindMapShortcut(key('Enter'))).toEqual({ type: 'addSibling', where: 'after' });
    expect(resolveMindMapShortcut(key('Enter', { shiftKey: true }))).toEqual({
      type: 'addSibling',
      where: 'before',
    });
    expect(resolveMindMapShortcut(key('Enter', { ctrlKey: true }))).toEqual({
      type: 'insertParent',
    });
    expect(resolveMindMapShortcut(mac('Enter', { metaKey: true }))).toEqual({
      type: 'insertParent',
    });
  });

  it('moves the selection with arrows and topics with Alt + arrows', () => {
    expect(resolveMindMapShortcut(key('ArrowUp'))).toEqual({ type: 'navigate', direction: 'up' });
    expect(resolveMindMapShortcut(key('ArrowRight'))).toEqual({
      type: 'navigate',
      direction: 'right',
    });
    expect(resolveMindMapShortcut(key('ArrowUp', { altKey: true }))).toEqual({
      type: 'moveAmongSiblings',
      dir: -1,
    });
    expect(resolveMindMapShortcut(key('ArrowDown', { altKey: true }))).toEqual({
      type: 'moveAmongSiblings',
      dir: 1,
    });
    expect(resolveMindMapShortcut(key('ArrowLeft', { altKey: true }))).toEqual({
      type: 'outdent',
    });
    expect(resolveMindMapShortcut(mac('ArrowRight', { altKey: true }))).toEqual({
      type: 'indent',
    });
    expect(resolveMindMapShortcut(key('Home'))).toEqual({ type: 'selectRoot' });
  });

  it('folds with Mod + / and unfolds everything with Mod + Alt + /', () => {
    expect(resolveMindMapShortcut(key('/', { ctrlKey: true, code: 'Slash' }))).toEqual({
      type: 'toggleCollapse',
    });
    expect(
      resolveMindMapShortcut(key('/', { ctrlKey: true, altKey: true, code: 'Slash' })),
    ).toEqual({ type: 'expandAll' });
    // Option changes the reported character on macOS.
    expect(
      resolveMindMapShortcut(mac('÷', { metaKey: true, altKey: true, code: 'Slash' })),
    ).toEqual({ type: 'expandAll' });
  });

  it('deletes, undoes, redoes and toggles the view', () => {
    expect(resolveMindMapShortcut(key('Delete'))).toEqual({ type: 'delete' });
    expect(resolveMindMapShortcut(key('Backspace'))).toEqual({ type: 'delete' });
    expect(resolveMindMapShortcut(key('Backspace', { shiftKey: true }))).toEqual({
      type: 'deleteKeepChildren',
    });
    expect(resolveMindMapShortcut(mac('Delete', { shiftKey: true }))).toEqual({
      type: 'deleteKeepChildren',
    });
    // Mod + Shift + Backspace opens the browser's clear-history dialog on macOS.
    expect(resolveMindMapShortcut(mac('Backspace', { metaKey: true, shiftKey: true }))).toBeNull();
    expect(resolveMindMapShortcut(key('Backspace', { ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(resolveMindMapShortcut(key('z', { ctrlKey: true }))).toEqual({ type: 'undo' });
    expect(resolveMindMapShortcut(mac('z', { metaKey: true, shiftKey: true }))).toEqual({
      type: 'redo',
    });
    expect(resolveMindMapShortcut(key('y', { ctrlKey: true }))).toEqual({ type: 'redo' });
    expect(resolveMindMapShortcut(key('O', { ctrlKey: true, shiftKey: true }))).toEqual({
      type: 'toggleView',
    });
  });

  it('matches Mod letter shortcuts by key code on non-Latin layouts', () => {
    // Russian layout: the Z / Y / O keys report Cyrillic characters.
    expect(resolveMindMapShortcut(key('я', { ctrlKey: true, code: 'KeyZ' }))).toEqual({
      type: 'undo',
    });
    expect(
      resolveMindMapShortcut(mac('Я', { metaKey: true, shiftKey: true, code: 'KeyZ' })),
    ).toEqual({ type: 'redo' });
    expect(resolveMindMapShortcut(key('н', { ctrlKey: true, code: 'KeyY' }))).toEqual({
      type: 'redo',
    });
    expect(
      resolveMindMapShortcut(key('Щ', { ctrlKey: true, shiftKey: true, code: 'KeyO' })),
    ).toEqual({ type: 'toggleView' });
    // Greek layout on macOS.
    expect(resolveMindMapShortcut(mac('ζ', { metaKey: true, code: 'KeyZ' }))).toEqual({
      type: 'undo',
    });
  });

  it('prefers the reported Latin character over the key code (Dvorak, AZERTY)', () => {
    // Dvorak: the key labelled Z on QWERTY types `;`, and `z` sits where QWERTY has `/`.
    expect(resolveMindMapShortcut(key(';', { ctrlKey: true, code: 'KeyZ' }))).toBeNull();
    expect(resolveMindMapShortcut(key('z', { ctrlKey: true, code: 'Slash' }))).toEqual({
      type: 'undo',
    });
    // AZERTY: Z and W are swapped.
    expect(resolveMindMapShortcut(key('w', { ctrlKey: true, code: 'KeyZ' }))).toBeNull();
  });

  it('keeps AltGr and Option characters on non-Latin key codes as text', () => {
    expect(resolveMindMapShortcut(key('ż', { ctrlKey: true, altKey: true, code: 'KeyZ' }))).toEqual(
      { type: 'startEdit', text: 'ż' },
    );
    expect(resolveMindMapShortcut(mac('Ω', { altKey: true, code: 'KeyZ' }))).toEqual({
      type: 'startEdit',
      text: 'Ω',
    });
    expect(
      resolveMindMapShortcut(mac('Ω', { metaKey: true, altKey: true, code: 'KeyZ' })),
    ).toBeNull();
  });

  it('uses the platform modifier only', () => {
    // Ctrl on macOS and the Windows key elsewhere are not Mod, and never text either.
    expect(resolveMindMapShortcut(mac('z', { ctrlKey: true }))).toBeNull();
    expect(resolveMindMapShortcut(key('z', { metaKey: true }))).toBeNull();
    // Browser shortcuts stay with the browser.
    expect(resolveMindMapShortcut(key('t', { ctrlKey: true }))).toBeNull();
  });

  it('handles keys while editing', () => {
    expect(resolveMindMapShortcut(editing('Enter'))).toEqual({ type: 'commitEdit' });
    expect(resolveMindMapShortcut(editing('Escape'))).toEqual({ type: 'cancelEdit' });
    expect(resolveMindMapShortcut(editing('Tab'))).toEqual({ type: 'commitAndAddChild' });
    expect(resolveMindMapShortcut(editing('Enter', { shiftKey: true }))).toBeNull();
    expect(resolveMindMapShortcut(editing('z', { ctrlKey: true }))).toBeNull();
    expect(resolveMindMapShortcut(editing('a'))).toBeNull();
    expect(resolveMindMapShortcut(editing('ArrowUp'))).toBeNull();
    expect(resolveMindMapShortcut(editing('Delete'))).toBeNull();
    // Enter confirms the IME composition, not the topic.
    expect(resolveMindMapShortcut(editing('Enter', { isComposing: true }))).toBeNull();
  });

  it('lists the shortcuts for the help dialog', () => {
    const keys = MINDMAP_SHORTCUT_SECTIONS.flatMap((section) => section.items.map(([k]) => k));
    expect(keys).toContain('Tab');
    expect(keys).toContain('Shift + Delete / Backspace');
    expect(keys).not.toContain('Mod + Shift + Backspace');
  });
  it('sets priority markers with Mod + 1…9 and clears them with Mod + 0', () => {
    expect(resolveMindMapShortcut(key('1', { ctrlKey: true, code: 'Digit1' }))).toEqual({
      type: 'setPriority',
      priority: 1,
    });
    expect(resolveMindMapShortcut(mac('9', { metaKey: true, code: 'Digit9' }))).toEqual({
      type: 'setPriority',
      priority: 9,
    });
    expect(resolveMindMapShortcut(key('0', { ctrlKey: true, code: 'Digit0' }))).toEqual({
      type: 'setPriority',
      priority: 0,
    });
    // AZERTY: the digit row reports symbols without Shift; matched by the physical key.
    expect(resolveMindMapShortcut(key('&', { ctrlKey: true, code: 'Digit1' }))).toEqual({
      type: 'setPriority',
      priority: 1,
    });
    // Without Mod a digit types the title.
    expect(resolveMindMapShortcut(key('1', { code: 'Digit1' }))).toEqual({
      type: 'startEdit',
      text: '1',
    });
  });

  it('opens the note, labels and hyperlink with Mod + Shift + Enter, Mod + L and Mod + K', () => {
    expect(resolveMindMapShortcut(key('Enter', { ctrlKey: true, shiftKey: true }))).toEqual({
      type: 'openNote',
    });
    expect(resolveMindMapShortcut(mac('Enter', { metaKey: true, shiftKey: true }))).toEqual({
      type: 'openNote',
    });
    // Mod + Shift + N stays with the browser (incognito / private window).
    expect(
      resolveMindMapShortcut(key('N', { ctrlKey: true, shiftKey: true, code: 'KeyN' })),
    ).toBeNull();
    expect(resolveMindMapShortcut(key('l', { ctrlKey: true, code: 'KeyL' }))).toEqual({
      type: 'editLabels',
    });
    expect(resolveMindMapShortcut(mac('k', { metaKey: true, code: 'KeyK' }))).toEqual({
      type: 'editHyperlink',
    });
    // Non-Latin layout: matched by the key code.
    expect(resolveMindMapShortcut(key('д', { ctrlKey: true, code: 'KeyL' }))).toEqual({
      type: 'editLabels',
    });
    // Mod + N alone stays with the browser (new window).
    expect(resolveMindMapShortcut(key('n', { ctrlKey: true, code: 'KeyN' }))).toBeNull();
  });

  it('opens the search with Mod + F (with Shift: the focus)', () => {
    expect(resolveMindMapShortcut(key('f', { ctrlKey: true, code: 'KeyF' }))).toEqual({
      type: 'search',
    });
    expect(resolveMindMapShortcut(mac('f', { metaKey: true, code: 'KeyF' }))).toEqual({
      type: 'search',
    });
    expect(resolveMindMapShortcut(key('а', { ctrlKey: true, code: 'KeyF' }))).toEqual({
      type: 'search',
    });
    // With Shift it is the focus (MM4).
    expect(
      resolveMindMapShortcut(key('F', { ctrlKey: true, shiftKey: true, code: 'KeyF' })),
    ).toEqual({ type: 'toggleFocus' });
    // Ctrl + F on macOS is not Mod.
    expect(resolveMindMapShortcut(mac('f', { ctrlKey: true, code: 'KeyF' }))).toBeNull();
  });

  it('lists the content shortcuts in the help dialog', () => {
    const keys = MINDMAP_SHORTCUT_SECTIONS.flatMap((section) => section.items.map(([k]) => k));
    expect(keys).toEqual(
      expect.arrayContaining([
        'Mod + 1…9',
        'Mod + 0',
        'Mod + Shift + Enter',
        'Mod + L',
        'Mod + K',
        'Mod + F',
      ]),
    );
  });

  it('starts a relationship with Mod + R (Mod + Shift + R stays the browser hard reload)', () => {
    expect(resolveMindMapShortcut(key('r', { ctrlKey: true, code: 'KeyR' }))).toEqual({
      type: 'startRelationship',
    });
    expect(resolveMindMapShortcut(mac('r', { metaKey: true, code: 'KeyR' }))).toEqual({
      type: 'startRelationship',
    });
    expect(resolveMindMapShortcut(key('к', { ctrlKey: true, code: 'KeyR' }))).toEqual({
      type: 'startRelationship',
    });
    expect(
      resolveMindMapShortcut(key('R', { ctrlKey: true, shiftKey: true, code: 'KeyR' })),
    ).toBeNull();
    expect(resolveMindMapShortcut(mac('r', { ctrlKey: true, code: 'KeyR' }))).toBeNull();
  });

  it('adds a boundary with Mod + Shift + B (Mod + B is kept for bold)', () => {
    expect(
      resolveMindMapShortcut(key('B', { ctrlKey: true, shiftKey: true, code: 'KeyB' })),
    ).toEqual({ type: 'addBoundary' });
    expect(
      resolveMindMapShortcut(mac('b', { metaKey: true, shiftKey: true, code: 'KeyB' })),
    ).toEqual({ type: 'addBoundary' });
    expect(
      resolveMindMapShortcut(key('И', { ctrlKey: true, shiftKey: true, code: 'KeyB' })),
    ).toEqual({ type: 'addBoundary' });
    expect(resolveMindMapShortcut(key('b', { ctrlKey: true, code: 'KeyB' }))).toBeNull();
  });

  it('adds a summary with Mod + ] (not with Shift: Mod + Shift + ] switches tabs)', () => {
    expect(resolveMindMapShortcut(key(']', { ctrlKey: true, code: 'BracketRight' }))).toEqual({
      type: 'addSummary',
    });
    expect(resolveMindMapShortcut(mac(']', { metaKey: true, code: 'BracketRight' }))).toEqual({
      type: 'addSummary',
    });
    // Russian layout: the key reports `ъ`; by the physical key, as browsers match theirs.
    expect(resolveMindMapShortcut(key('ъ', { ctrlKey: true, code: 'BracketRight' }))).toEqual({
      type: 'addSummary',
    });
    // German layout: that key is `+` (Ctrl + + zooms the page), so only the reported `]` counts.
    expect(resolveMindMapShortcut(key('+', { ctrlKey: true, code: 'BracketRight' }))).toBeNull();
    expect(
      resolveMindMapShortcut(mac('}', { metaKey: true, shiftKey: true, code: 'BracketRight' })),
    ).toBeNull();
    expect(
      resolveMindMapShortcut(mac(']', { metaKey: true, shiftKey: true, code: 'BracketRight' })),
    ).toBeNull();
  });

  it('reports Escape outside editing (it cancels the relationship tool)', () => {
    expect(resolveMindMapShortcut(key('Escape'))).toEqual({ type: 'escape' });
  });

  it('lists the structure shortcuts in the help dialog', () => {
    const keys = MINDMAP_SHORTCUT_SECTIONS.flatMap((section) => section.items.map(([k]) => k));
    expect(keys).toEqual(expect.arrayContaining(['Mod + R', 'Mod + Shift + B', 'Mod + ]']));
  });

  it('copies, cuts, pastes and duplicates with Mod + C / X / V / D', () => {
    expect(resolveMindMapShortcut(key('c', { ctrlKey: true }))).toEqual({ type: 'copy' });
    expect(resolveMindMapShortcut(key('x', { ctrlKey: true }))).toEqual({ type: 'cut' });
    expect(resolveMindMapShortcut(key('v', { ctrlKey: true }))).toEqual({ type: 'paste' });
    expect(resolveMindMapShortcut(key('d', { ctrlKey: true }))).toEqual({ type: 'duplicate' });
    expect(resolveMindMapShortcut(mac('c', { metaKey: true }))).toEqual({ type: 'copy' });
    expect(resolveMindMapShortcut(mac('d', { metaKey: true }))).toEqual({ type: 'duplicate' });
    // Non-Latin layouts: by the physical key.
    expect(resolveMindMapShortcut(key('м', { ctrlKey: true, code: 'KeyV' }))).toEqual({
      type: 'paste',
    });
    // With Shift: paste as plain text and the bookmark-all-tabs shortcut stay with the browser.
    expect(resolveMindMapShortcut(key('V', { ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(resolveMindMapShortcut(key('D', { ctrlKey: true, shiftKey: true }))).toBeNull();
  });

  it('leaves Mod + C / X / V / D to the title field while editing (native paste)', () => {
    for (const letter of ['c', 'x', 'v', 'd']) {
      expect(resolveMindMapShortcut(editing(letter, { ctrlKey: true }))).toBeNull();
      expect(resolveMindMapShortcut(editing(letter, { metaKey: true, isMac: true }))).toBeNull();
    }
  });

  it('lists the clipboard shortcuts in the help dialog', () => {
    const keys = MINDMAP_SHORTCUT_SECTIONS.flatMap((section) => section.items.map(([k]) => k));
    expect(keys).toEqual(expect.arrayContaining(['Mod + C', 'Mod + X', 'Mod + V', 'Mod + D']));
  });
  it('focuses with Mod + Shift + F (Mod + F stays the search)', () => {
    expect(
      resolveMindMapShortcut(key('F', { ctrlKey: true, shiftKey: true, code: 'KeyF' })),
    ).toEqual({ type: 'toggleFocus' });
    expect(
      resolveMindMapShortcut(mac('F', { metaKey: true, shiftKey: true, code: 'KeyF' })),
    ).toEqual({ type: 'toggleFocus' });
    // Non-Latin layouts: by the physical key.
    expect(
      resolveMindMapShortcut(key('А', { ctrlKey: true, shiftKey: true, code: 'KeyF' })),
    ).toEqual({ type: 'toggleFocus' });
    expect(resolveMindMapShortcut(key('f', { ctrlKey: true, code: 'KeyF' }))).toEqual({
      type: 'search',
    });
    // Ctrl on macOS is not the editor modifier (Ctrl + Cmd + F is full screen there).
    expect(resolveMindMapShortcut(mac('F', { ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(resolveMindMapShortcut(editing('F', { ctrlKey: true, shiftKey: true }))).toBeNull();
  });

  it('toggles zen with Mod + Shift + . by the reported character or the physical key', () => {
    // US layout: Shift + . reports `>` (as Chromium does).
    expect(
      resolveMindMapShortcut(key('>', { ctrlKey: true, shiftKey: true, code: 'Period' })),
    ).toEqual({ type: 'toggleZen' });
    expect(
      resolveMindMapShortcut(mac('>', { metaKey: true, shiftKey: true, code: 'Period' })),
    ).toEqual({ type: 'toggleZen' });
    // AZERTY: `.` is Shift + the `;` key.
    expect(
      resolveMindMapShortcut(key('.', { ctrlKey: true, shiftKey: true, code: 'Comma' })),
    ).toEqual({ type: 'toggleZen' });
    // Without Shift it is not zen; `>` elsewhere (German Shift + <) is not the period key.
    expect(resolveMindMapShortcut(key('.', { ctrlKey: true, code: 'Period' }))).toBeNull();
    expect(
      resolveMindMapShortcut(key('>', { ctrlKey: true, shiftKey: true, code: 'IntlBackslash' })),
    ).toBeNull();
  });

  it('lists every key the resolver binds in the help dialog (MM1–MM4)', () => {
    // Every combination the resolver acts on, as the dialog writes it: Mod, Alt, Shift, then the key.
    const listed = new Set(
      MINDMAP_SHORTCUT_SECTIONS.flatMap((s) => s.items.flatMap(([k]) => expandRow(k))),
    );
    const missing: string[] = [];
    for (const probe of probes()) {
      const action = resolveMindMapShortcut(probe.input);
      if (!action || action.type === 'startEdit') continue;
      // Shift that changes nothing (Shift + Escape, Shift + Home) is not a key of its own.
      if (probe.input.shiftKey) {
        const unshifted = resolveMindMapShortcut({
          ...probe.input,
          shiftKey: false,
          key: probe.plainKey,
        });
        if (JSON.stringify(unshifted) === JSON.stringify(action)) continue;
      }
      if (!listed.has(probe.label)) missing.push(`${probe.label} (${action.type})`);
    }
    expect(missing).toEqual([]);
    // Keys are unique within a section (they key the dialog's rows).
    for (const section of MINDMAP_SHORTCUT_SECTIONS) {
      const own = section.items.map(([k]) => k);
      expect(new Set(own).size).toBe(own.length);
    }
  });
});
