import type { Rect } from '@board/canvas-engine';
import type { MindMapTopic } from '@board/contracts';
import type Konva from 'konva';
import { useEffect, useRef } from 'react';
import { Layer, Rect as KonvaRect, Stage } from 'react-konva';

import { BoundaryLayer } from '../components/boundary-layer';
import { BranchLine } from '../components/map-view';
import { RelationshipLayer } from '../components/relationship-layer';
import { SummaryLayer } from '../components/summary-layer';
import { MissingTopicImagesContext } from '../components/missing-topic-images';
import { TopicNode } from '../components/topic-node';
import type { MapLayout } from '../model/use-layout';

const noop = () => undefined;

/**
 * Off-screen stage with the map (or branch) `map` drawn by the editor's own layer and topic components, framed to
 * `bounds`: boundaries, branch lines, summary brackets, relationships and topic boxes on the theme background — without
 * selection highlights, handles, previews or editors. Images in `missingImages` get the missing-image placeholder.
 *
 * The stage itself is 1 × 1 so no screen-sized layer canvases are allocated for a huge map: `stage.toBlob` must be
 * given `x: 0, y: 0` and the bounds' `width` / `height` (the content is shifted so the bounds start at the origin).
 */
export function MindMapExportScene({
  map,
  topics,
  bounds,
  transparent,
  missingImages,
  onReady,
}: {
  map: MapLayout;
  topics: Readonly<Record<string, MindMapTopic>>;
  bounds: Rect;
  transparent: boolean;
  missingImages: ReadonlySet<string>;
  onReady: (stage: Konva.Stage) => void;
}) {
  const stageRef = useRef<Konva.Stage>(null);
  useEffect(() => {
    if (stageRef.current) onReady(stageRef.current);
  }, [onReady]);
  return (
    <Stage ref={stageRef} width={1} height={1} x={-bounds.x} y={-bounds.y} listening={false}>
      <Layer>
        {transparent ? null : (
          <KonvaRect name="export-background" {...bounds} fill={map.theme.background} />
        )}
        <MissingTopicImagesContext.Provider value={missingImages}>
          <BoundaryLayer map={map} view={bounds} highlightSelection={false} />
          {map.layout.connectors.map((connector) => (
            <BranchLine key={connector.to} map={map} connector={connector} />
          ))}
          <SummaryLayer map={map} view={bounds} />
          <RelationshipLayer map={map} view={bounds} highlightSelection={false} />
          {[...map.layout.boxes].map(([id, box]) => {
            const topic = topics[id];
            const style = map.styles.get(id);
            const content = map.contents.get(id);
            if (!topic || !style || !content) return null;
            return (
              <TopicNode
                key={id}
                id={id}
                x={box.x}
                y={box.y}
                width={box.width}
                height={box.height}
                side={box.side}
                treeIndent={map.layoutOptions.levelGap.TREE}
                topic={topic}
                style={style}
                content={content}
                selected={false}
                dimmed={false}
                hiddenCount={map.hidden.get(id) ?? 0}
                canEdit={false}
                foldable={false}
                onToggleFold={noop}
                onAddChild={noop}
                onOpenNote={noop}
                onOpenLink={noop}
              />
            );
          })}
        </MissingTopicImagesContext.Provider>
      </Layer>
    </Stage>
  );
}
