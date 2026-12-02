import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { resetEditorStores, useCanvasStore, useToolStore, useToolStyleStore } from '../../stores';
import { ToolOptions } from './tool-options';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

describe('tool options', () => {
  beforeEach(() => {
    resetEditorStores();
    useToolStyleStore.getState().reset();
    useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: true });
  });
  afterEach(cleanup);

  it('shows nothing for tools without options', () => {
    const { container } = render(<ToolOptions />);
    expect(container.innerHTML).toBe('');
  });

  it('sets the pen colour and width for new strokes', () => {
    act(() => useToolStore.getState().setTool('pen'));
    render(<ToolOptions />);
    fireEvent.click(screen.getByRole('radio', { name: '#dc2626' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Thick' }));
    expect(useToolStyleStore.getState().pen).toEqual({ color: '#dc2626', width: 6 });
  });

  it('accepts a custom highlighter colour from the picker', () => {
    act(() => useToolStore.getState().setTool('highlighter'));
    render(<ToolOptions />);
    const picker = screen.getByLabelText('Custom colour');
    fireEvent.change(picker, { target: { value: '#123456' } });
    expect(useToolStyleStore.getState().highlighter.color).toBe('#123456');
  });

  it('sets the style of new text boxes', () => {
    act(() => useToolStore.getState().setTool('text'));
    render(<ToolOptions />);
    fireEvent.change(screen.getByLabelText('Text style'), { target: { value: 'heading2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Italic' }));
    expect(useToolStyleStore.getState().text).toMatchObject({
      textStyle: 'heading2',
      fontSize: 36,
      fontWeight: 'bold',
      fontStyle: 'italic',
    });
  });

  it('is hidden on read-only boards', () => {
    act(() => {
      useToolStore.getState().setTool('pen');
      useCanvasStore.getState().setCanEdit(false);
    });
    const { container } = render(<ToolOptions />);
    expect(container.innerHTML).toBe('');
  });
});
