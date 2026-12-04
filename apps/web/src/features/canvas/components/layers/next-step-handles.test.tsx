import { describe, expect, it } from 'vitest';

import { addElement } from '../../model/editor-commands';
import { resetEditorStores, useCanvasStore } from '../../stores';
import { nextStepHandleCentres, nextStepHandleSource } from './next-step-handles';

const BOX = { x: 0, y: 0, width: 160, height: 120, rotation: 0 };

describe('nextStepHandleCentres', () => {
  it('pushes each edge midpoint outward by gap + radius', () => {
    const centres = nextStepHandleCentres(BOX, 1)!;
    expect(centres.right).toEqual({ x: 186, y: 60 });
    expect(centres.top).toEqual({ x: 80, y: -26 });
    expect(centres.bottom).toEqual({ x: 80, y: 146 });
    expect(centres.left).toEqual({ x: -26, y: 60 });
  });

  it('scales the offset with the zoom', () => {
    expect(nextStepHandleCentres(BOX, 2)!.right).toEqual({ x: 173, y: 60 });
  });

  it('is null when an edge is under 40 px on screen or the box is rotated', () => {
    expect(nextStepHandleCentres(BOX, 0.2)).toBeNull();
    expect(nextStepHandleCentres({ ...BOX, rotation: 15 }, 1)).toBeNull();
  });
});

describe('nextStepHandleSource', () => {
  const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
  const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

  function setup(type: Parameters<typeof addElement>[0] = 'TERMINATOR') {
    resetEditorStores();
    useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: true });
    const element = addElement(type, { x: 0, y: 0, width: 160, height: 120 })!;
    return { elements: useCanvasStore.getState().elements, id: element.id };
  }
  const input = (
    elements: ReturnType<typeof setup>['elements'],
    selectedIds: string[],
    over: Partial<{ canEdit: boolean; interactionMode: string }> = {},
  ) => ({ elements, selectedIds, canEdit: true, interactionMode: 'IDLE', ...over });

  it('returns the single selected source element', () => {
    const { elements, id } = setup();
    expect(nextStepHandleSource(input(elements, [id]))).toBe(id);
  });

  it('returns null for multi-selection, read-only, non-idle modes and non-source types', () => {
    const { elements, id } = setup();
    expect(nextStepHandleSource(input(elements, [id, 'other']))).toBeNull();
    expect(nextStepHandleSource(input(elements, []))).toBeNull();
    expect(nextStepHandleSource(input(elements, [id], { canEdit: false }))).toBeNull();
    expect(
      nextStepHandleSource(input(elements, [id], { interactionMode: 'EDITING_TEXT' })),
    ).toBeNull();
    const text = setup('TEXT');
    expect(nextStepHandleSource(input(text.elements, [text.id]))).toBeNull();
  });

  it('returns null for locked, hidden or rotated elements', () => {
    const { elements, id } = setup();
    const base = elements[id]!;
    expect(nextStepHandleSource(input({ [id]: { ...base, locked: true } }, [id]))).toBeNull();
    expect(nextStepHandleSource(input({ [id]: { ...base, visible: false } }, [id]))).toBeNull();
    expect(nextStepHandleSource(input({ [id]: { ...base, rotation: 10 } }, [id]))).toBeNull();
  });
});
