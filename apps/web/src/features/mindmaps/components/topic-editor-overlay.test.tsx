import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { TopicEditorOverlay } from './topic-editor-overlay';

const RECT = { x: 100, y: 50, width: 120, height: 36 };

function renderOverlay(
  props: {
    title?: string;
    initialText?: string;
    textAlign?: 'LEFT' | 'CENTER' | 'RIGHT';
    underline?: boolean;
    strikethrough?: boolean;
    zoom?: number;
  } = {},
) {
  const onCommit = vi.fn();
  const onCancel = vi.fn();
  render(
    <TopicEditorOverlay
      title={props.title ?? 'Old title'}
      {...(props.initialText === undefined ? {} : { initialText: props.initialText })}
      font={{ size: 16, lineHeight: 21, bold: true, italic: false, family: 'ui-serif, serif' }}
      textAlign={props.textAlign ?? 'CENTER'}
      underline={props.underline ?? false}
      strikethrough={props.strikethrough ?? false}
      color="#1e1b4b"
      background="#e0e7ff"
      padding={{ x: 12, y: 8 }}
      maxTextWidth={296}
      rect={RECT}
      zoom={props.zoom ?? 1}
      onCommit={onCommit}
      onCancel={onCancel}
    />,
  );
  const textarea = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Topic title' });
  return { textarea, onCommit, onCancel };
}

describe('TopicEditorOverlay', () => {
  // jsdom has no canvas; the overlay measures its text like the map does.
  beforeAll(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(cleanup);

  it('replaces the title with the typed character (ą)', () => {
    const { textarea } = renderOverlay({ initialText: 'ą' });
    expect(textarea.value).toBe('ą');
    expect(document.activeElement).toBe(textarea);
    expect(textarea.selectionStart).toBe(1);
  });

  it('uses the map font, the topic alignment and the text decoration', () => {
    const { textarea } = renderOverlay({
      textAlign: 'RIGHT',
      underline: true,
      strikethrough: true,
    });
    expect(textarea.style.fontFamily).toBe('ui-serif, serif');
    expect(textarea.style.textAlign).toBe('right');
    expect(textarea.style.textDecoration).toBe('underline line-through');
    cleanup();

    const plain = renderOverlay();
    expect(plain.textarea.style.textAlign).toBe('center');
    expect(plain.textarea.style.textDecoration).toBe('none');
  });

  it('lays the text out at the map font size and scales the field to the zoom', () => {
    const { textarea } = renderOverlay({ zoom: 0.5 });
    // Text set at a zoomed font size is not proportionally wide and would wrap differently from the map.
    expect(textarea.style.fontSize).toBe('16px');
    expect(textarea.style.lineHeight).toBe('21px');
    expect(textarea.style.padding).toBe('8px 12px');
    expect(textarea.style.transform).toBe('scale(0.5)');
    expect(textarea.style.transformOrigin).toBe('0px 0px');
    expect(textarea.style.left).toBe('100px');
    // At least the topic's own box (screen 120 px at zoom 0.5 = 240 world px).
    expect(textarea.style.width).toBe('240px');
    expect(textarea.style.height).toBe('72px');
  });

  it('keeps the title when editing starts without text', () => {
    const { textarea } = renderOverlay();
    expect(textarea.value).toBe('Old title');
  });

  it('keeps editing on Shift + Enter and commits on Enter', () => {
    const { textarea, onCommit } = renderOverlay({ initialText: 'ą' });
    expect(fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: true })).toBe(true);
    fireEvent.change(textarea, { target: { value: 'ą\nb' } });
    expect(onCommit).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Topic title' })).toBe(textarea);

    fireEvent.keyDown(textarea, { key: 'Enter' });
    expect(onCommit).toHaveBeenCalledExactlyOnceWith('ą\nb', 'stop', 'keyboard');
    // The blur that follows does not commit a second time.
    fireEvent.blur(textarea);
    expect(onCommit).toHaveBeenCalledOnce();
  });

  it('leaves the Enter that ends an IME composition to the field (Safari key code 229)', () => {
    const { textarea, onCommit } = renderOverlay({ initialText: 'k' });
    fireEvent.keyDown(textarea, { key: 'Enter', keyCode: 229 });
    fireEvent.keyDown(textarea, { key: 'Enter', isComposing: true });
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('cancels on Escape, commits and adds a child on Tab, commits on blur', () => {
    const escape = renderOverlay();
    fireEvent.keyDown(escape.textarea, { key: 'Escape' });
    expect(escape.onCancel).toHaveBeenCalledOnce();
    expect(escape.onCommit).not.toHaveBeenCalled();
    cleanup();

    const tab = renderOverlay({ initialText: 'x' });
    fireEvent.keyDown(tab.textarea, { key: 'Tab' });
    expect(tab.onCommit).toHaveBeenCalledExactlyOnceWith('x', 'addChild', 'keyboard');
    cleanup();

    const blur = renderOverlay({ initialText: 'y' });
    fireEvent.blur(blur.textarea);
    expect(blur.onCommit).toHaveBeenCalledExactlyOnceWith('y', 'stop', 'blur');
  });
});
