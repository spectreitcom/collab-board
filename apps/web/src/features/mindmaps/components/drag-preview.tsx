import { Line, Rect as KonvaRect, Text } from 'react-konva';

import type { MapGesture } from '../hooks/use-map-pointer';
import { cornerRadiusOf, MAP_COLORS } from '../model/topic-theme';
import type { MapLayout } from '../model/use-layout';

/** Text of the drop indicator when a topic would detach into a floating topic (spec MM3). */
export const DETACH_LABEL = 'Detach as floating topic';
const LABEL_SIZE = 12;

/**
 * Previews of the gesture in progress (not interactive): the drop indicator and the ghost of a dragged topic — with
 * `Detach as floating topic` under it when it would detach — and the Shift + drag selection rectangle.
 */
export function DragPreview({
  map,
  gesture,
  zoom,
}: {
  map: MapLayout;
  gesture: MapGesture;
  zoom: number;
}) {
  const drag = gesture.drag;
  const dragBox = drag ? map.layout.boxes.get(drag.id) : undefined;
  const dragStyle = drag ? map.styles.get(drag.id) : undefined;
  const indicator = drag?.drop?.indicator;
  return (
    <>
      {indicator?.kind === 'child' ? (
        <KonvaRect
          x={indicator.rect.x - 5}
          y={indicator.rect.y - 5}
          width={indicator.rect.width + 10}
          height={indicator.rect.height + 10}
          stroke={MAP_COLORS.dropTarget}
          strokeWidth={2}
          dash={[6, 4]}
          cornerRadius={10}
        />
      ) : null}
      {indicator?.kind === 'line' ? (
        <Line
          points={[...indicator.points]}
          stroke={MAP_COLORS.dropTarget}
          strokeWidth={3}
          lineCap="round"
        />
      ) : null}
      {drag && dragBox ? (
        <KonvaRect
          x={drag.origin.x}
          y={drag.origin.y}
          width={dragBox.width}
          height={dragBox.height}
          fill={dragStyle?.fill ?? '#ffffff'}
          stroke={drag.free ? MAP_COLORS.dropTarget : MAP_COLORS.selection}
          strokeWidth={1.5}
          {...(drag.free ? { dash: [6, 4] } : {})}
          cornerRadius={dragStyle ? cornerRadiusOf(dragStyle, dragBox.height) : 0}
          opacity={0.7}
        />
      ) : null}
      {drag && dragBox && drag.free?.kind === 'detach' ? (
        <Text
          name="drop-label"
          x={drag.origin.x}
          y={drag.origin.y + dragBox.height + 6 / zoom}
          text={DETACH_LABEL}
          fontSize={LABEL_SIZE / zoom}
          fill={MAP_COLORS.dropTarget}
        />
      ) : null}
      {gesture.selectionBox ? (
        <KonvaRect
          {...gesture.selectionBox}
          fill="rgba(37, 99, 235, 0.08)"
          stroke={MAP_COLORS.selection}
          strokeWidth={1}
          dash={[4, 3]}
        />
      ) : null}
    </>
  );
}
