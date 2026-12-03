import { type Rect, rectsIntersect } from '@board/canvas-engine';
import { memo } from 'react';
import { Line } from 'react-konva';

import { pointsBounds } from '../model/branch-line';
import type { MapLayout } from '../model/use-layout';

/**
 * Summary brackets of the layout (spec MM3): the bracket along the summarised members, its tip pointing at the summary
 * topic, in the branch line colour and width of the summary topic (theme, branch colouring and line overrides apply).
 * Brackets outside `view` are culled. Drawn with the branch lines; not interactive (the summary topic is).
 */
export const SummaryLayer = memo(function SummaryLayer({
  map,
  view,
}: {
  map: MapLayout;
  view: Rect;
}) {
  return (
    <>
      {map.layout.summaries.map(({ id, bracket }) => {
        if (!rectsIntersect(pointsBounds(bracket), view)) return null;
        const topicId = map.tree.ranges.get(id)?.topicId;
        const style = topicId ? map.styles.get(topicId) : undefined;
        return (
          <Line
            key={id}
            name="summary-bracket"
            points={bracket}
            stroke={style?.lineColor ?? map.theme.accent}
            strokeWidth={style?.lineWidth ?? 1.5}
            lineJoin="round"
            lineCap="round"
          />
        );
      })}
    </>
  );
});
