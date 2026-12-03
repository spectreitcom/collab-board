import { describe, expect, it } from 'vitest';

import { DEFAULT_LAYOUT_OPTIONS } from './layout/index.js';
import { MAP_SPACINGS, spacingLayoutOptions } from './spacing.js';

describe('spacingLayoutOptions', () => {
  it('NORMAL reproduces today’s default gaps', () => {
    expect(spacingLayoutOptions('NORMAL')).toEqual({
      hGap: DEFAULT_LAYOUT_OPTIONS.hGap,
      vGap: DEFAULT_LAYOUT_OPTIONS.vGap,
      levelGap: DEFAULT_LAYOUT_OPTIONS.levelGap,
    });
  });

  it('COMPACT multiplies every gap by 0.6, rounded', () => {
    expect(spacingLayoutOptions('COMPACT')).toEqual({
      hGap: 24,
      vGap: 7,
      levelGap: { MAP: 34, LOGIC_RIGHT: 34, LOGIC_LEFT: 34, ORG_DOWN: 29, TREE: 14 },
    });
  });

  it('SPACIOUS multiplies every gap by 1.5, rounded', () => {
    expect(spacingLayoutOptions('SPACIOUS')).toEqual({
      hGap: 60,
      vGap: 18,
      levelGap: { MAP: 84, LOGIC_RIGHT: 84, LOGIC_LEFT: 84, ORG_DOWN: 72, TREE: 36 },
    });
  });

  it('lists the spacings', () => {
    expect(MAP_SPACINGS).toEqual(['COMPACT', 'NORMAL', 'SPACIOUS']);
  });
});
