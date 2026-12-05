import { describe, expect, it } from 'vitest';

import {
  ACTIVATION_WIDTH,
  activationAt,
  isSelfLoop,
  lifelineAnchorY,
  lifelineLayout,
  lifelineRow,
  resolveConnector,
  selfLoopRoute,
} from './index.js';

describe('lifeline geometry', () => {
  it('sizes the head by kind', () => {
    expect(lifelineLayout(10, 'object')).toEqual({ headHeight: 26, figureHeight: 0 });
    expect(lifelineLayout(10, 'actor')).toEqual({ headHeight: 46, figureHeight: 30 });
  });

  it('clamps message heights to the line', () => {
    const layout = lifelineLayout(10, 'object');
    expect(lifelineAnchorY(300, layout, 5)).toBe(26);
    expect(lifelineAnchorY(300, layout, 120)).toBe(120);
    expect(lifelineAnchorY(300, layout, 400)).toBe(300);
  });

  it('finds the activation bar under a height, the last one first', () => {
    const bars = [
      { id: 'a', top: 50, height: 100 },
      { id: 'b', top: 80, height: 20 },
    ];
    expect(activationAt(bars, 90)?.id).toBe('b');
    expect(activationAt(bars, 60)?.id).toBe('a');
    expect(activationAt(bars, 200)).toBeUndefined();
  });

  it('anchors a message on the line or on the facing edge of a bar', () => {
    const a = { x: 0, y: 0, width: 100, height: 300, rotation: 0 };
    const b = { x: 300, y: 0, width: 100, height: 300, rotation: 0 };
    const onLine = resolveConnector(
      { box: a, anchor: 'auto', point: { x: 0, y: 0 }, row: lifelineRow(100, 120, false) },
      { box: b, anchor: 'auto', point: { x: 0, y: 0 }, row: lifelineRow(100, 120, true) },
    );
    expect(onLine.start).toEqual({ x: 50, y: 120 });
    expect(onLine.end).toEqual({ x: 350 - ACTIVATION_WIDTH / 2, y: 120 });
    expect(onLine.endDirection).toEqual({ x: -1, y: 0 });
  });

  it('routes a self-message as a loop on the right', () => {
    const box = { x: 0, y: 0, width: 100, height: 300, rotation: 0 };
    const source = {
      box,
      anchor: 'auto' as const,
      point: { x: 0, y: 0 },
      row: lifelineRow(100, 100, false),
    };
    const target = {
      box,
      anchor: 'auto' as const,
      point: { x: 0, y: 0 },
      row: lifelineRow(100, 140, false),
    };
    expect(isSelfLoop(source, target)).toBe(true);
    const route = selfLoopRoute(resolveConnector(source, target));
    expect(route.points).toEqual([50, 100, 74, 100, 74, 140, 50, 140]);
  });
});
