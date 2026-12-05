import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { addFrame, startLaneEditing } from '../../model/editor-commands';
import { resetEditorStores, useCanvasStore, useToolStore } from '../../stores';
import { LaneNameEditor } from './lane-name-editor';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

describe('LaneNameEditor', () => {
  beforeEach(() => {
    resetEditorStores();
    useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: true });
  });
  afterEach(cleanup);

  it('commits the lane name on Enter and closes', () => {
    const pool = addFrame({ x: 0, y: 0, width: 800, height: 400 }, true)!;
    const laneNames = () => {
      const element = useCanvasStore.getState().elements[pool.id];
      return element?.type === 'FRAME' ? element.properties.lanes?.map((l) => l.name) : [];
    };
    const element = useCanvasStore.getState().elements[pool.id];
    const laneId = element?.type === 'FRAME' ? element.properties.lanes![1]!.id : '';
    act(() => startLaneEditing(pool.id, laneId));
    render(<LaneNameEditor />);
    const input = screen.getByLabelText('Lane name');
    fireEvent.change(input, { target: { value: 'Warehouse' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(laneNames()).toEqual(['Lane 1', 'Warehouse']);
    expect(useToolStore.getState().interaction.mode).toBe('IDLE');
  });
});
