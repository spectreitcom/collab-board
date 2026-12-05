import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { addElement, startLifelineEditing } from '../../model/editor-commands';
import { resetEditorStores, useCanvasStore, useToolStore } from '../../stores';
import { LifelineNameEditor } from './lifeline-name-editor';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

describe('LifelineNameEditor', () => {
  beforeEach(() => {
    resetEditorStores();
    useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: true });
  });
  afterEach(cleanup);

  const name = (id: string) => {
    const element = useCanvasStore.getState().elements[id];
    return element?.type === 'LIFELINE' ? element.properties.name : undefined;
  };

  it('commits the name on Enter and closes', () => {
    const l = addElement('LIFELINE', { x: 0, y: 0, width: 120, height: 360 })!;
    act(() => startLifelineEditing(l.id));
    render(<LifelineNameEditor />);
    const input = screen.getByLabelText('Lifeline name');
    fireEvent.change(input, { target: { value: 'Cart' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(name(l.id)).toBe('Cart');
    expect(useToolStore.getState().interaction.mode).toBe('IDLE');
  });

  it('commits on blur', () => {
    const l = addElement('LIFELINE', { x: 0, y: 0, width: 120, height: 360 })!;
    act(() => startLifelineEditing(l.id));
    render(<LifelineNameEditor />);
    const input = screen.getByLabelText('Lifeline name');
    fireEvent.change(input, { target: { value: 'Payments' } });
    fireEvent.blur(input);
    expect(name(l.id)).toBe('Payments');
  });
});
