import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { resetEditorStores, useCanvasStore, useToolStore, useToolStyleStore } from '../../stores';
import { FlowchartMenu } from './flowchart-menu';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

const button = () => screen.getByRole('button', { name: 'Flowchart' });

describe('flowchart menu', () => {
  beforeEach(() => {
    resetEditorStores();
    useToolStyleStore.getState().reset();
    useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: true });
  });
  afterEach(cleanup);

  it('shows the last used symbol and is pressed while a flowchart tool is active', () => {
    render(<FlowchartMenu />);
    expect(button().querySelector('[data-symbol="terminator"]')).not.toBeNull();
    expect(button().getAttribute('aria-pressed')).toBe('false');
    act(() => useToolStore.getState().setTool('subprocess'));
    expect(button().getAttribute('aria-pressed')).toBe('true');
  });

  it('opens a menu of the four symbols', () => {
    render(<FlowchartMenu />);
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(button());
    expect(screen.getByRole('menu')).toBeTruthy();
    expect(screen.getAllByRole('menuitem').map((item) => item.getAttribute('aria-label'))).toEqual([
      'Start / end',
      'Input / output',
      'Subprocess',
      'Loop',
    ]);
  });

  it('picks a symbol with the mouse: activates the tool, remembers it, closes, leaves focus off the button', () => {
    render(<FlowchartMenu />);
    fireEvent.click(button());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Loop' }), { detail: 1 });
    expect(useToolStore.getState().activeTool).toBe('preparation');
    expect(useToolStyleStore.getState().flowchartTool).toBe('preparation');
    expect(screen.queryByRole('menu')).toBeNull();
    // A focused button would swallow Space, which pans the canvas.
    expect(document.activeElement).not.toBe(button());
    expect(button().querySelector('[data-symbol="preparation"]')).not.toBeNull();
  });

  it('picks a symbol with the keyboard and returns focus to the button', () => {
    render(<FlowchartMenu />);
    fireEvent.click(button());
    // Enter / Space on a button fire a click without a pointer (detail 0).
    fireEvent.click(screen.getByRole('menuitem', { name: 'Loop' }), { detail: 0 });
    expect(useToolStore.getState().activeTool).toBe('preparation');
    expect(document.activeElement).toBe(button());
  });

  it('toggles closed when the button is clicked again', () => {
    render(<FlowchartMenu />);
    fireEvent.click(button());
    fireEvent.click(button());
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('supports the keyboard', () => {
    render(<FlowchartMenu />);
    fireEvent.click(button());
    const items = screen.getAllByRole('menuitem');
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0]!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(items[1]!, { key: 'ArrowUp' });
    fireEvent.keyDown(items[0]!, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(items[3]);
    fireEvent.keyDown(items[3]!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0]!, { key: 'ArrowDown' });
    fireEvent.click(document.activeElement as HTMLElement); // Enter on a button fires click
    expect(useToolStore.getState().activeTool).toBe('parallelogram');
  });

  it('closes on Escape and returns focus to the button', () => {
    render(<FlowchartMenu />);
    fireEvent.click(button());
    fireEvent.keyDown(screen.getAllByRole('menuitem')[0]!, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(button());
    expect(useToolStore.getState().activeTool).toBe('select');
  });

  it('closes on a pointer press outside', () => {
    render(<FlowchartMenu />);
    fireEvent.click(button());
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes when the window is resized', () => {
    render(<FlowchartMenu />);
    fireEvent.click(button());
    fireEvent(window, new Event('resize'));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes when the page or the toolbar scrolls, but not when the menu itself does', () => {
    render(<FlowchartMenu />);
    fireEvent.click(button());
    fireEvent.scroll(screen.getByRole('menu'));
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.scroll(button());
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(button());
    fireEvent.scroll(document);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('renders nothing on read-only boards', () => {
    act(() => useCanvasStore.getState().setCanEdit(false));
    const { container } = render(<FlowchartMenu />);
    expect(container.innerHTML).toBe('');
  });
});
