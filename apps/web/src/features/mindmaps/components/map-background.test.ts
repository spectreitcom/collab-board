import { describe, expect, it } from 'vitest';

import { backgroundPatternStyle, PATTERN_CELL } from './map-background';

describe('backgroundPatternStyle', () => {
  it('draws nothing for NONE', () => {
    expect(backgroundPatternStyle('NONE', '#e2e8f0', { x: 10, y: 20, zoom: 1 })).toEqual({});
  });

  it('draws dots in the pattern colour that follow zoom and pan', () => {
    const style = backgroundPatternStyle('DOTS', '#e2e8f0', { x: 10, y: -5, zoom: 2 });
    expect(style.backgroundImage).toContain('radial-gradient');
    expect(style.backgroundImage).toContain('#e2e8f0');
    expect(style.backgroundSize).toBe(`${PATTERN_CELL * 2}px ${PATTERN_CELL * 2}px`);
    // Dot centres (the middle of a cell) on world multiples of the cell: shifted by half a cell.
    expect(style.backgroundPosition).toBe(`${10 - PATTERN_CELL}px ${-5 - PATTERN_CELL}px`);
  });

  it('draws grid lines in both directions', () => {
    const style = backgroundPatternStyle('GRID', '#1e293b', { x: 0, y: 0, zoom: 1 });
    expect(style.backgroundImage).toContain('linear-gradient(to right, #1e293b');
    expect(style.backgroundImage).toContain('linear-gradient(to bottom, #1e293b');
    expect(style.backgroundSize).toBe(`${PATTERN_CELL}px ${PATTERN_CELL}px`);
  });

  it('doubles the cell when zoomed far out, so the pattern never gets denser than 12 screen px', () => {
    const style = backgroundPatternStyle('GRID', '#1e293b', { x: 0, y: 0, zoom: 0.1 });
    // 24 × 0.1 = 2.4 → 4.8 → 9.6 → 19.2
    expect(style.backgroundSize).toBe('19.2px 19.2px');
  });
});
