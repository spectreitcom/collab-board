import { type Rect, rectsIntersect } from '@board/canvas-engine';
import { memo } from 'react';
import { Group, Rect as KonvaRect } from 'react-konva';

import { MAP_COLORS } from '../model/topic-theme';
import type { MapLayout } from '../model/use-layout';
import { useMindMapStore } from '../stores/mindmap-store';
import { StructureText } from './structure-text';

const CORNER_RADIUS = 12;
const DASH = [6, 4];
/** Opacity of the tint inside a boundary (the theme accent). */
const TINT_OPACITY = 0.08;
/** Width of the band along the outline that takes clicks (the inside stays free for panning). */
const HIT_WIDTH = 10;

/**
 * Boundary outlines of the layout (spec MM3): a dashed rounded rectangle in the theme accent over a light tint, with
 * the title on a chip at the middle of the top edge. Boundaries outside `view` are culled. A click on the outline or the
 * title selects it (`name="boundary"`, read by the map pointer); the selected one is highlighted (unless
 * `highlightSelection` is off). Drawn under everything else.
 */
export const BoundaryLayer = memo(function BoundaryLayer({
  map,
  view,
  highlightSelection = true,
}: {
  map: MapLayout;
  view: Rect;
  /** False: the selected boundary is drawn like the others (exports). */
  highlightSelection?: boolean;
}) {
  const boundaries = useMindMapStore((s) => s.boundaries);
  const storeSelected = useMindMapStore((s) =>
    s.structureSelection?.kind === 'boundaries' ? s.structureSelection.id : null,
  );
  const selected = highlightSelection ? storeSelected : null;
  return (
    <>
      {map.layout.boundaries.map(({ id, rect, titleAnchor }) => {
        const boundary = boundaries[id];
        if (!boundary || !rectsIntersect(rect, view)) return null;
        const isSelected = selected === id;
        const color = isSelected ? MAP_COLORS.selection : map.theme.accent;
        return (
          <Group key={id} id={id} name="boundary">
            <KonvaRect
              {...rect}
              fill={map.theme.accent}
              opacity={TINT_OPACITY}
              cornerRadius={CORNER_RADIUS}
              listening={false}
            />
            <KonvaRect
              name="boundary-outline"
              {...rect}
              stroke={color}
              strokeWidth={isSelected ? 2.5 : 1.5}
              hitStrokeWidth={HIT_WIDTH}
              dash={DASH}
              cornerRadius={CORNER_RADIUS}
            />
            <StructureText
              name="boundary-title"
              text={boundary.title}
              at={titleAnchor}
              fontStack={map.fontStack}
              colors={{
                text: map.theme.levels.sub.textColor,
                background: map.theme.background,
                border: color,
              }}
            />
          </Group>
        );
      })}
    </>
  );
});
