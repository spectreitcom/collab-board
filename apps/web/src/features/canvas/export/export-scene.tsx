import type { Rect } from '@board/canvas-engine';
import type Konva from 'konva';
import { useEffect, useRef } from 'react';
import { Layer, Rect as KonvaRect, Stage } from 'react-konva';

import { ConnectorNode } from '../components/elements/connector-node';
import { FrameTitle } from '../components/elements/element-body';
import { RenderZoomContext } from '../components/elements/render-zoom';
import { ElementNode } from '../components/elements/element-node';
import { useCanvasStore } from '../stores';

const BACKGROUND = '#ffffff';

/** Off-screen stage with the given elements (same element components as the editor), framed to `bounds`. */
export function ExportScene({
  ids,
  bounds,
  transparent,
  onReady,
}: {
  ids: readonly string[];
  bounds: Rect;
  transparent: boolean;
  onReady: (stage: Konva.Stage) => void;
}) {
  const stageRef = useRef<Konva.Stage>(null);
  const elements = useCanvasStore.getState().elements;
  useEffect(() => {
    if (stageRef.current) onReady(stageRef.current);
  }, [onReady]);
  return (
    <Stage
      ref={stageRef}
      width={bounds.width}
      height={bounds.height}
      x={-bounds.x}
      y={-bounds.y}
      listening={false}
    >
      <Layer>
        {transparent ? null : (
          <KonvaRect
            x={bounds.x}
            y={bounds.y}
            width={bounds.width}
            height={bounds.height}
            fill={BACKGROUND}
          />
        )}
        <RenderZoomContext.Provider value={1}>
          {ids.map((id) =>
            elements[id]?.type === 'CONNECTOR' ? (
              <ConnectorNode key={id} id={id} />
            ) : (
              <ElementNode key={id} id={id} />
            ),
          )}
          {ids.map((id) =>
            elements[id]?.type === 'FRAME' ? <FrameTitle key={`title-${id}`} id={id} /> : null,
          )}
        </RenderZoomContext.Provider>
      </Layer>
    </Stage>
  );
}
