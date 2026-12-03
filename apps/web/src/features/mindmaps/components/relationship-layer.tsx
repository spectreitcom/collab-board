import { type Rect, rectsIntersect } from '@board/canvas-engine';
import { LINE_WIDTH_SCALE } from '@board/mindmap-engine';
import { memo } from 'react';
import { Arrow, Group } from 'react-konva';

import type { HandleDrag } from '../hooks/use-map-pointer';
import { pointsBounds } from '../model/branch-line';
import { withHandleAt } from '../model/relationship-controls';
import { MAP_COLORS } from '../model/topic-theme';
import type { MapLayout } from '../model/use-layout';
import { useMindMapStore } from '../stores/mindmap-store';
import { StructureText } from './structure-text';

/** Curve width at the `NORMAL` line width setting (scaled with the map's `lineWidth`, like branch lines). */
const LINE_WIDTH = 2;
/** Extra width of the selected curve. */
const SELECTED_EXTRA_WIDTH = 1;
/** Dash of a relationship whose end is hidden by folding (drawn to the nearest visible ancestor). */
const HIDDEN_END_DASH = [8, 6];
const POINTER_SIZE = 10;
/** Width of the invisible band around the curve that takes clicks. */
const HIT_WIDTH = 12;

/**
 * Relationship curves of the layout (spec MM3): a cubic Bézier in the theme accent with the configured arrowheads and
 * the label at its middle; dashed when an end is hidden by folding. Curves outside `view` are culled. A click on the
 * curve or its label selects it (`name="relationship"`, read by the map pointer); the selected one is highlighted.
 * Drawn inside the topics layer, before the topics: above the branch lines, below the topic boxes. While a control
 * handle is dragged (`preview`), its curve follows the handle.
 */
export const RelationshipLayer = memo(function RelationshipLayer({
  map,
  view,
  preview = null,
  highlightSelection = true,
}: {
  map: MapLayout;
  view: Rect;
  preview?: HandleDrag | null;
  /** False: the selected relationship is drawn like the others (exports). */
  highlightSelection?: boolean;
}) {
  const relationships = useMindMapStore((s) => s.relationships);
  const storeSelected = useMindMapStore((s) =>
    s.structureSelection?.kind === 'relationships' ? s.structureSelection.id : null,
  );
  const selected = highlightSelection ? storeSelected : null;
  const textColor = map.theme.levels.sub.textColor;
  const width = LINE_WIDTH * LINE_WIDTH_SCALE[map.appearance.lineWidth];
  return (
    <>
      {map.layout.relationships.map((laidOut) => {
        const curve =
          preview?.id === laidOut.id
            ? withHandleAt(laidOut, preview.index, preview.point)
            : laidOut;
        const relationship = relationships[curve.id];
        if (!relationship || !rectsIntersect(pointsBounds(curve.points), view)) return null;
        const isSelected = selected === curve.id;
        const color = isSelected ? MAP_COLORS.selection : map.theme.accent;
        return (
          <Group key={curve.id} id={curve.id} name="relationship">
            <Arrow
              name="relationship-line"
              points={curve.points}
              bezier
              stroke={color}
              fill={color}
              strokeWidth={isSelected ? width + SELECTED_EXTRA_WIDTH : width}
              hitStrokeWidth={HIT_WIDTH}
              lineCap="round"
              {...(curve.dashed ? { dash: HIDDEN_END_DASH } : {})}
              pointerAtBeginning={relationship.startArrow === 'ARROW'}
              pointerAtEnding={relationship.endArrow === 'ARROW'}
              pointerLength={POINTER_SIZE}
              pointerWidth={POINTER_SIZE}
            />
            <StructureText
              name="relationship-label"
              text={relationship.label}
              at={curve.labelAt}
              fontStack={map.fontStack}
              colors={{ text: textColor, background: map.theme.background, border: color }}
            />
          </Group>
        );
      })}
    </>
  );
});
