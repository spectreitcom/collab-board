import { ELEMENT_MIN_SIZE } from '@board/contracts';
import {
  applyScale,
  constrainTransformBox,
  normalizeRotation,
  rectFromPoints,
} from '@board/canvas-engine';
import type Konva from 'konva';
import { memo, useEffect, useRef } from 'react';
import { Layer, Rect, Transformer } from 'react-konva';

import { updateElements } from '../../model/editor-commands';
import {
  type ElementPatch,
  IDLE,
  useCanvasStore,
  useSelectionStore,
  useToolStore,
  useViewportStore,
} from '../../stores';

const ACCENT = '#2563eb';
const ROTATION_SNAPS = [0, 45, 90, 135, 180, 225, 270, 315];

/** Transformer for the editable part of the selection, plus the marquee and drawing previews. */
export const SelectionLayer = memo(function SelectionLayer() {
  return (
    <Layer>
      <SelectionTransformer />
      <InteractionOverlay />
    </Layer>
  );
});

function SelectionTransformer() {
  const ref = useRef<Konva.Transformer>(null);
  const canEdit = useCanvasStore((s) => s.session?.canEdit ?? false);
  const selectedIds = useSelectionStore((s) => s.selectedIds);
  const editing = useToolStore((s) => s.interaction.mode === 'EDITING_TEXT');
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

  useEffect(() => {
    const transformer = ref.current;
    const stage = transformer?.getStage();
    if (!transformer || !stage) return;
    const { elements } = useCanvasStore.getState();
    const nodes = editing
      ? []
      : selectedIds
          .filter((id) => elements[id] && !elements[id].locked && elements[id].visible)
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
      keepRatio={false}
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
          patches[element.id] = box;
        }
        updateElements(patches);
        useToolStore.getState().setInteraction(IDLE);
      }}
    />
  );
}

function InteractionOverlay() {
  const interaction = useToolStore((s) => s.interaction);
  const zoom = useViewportStore((s) => s.viewport.zoom);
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
