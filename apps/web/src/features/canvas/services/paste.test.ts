import { beforeEach, describe, expect, it, vi } from 'vitest';

import { addElement, orderedElements } from '../model/editor-commands';
import { serializeSelection } from '../model/clipboard';
import { resetEditorStores, useCanvasStore, useSelectionStore } from '../stores';
import type * as Media from './media';
import { pasteText } from './paste';

vi.mock('./media', async (importOriginal) => {
  const original = await importOriginal<typeof Media>();
  return { ...original, insertLink: vi.fn(() => Promise.resolve(true)) };
});

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

function start(canEdit = true) {
  resetEditorStores();
  useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit });
}

describe('pasteText', () => {
  beforeEach(() => start());

  it('turns plain text into a text box at the given point', () => {
    expect(pasteText('Meeting notes', { x: 50, y: 50 })).toBe(true);
    const [text] = orderedElements();
    expect(text?.type === 'TEXT' && text.properties.text).toBe('Meeting notes');
  });

  it('turns a URL into a link card, not a text box', async () => {
    const media = await import('./media');
    expect(pasteText('https://example.com/page', { x: 0, y: 0 })).toBe(true);
    expect(media.insertLink).toHaveBeenCalledWith('https://example.com/page', { x: 0, y: 0 });
    expect(orderedElements()).toHaveLength(0);
  });

  it('pastes elements copied in the editor as elements', () => {
    const note = addElement('STICKY_NOTE', { x: 0, y: 0, width: 200, height: 200 })!;
    useSelectionStore.getState().select([note.id]);
    const copied = serializeSelection()!;
    expect(pasteText(copied, { x: 400, y: 400 })).toBe(true);
    const types = orderedElements().map((e) => e.type);
    expect(types).toEqual(['STICKY_NOTE', 'STICKY_NOTE']);
  });

  it('does nothing on read-only boards or with blank text', () => {
    expect(pasteText('   ', { x: 0, y: 0 })).toBe(false);
    start(false);
    expect(pasteText('Hello', { x: 0, y: 0 })).toBe(false);
    expect(orderedElements()).toHaveLength(0);
  });
});
