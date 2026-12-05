import { ELEMENT_MIN_SIZE } from '@board/contracts';
import {
  applyScale,
  constrainTransformBox,
  normalizeRotation,
  rectFromPoints,
} from '@board/canvas-engine';
import type Konva from 'konva';
import type { CanvasElement, ConnectorElement } from '@board/contracts';
import { pointsToFlat, resolveConnector } from '@board/canvas-engine';
import { memo, useEffect, useRef } from 'react';
import { Arrow, Circle, Layer, Line, Rect, Transformer } from 'react-konva';
import { useShallow } from 'zustand/react/shallow';

import { connectorGeometry, endOf } from '../../model/connectors';
import {
  moveConnectorEnd,
  refreshFrameMembership,
  updateElements,
} from '../../model/editor-commands';
import {
  derivedHeightOf,
  hasDerivedHeight,
  isNeverRotated,
  PEN_STYLE,
} from '../../model/element-model';
import { isEffectivelyLocked } from '../../model/hierarchy';
import {
  type ElementPatch,
  IDLE,
  useCanvasStore,
  useToolStyleStore,
  useSelectionStore,
  useSnapStore,
  useToolStore,
  useViewportStore,
} from '../../stores';
import { NextStepHandles } from './next-step-handles';

const ACCENT = '#2563eb';
const ROTATION_SNAPS = [0, 45, 90, 135, 180, 225, 270, 315];
const ALL_ANCHORS = [
  'top-left',
  'top-center',
  'top-right',
  'middle-right',
  'middle-left',
  'bottom-left',
  'bottom-center',
  'bottom-right',
];
const ENTITY_ANCHORS = ['middle-left', 'middle-right'];

/** Entities and classes: height derived from their rows, never rotated. */
function derivesHeight(element: CanvasElement | undefined): boolean {
  return element !== undefined && hasDerivedHeight(element.type);
}

/** Transformer for the editable part of the selection, plus the marquee and drawing previews. */
export const SelectionLayer = memo(function SelectionLayer() {
  return (
    <Layer>
      <SelectionTransformer />
      <ConnectorSelection />
      <NextStepHandles />
      <InteractionOverlay />
      <SnapGuides />
    </Layer>
  );
});

function SelectionTransformer() {
  const ref = useRef<Konva.Transformer>(null);
  const canEdit = useCanvasStore((s) => s.session?.canEdit ?? false);
  const selectedIds = useSelectionStore((s) => s.selectedIds);
  const editing = useToolStore(
    (s) => s.interaction.mode === 'EDITING_TEXT' || s.interaction.mode === 'EDITING_ENTITY',
  );
  // Changes whenever the selected elements' geometry or lock state changes, so the handles follow.
  const signature = useCanvasStore((s) =>
    selectedIds
      .map((id) => {
        const e = s.elements[id];
        return e
          ? `${e.x},${e.y},${e.width},${e.height},${e.rotation},${e.locked},${e.visible}`
          : '';
      })
      .join('|'),
  );
  const order = useCanvasStore((s) => s.order);
  // Images keep their aspect ratio unless Shift is held.
  const onlyImages = useCanvasStore(
    (s) => selectedIds.length > 0 && selectedIds.every((id) => s.elements[id]?.type === 'IMAGE'),
  );
  // Groups move as a whole (nested transformations come later, spec 23); frames resize but never rotate.
  const hasGroup = useCanvasStore((s) =>
    selectedIds.some((id) => s.elements[id]?.type === 'GROUP'),
  );
  const hasFrame = useCanvasStore((s) =>
    selectedIds.some((id) => s.elements[id]?.type === 'FRAME'),
  );
  // Entities, classes and lifelines never rotate; entities and classes alone resize only in width (derived height).
  const hasEntity = useCanvasStore((s) =>
    selectedIds.some((id) => {
      const element = s.elements[id];
      return element !== undefined && isNeverRotated(element.type);
    }),
  );
  const onlyEntities = useCanvasStore(
    (s) => selectedIds.length > 0 && selectedIds.every((id) => derivesHeight(s.elements[id])),
  );

  useEffect(() => {
    const transformer = ref.current;
    const stage = transformer?.getStage();
    if (!transformer || !stage) return;
    const { elements } = useCanvasStore.getState();
    const nodes = editing
      ? []
      : selectedIds
          .filter((id) => {
            const element = elements[id];
            // Connectors follow their ends; they are edited with their end handles instead.
            return (
              element &&
              !isEffectivelyLocked(elements, id) &&
              element.visible &&
              element.type !== 'CONNECTOR'
            );
          })
          .map((id) => stage.findOne(`#${id}`))
          .filter((node): node is Konva.Node => node !== undefined);
    transformer.nodes(nodes);
    transformer.forceUpdate();
    transformer.getLayer()?.batchDraw();
  }, [selectedIds, signature, order, editing]);

  if (!canEdit) return null;

  return (
    <Transformer
      ref={ref}
      name="transformer"
      keepRatio={onlyImages}
      resizeEnabled={!hasGroup}
      rotateEnabled={!hasGroup && !hasFrame && !hasEntity}
      enabledAnchors={onlyEntities ? ENTITY_ANCHORS : ALL_ANCHORS}
      shiftBehavior={onlyImages ? 'inverted' : 'default'}
      flipEnabled={false}
      ignoreStroke
      rotationSnaps={ROTATION_SNAPS}
      rotationSnapTolerance={5}
      anchorSize={9}
      anchorCornerRadius={2}
      anchorStroke={ACCENT}
      borderStroke={ACCENT}
      boundBoxFunc={(oldBox, newBox) => {
        // Boxes are in screen pixels: scale the type minimums by the zoom.
        const zoom = useViewportStore.getState().viewport.zoom;
        const { elements } = useCanvasStore.getState();
        let minWidth = 1;
        let minHeight = 1;
        for (const id of useSelectionStore.getState().selectedIds) {
          const element = elements[id];
          if (!element) continue;
          minWidth = Math.max(minWidth, ELEMENT_MIN_SIZE[element.type].width);
          minHeight = Math.max(minHeight, ELEMENT_MIN_SIZE[element.type].height);
        }
        return constrainTransformBox(oldBox, newBox, {
          width: minWidth * zoom,
          height: minHeight * zoom,
        });
      }}
      onTransformStart={() => useToolStore.getState().setInteraction({ mode: 'TRANSFORMING' })}
      onTransformEnd={() => {
        const transformer = ref.current;
        if (!transformer) return;
        const { elements } = useCanvasStore.getState();
        const patches: Record<string, ElementPatch> = {};
        for (const node of transformer.nodes()) {
          const element = elements[node.id()];
          if (!element) continue;
          const box = applyScale(
            {
              x: node.x(),
              y: node.y(),
              width: element.width,
              height: element.height,
              rotation: normalizeRotation(node.rotation()),
            },
            node.scaleX(),
            node.scaleY(),
            ELEMENT_MIN_SIZE[element.type],
          );
          node.scale({ x: 1, y: 1 });
          // A mixed selection may scale an entity or class vertically: its height is re-derived instead.
          const derived = derivedHeightOf(element.type, element.properties);
          patches[element.id] =
            derived === undefined ? box : { ...box, height: derived, rotation: 0 };
        }
        updateElements(patches);
        // A resized frame takes in the elements now inside it and lets go of the others.
        if (transformer.nodes().some((node) => elements[node.id()]?.type === 'FRAME')) {
          refreshFrameMembership();
        }
        useToolStore.getState().setInteraction(IDLE);
      }}
    />
  );
}

/** Highlight and end handles for a single selected connector; dragging an end re-attaches or frees it. */
function ConnectorSelection() {
  const canEdit = useCanvasStore((s) => s.session?.canEdit ?? false);
  const selectedIds = useSelectionStore((s) => s.selectedIds);
  const connector = useCanvasStore((s) => {
    const element = selectedIds.length === 1 ? s.elements[selectedIds[0]!] : undefined;
    return element?.type === 'CONNECTOR' ? element : null;
  });
  const zoom = useViewportStore((s) => s.viewport.zoom);
  const elements = useCanvasStore((s) => s.elements);
  if (!connector) return null;
  const p = connector.properties;
  const { route } = connectorGeometry(connector, elements);
  const handle = (end: 'source' | 'target') => {
    const point = p[end];
    return (
      <Circle
        key={end}
        name="transformer"
        x={point.x}
        y={point.y}
        radius={6 / zoom}
        fill={point.elementId ? ACCENT : '#ffffff'}
        stroke={ACCENT}
        strokeWidth={2 / zoom}
        draggable={canEdit && !isEffectivelyLocked(elements, connector.id)}
        onDragEnd={(event) => {
          moveConnectorEnd(connector.id, end, { x: event.target.x(), y: event.target.y() });
        }}
      />
    );
  };
  return (
    <>
      <Line
        points={route.points}
        bezier={route.bezier}
        stroke={ACCENT}
        strokeWidth={p.strokeWidth + 8 / zoom}
        opacity={0.25}
        lineCap="round"
        listening={false}
      />
      {canEdit ? [handle('source'), handle('target')] : null}
    </>
  );
}

function ConnectingPreview({
  connector,
  zoom,
}: {
  connector: {
    source: ConnectorElement['properties']['source'];
    current: { x: number; y: number };
    targetId: string | null;
    targetColumnId: string | null;
  };
  zoom: number;
}) {
  const elements = useCanvasStore((s) => s.elements);
  const targetElement = connector.targetId ? elements[connector.targetId] : undefined;
  const targetEnd = endOf(
    {
      elementId: targetElement ? targetElement.id : null,
      anchor: 'auto',
      ...connector.current,
      ...(connector.targetColumnId !== null ? { columnId: connector.targetColumnId } : {}),
    },
    elements,
  );
  const { start, end } = resolveConnector(endOf(connector.source, elements), targetEnd);
  const targetBox = targetEnd.box;
  // On an entity row, highlight just that row; otherwise the whole element.
  const highlight =
    targetBox && targetEnd.row
      ? {
          x: targetBox.x,
          y: targetBox.y + targetEnd.row.top,
          width: targetBox.width,
          height: targetEnd.row.height,
          rotation: 0,
        }
      : targetBox;
  return (
    <>
      {highlight ? (
        <Rect
          name={targetEnd.row ? 'connecting-row-highlight' : undefined}
          x={highlight.x}
          y={highlight.y}
          width={highlight.width}
          height={highlight.height}
          rotation={highlight.rotation}
          stroke={ACCENT}
          strokeWidth={2 / zoom}
          dash={[6 / zoom, 4 / zoom]}
          listening={false}
        />
      ) : null}
      <Arrow
        points={[start.x, start.y, end.x, end.y]}
        stroke={ACCENT}
        fill={ACCENT}
        strokeWidth={2 / zoom}
        pointerLength={10 / zoom}
        pointerWidth={10 / zoom}
        dash={[6 / zoom, 4 / zoom]}
        listening={false}
      />
    </>
  );
}

function InteractionOverlay() {
  const interaction = useToolStore((s) => s.interaction);
  const zoom = useViewportStore((s) => s.viewport.zoom);
  const styles = useToolStyleStore(useShallow((s) => ({ pen: s.pen, highlighter: s.highlighter })));
  if (interaction.mode === 'DRAWING_PATH') {
    const style = styles[interaction.tool];
    return (
      <Line
        points={pointsToFlat(interaction.points)}
        stroke={style.color}
        strokeWidth={style.width}
        opacity={PEN_STYLE[interaction.tool].opacity}
        tension={interaction.tool === 'pen' ? 0.4 : 0.2}
        lineCap="round"
        lineJoin="round"
        globalCompositeOperation={interaction.tool === 'highlighter' ? 'multiply' : 'source-over'}
        listening={false}
      />
    );
  }
  if (interaction.mode === 'CONNECTING_ELEMENTS') {
    return <ConnectingPreview connector={interaction} zoom={zoom} />;
  }
  if (interaction.mode !== 'SELECTING' && interaction.mode !== 'DRAWING') return null;
  const rect = rectFromPoints(interaction.origin, interaction.current);
  const selecting = interaction.mode === 'SELECTING';
  return (
    <Rect
      {...rect}
      listening={false}
      fill={selecting ? 'rgba(37, 99, 235, 0.08)' : 'rgba(37, 99, 235, 0.04)'}
      stroke={ACCENT}
      strokeWidth={1 / zoom}
      dash={[4 / zoom, 4 / zoom]}
    />
  );
}

/** Alignment guides while dragging (spec 23). */
function SnapGuides() {
  const guides = useSnapStore((s) => s.guides);
  const zoom = useViewportStore((s) => s.viewport.zoom);
  if (guides.length === 0) return null;
  return (
    <>
      {guides.map((guide, index) => (
        <Line
          key={index}
          name="snap-guide"
          points={
            guide.orientation === 'vertical'
              ? [guide.position, guide.from, guide.position, guide.to]
              : [guide.from, guide.position, guide.to, guide.position]
          }
          stroke="#ec4899"
          strokeWidth={1 / zoom}
          dash={[4 / zoom, 3 / zoom]}
          listening={false}
        />
      ))}
    </>
  );
}
