import { Circle, Line } from 'react-konva';

import type { HandleDrag } from '../hooks/use-map-pointer';
import { handlePoints, type HandleIndex, withHandleAt } from '../model/relationship-controls';
import { MAP_COLORS } from '../model/topic-theme';
import type { MapLayout } from '../model/use-layout';
import { useMindMapStore } from '../stores/mindmap-store';

const RADIUS = 6;
const HIT_WIDTH = 10;

/**
 * The two control handles of the selected relationship (spec MM3), each with a guide line to its end of the curve;
 * dragging one reshapes the curve (`useMapPointer` reads `relationshipId` / `handleIndex`). Only on editable maps.
 * Sizes stay the same on screen at any zoom.
 */
export function RelationshipHandles({
  map,
  zoom,
  preview,
}: {
  map: MapLayout;
  zoom: number;
  preview: HandleDrag | null;
}) {
  const selected = useMindMapStore((s) =>
    s.structureSelection?.kind === 'relationships' ? s.structureSelection.id : null,
  );
  const canEdit = useMindMapStore((s) => s.session?.canEdit ?? false);
  const laidOut = selected ? map.layout.relationships.find((r) => r.id === selected) : undefined;
  if (!canEdit || !laidOut) return null;
  const curve =
    preview?.id === laidOut.id ? withHandleAt(laidOut, preview.index, preview.point) : laidOut;
  const ends = [
    { x: curve.points[0]!, y: curve.points[1]! },
    { x: curve.points[6]!, y: curve.points[7]! },
  ];
  return (
    <>
      {handlePoints(curve.points).map((point, index) => (
        <Line
          key={`guide-${index}`}
          points={[ends[index]!.x, ends[index]!.y, point.x, point.y]}
          stroke={MAP_COLORS.selection}
          strokeWidth={1 / zoom}
          dash={[4 / zoom, 3 / zoom]}
          listening={false}
        />
      ))}
      {handlePoints(curve.points).map((point, index) => (
        <Circle
          key={`handle-${index}`}
          name="relationship-handle"
          relationshipId={curve.id}
          handleIndex={index as HandleIndex}
          x={point.x}
          y={point.y}
          radius={RADIUS / zoom}
          fill="#ffffff"
          stroke={MAP_COLORS.selection}
          strokeWidth={2 / zoom}
          hitStrokeWidth={HIT_WIDTH / zoom}
        />
      ))}
    </>
  );
}
