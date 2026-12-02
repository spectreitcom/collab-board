import type { CanvasElement } from '@board/contracts';
import {
  boundingRect,
  type Point,
  type Rect,
  unionRects,
  visibleWorldRect,
} from '@board/canvas-engine';
import { type PointerEvent as ReactPointerEvent, useEffect, useRef } from 'react';

import { currentColor, toBox } from '../../model/element-model';
import { useCanvasStore, useViewportStore } from '../../stores';

const WIDTH = 200;
const HEIGHT = 136;
const PADDING = 8;

interface Projection {
  scale: number;
  offset: Point;
}

/** World area shown by the minimap: the content and the current view, so the view is always on the map. */
function mapArea(elements: readonly CanvasElement[], view: Rect): Rect {
  return unionRects([view, ...elements.map((e) => boundingRect(toBox(e)))]) ?? view;
}

function projection(area: Rect): Projection {
  const scale = Math.min(
    (WIDTH - PADDING * 2) / Math.max(area.width, 1),
    (HEIGHT - PADDING * 2) / Math.max(area.height, 1),
  );
  return {
    scale,
    offset: {
      x: (WIDTH - area.width * scale) / 2 - area.x * scale,
      y: (HEIGHT - area.height * scale) / 2 - area.y * scale,
    },
  };
}

function draw(context: CanvasRenderingContext2D, dark: boolean): Projection {
  const { elements, order } = useCanvasStore.getState();
  const { viewport, screen } = useViewportStore.getState();
  const view = visibleWorldRect(viewport, screen);
  const visible = order.map((id) => elements[id]!).filter((e) => e.visible && e.type !== 'GROUP');
  const p = projection(mapArea(visible, view));
  const ratio = window.devicePixelRatio || 1;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, WIDTH, HEIGHT);
  const toMap = (r: Rect) => ({
    x: r.x * p.scale + p.offset.x,
    y: r.y * p.scale + p.offset.y,
    w: Math.max(1, r.width * p.scale),
    h: Math.max(1, r.height * p.scale),
  });
  for (const element of visible) {
    const r = toMap(boundingRect(toBox(element)));
    if (element.type === 'FRAME') {
      context.fillStyle = dark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(255, 255, 255, 0.9)';
      context.strokeStyle = dark ? 'rgba(148, 163, 184, 0.5)' : 'rgba(100, 116, 139, 0.55)';
      context.lineWidth = 1;
      context.fillRect(r.x, r.y, r.w, r.h);
      context.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
      continue;
    }
    const color = currentColor(element);
    context.fillStyle =
      color && color !== 'transparent' && !color.startsWith('#fff') ? color : '#94a3b8';
    context.fillRect(r.x, r.y, r.w, r.h);
  }
  const v = toMap(view);
  context.fillStyle = 'rgba(37, 99, 235, 0.08)';
  context.strokeStyle = '#2563eb';
  context.lineWidth = 1.5;
  context.fillRect(v.x, v.y, v.w, v.h);
  context.strokeRect(v.x, v.y, v.w, v.h);
  return p;
}

/**
 * Minimap (spec 23, 26): an overview of the board with the visible area. Click or drag on it to move the view there.
 * Redrawn at most once per frame when the board or the view changes.
 */
export function Minimap() {
  const ref = useRef<HTMLCanvasElement>(null);
  const current = useRef<Projection | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = WIDTH * ratio;
    canvas.height = HEIGHT * ratio;
    const dark = () => document.documentElement.classList.contains('dark');
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        current.current = draw(context, dark());
      });
    };
    schedule();
    const stopCanvas = useCanvasStore.subscribe(schedule);
    const stopViewport = useViewportStore.subscribe(schedule);
    return () => {
      stopCanvas();
      stopViewport();
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  const centreAt = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const p = current.current;
    if (!p) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const world = {
      x: (event.clientX - bounds.left - p.offset.x) / p.scale,
      y: (event.clientY - bounds.top - p.offset.y) / p.scale,
    };
    const store = useViewportStore.getState();
    const { zoom } = store.viewport;
    store.setViewport({
      zoom,
      x: store.screen.width / 2 - world.x * zoom,
      y: store.screen.height / 2 - world.y * zoom,
    });
  };

  return (
    <canvas
      ref={ref}
      data-testid="minimap"
      aria-label="Minimap — click to move the view"
      role="img"
      className="block cursor-pointer touch-none rounded-lg"
      style={{ width: WIDTH, height: HEIGHT }}
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        centreAt(event);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) centreAt(event);
      }}
    />
  );
}
