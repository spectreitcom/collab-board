import { DEFAULT_LAYOUT_OPTIONS } from './layout/index.js';
import type { LayoutOptions, MindMapLayoutKind } from './types.js';

/** Map spacing (structurally equal to `MapSpacing` of `@board/contracts`). */
export const MAP_SPACINGS = ['COMPACT', 'NORMAL', 'SPACIOUS'] as const;
export type MapSpacing = (typeof MAP_SPACINGS)[number];

/** Factor applied to every layout gap by the map's `spacing` setting. */
export const SPACING_SCALE: Readonly<Record<MapSpacing, number>> = {
  COMPACT: 0.6,
  NORMAL: 1,
  SPACIOUS: 1.5,
};

export type SpacingLayoutOptions = Required<Pick<LayoutOptions, 'hGap' | 'vGap' | 'levelGap'>> & {
  readonly levelGap: Readonly<Record<MindMapLayoutKind, number>>;
};

/** Layout gaps for a spacing: the defaults × 0.6 / 1 / 1.5, rounded (`NORMAL` is exactly the defaults). */
export function spacingLayoutOptions(spacing: MapSpacing): SpacingLayoutOptions {
  const scale = (value: number) => Math.round(value * SPACING_SCALE[spacing]);
  const levels = DEFAULT_LAYOUT_OPTIONS.levelGap;
  return {
    hGap: scale(DEFAULT_LAYOUT_OPTIONS.hGap),
    vGap: scale(DEFAULT_LAYOUT_OPTIONS.vGap),
    levelGap: {
      MAP: scale(levels.MAP),
      LOGIC_RIGHT: scale(levels.LOGIC_RIGHT),
      LOGIC_LEFT: scale(levels.LOGIC_LEFT),
      ORG_DOWN: scale(levels.ORG_DOWN),
      TREE: scale(levels.TREE),
    },
  };
}
