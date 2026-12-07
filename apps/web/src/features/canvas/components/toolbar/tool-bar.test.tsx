import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { resetEditorStores, useCanvasStore, useToolStore } from '../../stores';
import { ToolBar } from './tool-bar';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

describe('toolbar entity button', () => {
  beforeEach(() => {
    resetEditorStores();
    useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: true });
  });
  afterEach(cleanup);

  it('sets the entity tool and is pressed while it is active', () => {
    render(<ToolBar />);
    const button = screen.getByRole('button', { name: 'Entity' });
    expect(button.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(button);
    expect(useToolStore.getState().activeTool).toBe('entity');
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.getAttribute('aria-keyshortcuts')).toBeNull();
    act(() => useToolStore.getState().setTool('select'));
    expect(button.getAttribute('aria-pressed')).toBe('false');
  });

  it('is placed right after the Flowchart menu', () => {
    render(<ToolBar />);
    const flow = screen.getByRole('button', { name: 'Flowchart' });
    expect(flow.parentElement?.nextElementSibling).toBe(
      screen.getByRole('button', { name: 'Entity' }),
    );
  });

  it('is hidden without edit permission', () => {
    useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: false });
    render(<ToolBar />);
    expect(screen.queryByRole('button', { name: 'Entity' })).toBeNull();
  });
});

describe('toolbar UML menu', () => {
  beforeEach(() => {
    resetEditorStores();
    useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: true });
  });
  afterEach(cleanup);

  it('sits after the Entity button and picks the class tool', () => {
    render(<ToolBar />);
    const entity = screen.getByRole('button', { name: 'Entity' });
    const uml = screen.getByRole('button', { name: 'UML' });
    expect(entity.nextElementSibling).toBe(uml.parentElement);
    fireEvent.click(uml);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Class' }));
    expect(useToolStore.getState().activeTool).toBe('uml-class');
    expect(uml.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('lists the class, the state diagram symbols and the lifelines', () => {
    render(<ToolBar />);
    fireEvent.click(screen.getByRole('button', { name: 'UML' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.getAttribute('aria-label'))).toEqual([
      'Class',
      'State',
      'Initial state',
      'Final state',
      'Choice',
      'Fork / join',
      'Lifeline',
      'Actor',
    ]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Final state' }));
    expect(useToolStore.getState().activeTool).toBe('uml-final');
  });

  it('is hidden without edit permission', () => {
    useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: false });
    render(<ToolBar />);
    expect(screen.queryByRole('button', { name: 'UML' })).toBeNull();
  });

  it('has a BPMN menu with tasks, events, gateways and the pool', () => {
    render(<ToolBar />);
    fireEvent.click(screen.getByRole('button', { name: 'BPMN' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.getAttribute('aria-label'))).toEqual([
      'Task',
      'Start event',
      'Intermediate event',
      'End event',
      'Exclusive gateway',
      'Parallel gateway',
      'Inclusive gateway',
      'Pool',
    ]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Pool' }));
    expect(useToolStore.getState().activeTool).toBe('bpmn-pool');
  });
});

describe('toolbar comment button', () => {
  beforeEach(() => resetEditorStores());
  afterEach(cleanup);

  it('is hidden when the user cannot comment', () => {
    useCanvasStore
      .getState()
      .start({ boardId: BOARD, userId: USER, canEdit: true, canComment: false });
    render(<ToolBar />);
    expect(screen.queryByRole('button', { name: 'Comment' })).toBeNull();
  });

  it('is shown to commenters without edit permission and picks the comment tool', () => {
    useCanvasStore
      .getState()
      .start({ boardId: BOARD, userId: USER, canEdit: false, canComment: true });
    render(<ToolBar />);
    const button = screen.getByRole('button', { name: 'Comment' });
    expect(button.getAttribute('title')).toBe('Comment (C)');
    fireEvent.click(button);
    expect(useToolStore.getState().activeTool).toBe('comment');
    expect(button.getAttribute('aria-pressed')).toBe('true');
  });
});
