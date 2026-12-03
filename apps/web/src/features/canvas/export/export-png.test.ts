import { beforeEach, describe, expect, it } from 'vitest';

import { exportFileName } from '~/lib/download';

import { createConnectorElement, createElement } from '../model/element-model';
import { resetEditorStores, useCanvasStore, useSelectionStore } from '../stores';
import { exportBounds, exportElements } from './export-png';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const context = (orderKey: string) => ({
  boardId: BOARD,
  userId: USER,
  orderKey,
  now: new Date('2026-12-02T10:00:00Z'),
});

describe('PNG export', () => {
  const a = createElement('RECTANGLE', { x: 0, y: 0, width: 100, height: 50 }, context('a0'));
  const b = createElement('RECTANGLE', { x: 300, y: 200, width: 100, height: 100 }, context('a1'));
  const hidden = {
    ...createElement('ELLIPSE', { x: 900, y: 900, width: 10, height: 10 }, context('a2')),
    visible: false,
  };

  beforeEach(() => {
    resetEditorStores();
    useCanvasStore
      .getState()
      .start({ boardId: BOARD, userId: USER, canEdit: true }, [a, b, hidden]);
  });

  it('exports the whole board or the selection, bottom to top, without hidden elements', () => {
    expect(exportElements('board').map((e) => e.id)).toEqual([a.id, b.id]);
    useSelectionStore.getState().select([b.id, hidden.id]);
    expect(exportElements('selection').map((e) => e.id)).toEqual([b.id]);
  });

  it('frames the content with padding', () => {
    expect(exportBounds(exportElements('board'))).toEqual({
      x: -24,
      y: -24,
      width: 448,
      height: 348,
    });
    expect(exportBounds([])).toBeNull();
  });

  it('derives a safe file name from the board name', () => {
    expect(exportFileName('Q4 / Roadmap: draft')).toBe('Q4 Roadmap draft.png');
    expect(exportFileName('  ')).toBe('board.png');
  });

  it('includes connector labels that stick out of the route', () => {
    const top = createElement('RECTANGLE', { x: 0, y: 0, width: 100, height: 50 }, context('b0'));
    const bottom = createElement(
      'RECTANGLE',
      { x: 0, y: 400, width: 100, height: 50 },
      context('b1'),
    );
    const connector = createConnectorElement(
      { elementId: top.id, anchor: 'bottom', x: 50, y: 50 },
      { elementId: bottom.id, anchor: 'top', x: 50, y: 400 },
      context('b2'),
    );
    const labelled = {
      ...connector,
      properties: { ...connector.properties, middleLabel: 'x'.repeat(60) },
    };
    resetEditorStores();
    useCanvasStore
      .getState()
      .start({ boardId: BOARD, userId: USER, canEdit: true }, [top, bottom, labelled]);
    const bounds = exportBounds(exportElements('board'))!;
    // Without labels the content spans x 0–100; a 60-character label centred at x = 50 is far wider.
    expect(bounds.x).toBeLessThan(-100);
    expect(bounds.x + bounds.width).toBeGreaterThan(200);
  });
});
