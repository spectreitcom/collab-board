import type { CanvasElement } from '@board/contracts';
import { beforeEach, describe, expect, it } from 'vitest';

import { useCommentComposerStore } from '~/features/comments/composer-store';

import { setTool } from '../model/editor-commands';
import { resetEditorStores, useCanvasStore, useToolStore } from '../stores';
import { commentTool } from './comment-tool';
import { TOOLS, type ToolContext } from './index';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const NOTE = '3c2b1a09-8f7e-4d6c-9b5a-4f3e2d1c0b9a';
const NOW = '2026-12-07T10:00:00.000Z';

const sticky = (overrides: Partial<CanvasElement> = {}): CanvasElement =>
  ({
    id: NOTE,
    boardId: BOARD,
    type: 'STICKY_NOTE',
    x: 100,
    y: 50,
    width: 200,
    height: 200,
    rotation: 0,
    opacity: 1,
    locked: false,
    visible: true,
    parentId: null,
    orderKey: 'a0',
    properties: { text: '' },
    version: 1,
    createdAt: NOW,
    updatedAt: NOW,
    createdBy: USER,
    updatedBy: USER,
    ...overrides,
  }) as CanvasElement;

const at = (x: number, y: number, targetId: string | null = null): ToolContext => ({
  screen: { x, y },
  world: { x, y },
  shiftKey: false,
  altKey: false,
  targetId,
});

describe('comment tool', () => {
  beforeEach(() => {
    resetEditorStores();
    useCommentComposerStore.getState().close();
  });

  it('is registered as the comment tool', () => {
    expect(TOOLS.comment).toBe(commentTool);
  });

  it('a hit anchors to the element with the offset from its position', () => {
    useCanvasStore
      .getState()
      .start({ boardId: BOARD, userId: USER, canEdit: true, canComment: true }, [sticky()]);
    const action = commentTool.onPointerDown(at(130, 90, NOTE));
    expect(action).toEqual({
      type: 'open-composer',
      anchor: { elementId: NOTE, x: 30, y: 40 },
    });
    expect(useCommentComposerStore.getState().anchor).toEqual({ elementId: NOTE, x: 30, y: 40 });
  });

  it('a locked element still accepts comments', () => {
    useCanvasStore
      .getState()
      .start({ boardId: BOARD, userId: USER, canEdit: false, canComment: true }, [
        sticky({ locked: true }),
      ]);
    expect(commentTool.onPointerDown(at(100, 50, NOTE)).anchor).toEqual({
      elementId: NOTE,
      x: 0,
      y: 0,
    });
  });

  it('a miss anchors to board coordinates', () => {
    useCanvasStore
      .getState()
      .start({ boardId: BOARD, userId: USER, canEdit: true, canComment: true }, [sticky()]);
    expect(commentTool.onPointerDown(at(-40, 700))).toEqual({
      type: 'open-composer',
      anchor: { elementId: null, x: -40, y: 700 },
    });
  });

  it('a click while a draft is open moves the composer and keeps the draft', () => {
    useCanvasStore
      .getState()
      .start({ boardId: BOARD, userId: USER, canEdit: true, canComment: true });
    commentTool.onPointerDown(at(1, 2));
    const { draftId } = useCommentComposerStore.getState();
    commentTool.onPointerDown(at(30, 40));
    expect(useCommentComposerStore.getState()).toMatchObject({
      draftId,
      anchor: { elementId: null, x: 30, y: 40 },
    });
  });

  it('can be picked by commenters but not by viewers', () => {
    useCanvasStore
      .getState()
      .start({ boardId: BOARD, userId: USER, canEdit: false, canComment: false });
    setTool('comment');
    expect(useToolStore.getState().activeTool).toBe('select');
    useCanvasStore.getState().setCanComment(true);
    setTool('comment');
    expect(useToolStore.getState().activeTool).toBe('comment');
  });
});
