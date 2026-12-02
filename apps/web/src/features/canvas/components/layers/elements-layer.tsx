import type { CanvasElement } from '@board/contracts';
import { cullRegion, cullTargets, type Size, type Viewport } from '@board/canvas-engine';
import { memo, useEffect, useMemo, useReducer, useRef } from 'react';
import { Layer } from 'react-konva';

import { toBox } from '../../model/element-model';
import { useCanvasStore, useSelectionStore, useViewportStore } from '../../stores';
import { ConnectorNode } from '../elements/connector-node';
import { FrameTitle } from '../elements/element-body';
import { ElementNode } from '../elements/element-node';

function visibleElementIds(
  order: readonly string[],
  elements: Readonly<Record<string, CanvasElement>>,
  selectedIds: readonly string[],
  view: { viewport: Viewport; screen: Size },
): string[] {
  const targets = order.map((id) => ({ id, box: toBox(elements[id]!) }));
  const visible = new Set(cullTargets(targets, cullRegion(view.viewport, view.screen)));
  for (const id of selectedIds) visible.add(id);
  return order.filter((id) => visible.has(id));
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

/**
 * Elements in deterministic order (order key, then id). Only elements inside the cull region are mounted, and the
 * layer re-renders on pan/zoom only when that set actually changes — never once per pointer or wheel event.
 * Selected elements are always mounted because the transformer needs their nodes.
 */
export const ElementsLayer = memo(function ElementsLayer() {
  const order = useCanvasStore((s) => s.order);
  const elements = useCanvasStore((s) => s.elements);
  const selectedIds = useSelectionStore((s) => s.selectedIds);
  const [viewVersion, viewChanged] = useReducer((n: number) => n + 1, 0);

  const visibleIds = useMemo(
    () => visibleElementIds(order, elements, selectedIds, useViewportStore.getState()),
    // `viewVersion` stands in for the viewport: it changes only when the visible set does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [order, elements, selectedIds, viewVersion],
  );

  const rendered = useRef(visibleIds);
  useEffect(() => {
    rendered.current = visibleIds;
  }, [visibleIds]);

  useEffect(
    () =>
      useViewportStore.subscribe((view) => {
        if (!sameIds(visibleElementIds(order, elements, selectedIds, view), rendered.current)) {
          viewChanged();
        }
      }),
    [order, elements, selectedIds],
  );

  return (
    <Layer>
      {visibleIds.map((id) =>
        elements[id]?.type === 'CONNECTOR' ? (
          <ConnectorNode key={id} id={id} />
        ) : (
          <ElementNode key={id} id={id} />
        ),
      )}
      {visibleIds.map((id) =>
        elements[id]?.type === 'FRAME' ? <FrameTitle key={`title-${id}`} id={id} /> : null,
      )}
    </Layer>
  );
});
