import { describe, expect, it } from 'vitest';

import {
  isControlTarget,
  isMenuTarget,
  isTypingTarget,
  type KeyInput,
  resolveShortcut,
} from './shortcuts';

const key = (k: string, extra: Partial<KeyInput> = {}): KeyInput => ({
  key: k,
  code: '',
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...extra,
});

describe('resolveShortcut', () => {
  it('maps single letters to tools (case-insensitive)', () => {
    expect(resolveShortcut(key('v'))).toEqual({ type: 'tool', tool: 'select' });
    expect(resolveShortcut(key('N'))).toEqual({ type: 'tool', tool: 'sticky' });
    expect(resolveShortcut(key('o'))).toEqual({ type: 'tool', tool: 'ellipse' });
    expect(resolveShortcut(key('p'))).toEqual({ type: 'tool', tool: 'pen' });
    expect(resolveShortcut(key('m'))).toEqual({ type: 'tool', tool: 'highlighter' });
    expect(resolveShortcut(key('e'))).toEqual({ type: 'tool', tool: 'eraser' });
    expect(resolveShortcut(key('l'))).toEqual({ type: 'tool', tool: 'connector' });
    expect(resolveShortcut(key('f'))).toEqual({ type: 'tool', tool: 'frame' });
    expect(resolveShortcut(key('x'))).toBeNull();
  });

  it('maps c to the comment tool', () => {
    expect(resolveShortcut(key('c'))).toEqual({ type: 'tool', tool: 'comment' });
    expect(resolveShortcut(key('C'))).toEqual({ type: 'tool', tool: 'comment' });
  });

  it('treats Ctrl and Cmd alike', () => {
    expect(resolveShortcut(key('a', { ctrlKey: true }))).toEqual({ type: 'selectAll' });
    expect(resolveShortcut(key('d', { metaKey: true }))).toEqual({ type: 'duplicate' });
    // Copy, cut and paste go through the clipboard events.
    expect(resolveShortcut(key('v', { metaKey: true }))).toBeNull();
    expect(resolveShortcut(key('c', { ctrlKey: true }))).toBeNull();
    expect(resolveShortcut(key('g', { ctrlKey: true }))).toEqual({ type: 'group' });
    expect(resolveShortcut(key('G', { metaKey: true, shiftKey: true }))).toEqual({
      type: 'ungroup',
    });
    expect(resolveShortcut(key('?', { shiftKey: true }))).toEqual({ type: 'help' });
  });

  it('maps delete, escape and arrow nudges (Shift = 10 px)', () => {
    expect(resolveShortcut(key('Backspace'))).toEqual({ type: 'delete' });
    expect(resolveShortcut(key('Escape'))).toEqual({ type: 'cancel' });
    expect(resolveShortcut(key('ArrowLeft'))).toEqual({ type: 'nudge', dx: -1, dy: 0 });
    expect(resolveShortcut(key('ArrowDown', { shiftKey: true }))).toEqual({
      type: 'nudge',
      dx: 0,
      dy: 10,
    });
  });

  it('maps layer ordering by physical bracket keys', () => {
    expect(resolveShortcut(key(']', { code: 'BracketRight', ctrlKey: true }))).toEqual({
      type: 'reorder',
      action: 'forward',
    });
    expect(
      resolveShortcut(key('{', { code: 'BracketLeft', ctrlKey: true, shiftKey: true })),
    ).toEqual({ type: 'reorder', action: 'back' });
  });

  it('maps zoom shortcuts', () => {
    expect(resolveShortcut(key('=', { metaKey: true }))).toEqual({ type: 'zoomIn' });
    expect(resolveShortcut(key('-', { ctrlKey: true }))).toEqual({ type: 'zoomOut' });
    expect(resolveShortcut(key('0', { ctrlKey: true }))).toEqual({ type: 'zoomReset' });
    expect(resolveShortcut(key('!', { code: 'Digit1', shiftKey: true }))).toEqual({
      type: 'zoomFit',
    });
  });

  it('ignores Alt combinations and shifted letters', () => {
    expect(resolveShortcut(key('n', { altKey: true }))).toBeNull();
    expect(resolveShortcut(key('N', { shiftKey: true }))).toBeNull();
  });
});

describe('isTypingTarget', () => {
  it('detects form fields and editable content', () => {
    expect(isTypingTarget(document.createElement('textarea'))).toBe(true);
    expect(isTypingTarget(document.createElement('input'))).toBe(true);
    const div = document.createElement('div');
    expect(isTypingTarget(div)).toBe(false);
    div.setAttribute('contenteditable', 'true');
    const child = document.createElement('span');
    div.append(child);
    expect(isTypingTarget(div)).toBe(true);
    expect(isTypingTarget(child)).toBe(true);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe('isControlTarget', () => {
  it('keeps Space for focused buttons, links and form fields', () => {
    const button = document.createElement('button');
    const icon = document.createElement('span');
    button.append(icon);
    const link = document.createElement('a');
    link.href = '/dashboard';
    expect(isControlTarget(button)).toBe(true);
    expect(isControlTarget(icon)).toBe(true);
    expect(isControlTarget(link)).toBe(true);
    expect(isControlTarget(document.createElement('input'))).toBe(true);
    expect(isControlTarget(document.body)).toBe(false);
  });

  it('maps undo and redo (Ctrl/Cmd + Z, Ctrl/Cmd + Shift + Z, Ctrl + Y)', () => {
    const key = (k: string, extra: Partial<KeyInput> = {}) =>
      resolveShortcut({
        key: k,
        code: '',
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
        ...extra,
      });
    expect(key('z', { ctrlKey: true })).toEqual({ type: 'undo' });
    expect(key('Z', { metaKey: true, shiftKey: true })).toEqual({ type: 'redo' });
    expect(key('y', { ctrlKey: true })).toEqual({ type: 'redo' });
    expect(key('z')).toBeNull();
  });
});

describe('isMenuTarget', () => {
  it('recognises keys pressed inside an open menu', () => {
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    const item = document.createElement('div');
    item.setAttribute('role', 'menuitem');
    menu.append(item);
    expect(isMenuTarget(item)).toBe(true);
    expect(isMenuTarget(menu)).toBe(true);
    expect(isMenuTarget(document.body)).toBe(false);
  });
});
