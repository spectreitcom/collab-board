import { ArrowheadSchema } from '@board/contracts';
import type { ArrowheadKind } from '@board/canvas-engine';
import { describe, expect, it } from 'vitest';

import { type ConnectorDrawStyle, connectorScene } from './connector-drawing';

const straight = { points: [0, 0, 100, 0], bezier: false };
const style = (overrides: Partial<ConnectorDrawStyle> = {}): ConnectorDrawStyle => ({
  strokeColor: '#334155',
  strokeWidth: 2,
  dash: undefined,
  startArrowhead: 'none',
  endArrowhead: 'none',
  labels: { start: '', middle: '', end: '' },
  ...overrides,
});

describe('connectorScene', () => {
  it('trims the line under filled heads', () => {
    const scene = connectorScene(straight, style({ endArrowhead: 'arrow' }));
    expect(scene.line[0]).toEqual({ x: 0, y: 0 });
    expect(scene.line[scene.line.length - 1]).toEqual({ x: 90, y: 0 });
    expect(scene.heads).toHaveLength(1);
  });

  it('keeps the line full for ER heads', () => {
    const scene = connectorScene(
      straight,
      style({ startArrowhead: 'er-many', endArrowhead: 'er-many' }),
    );
    expect(scene.line).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ]);
    expect(scene.heads).toHaveLength(6);
  });

  it('places only non-empty labels', () => {
    const scene = connectorScene(
      straight,
      style({ labels: { start: '1', middle: '', end: '0..*' } }),
    );
    expect(scene.labels.map((label) => label.slot)).toEqual(['start', 'end']);
    expect(scene.labels[1]).toMatchObject({ text: '0..*' });
  });

  it('accepts every contract arrowhead as an engine ArrowheadKind', () => {
    const kinds: readonly ArrowheadKind[] = ArrowheadSchema.options;
    expect(kinds).toHaveLength(13);
  });
});
