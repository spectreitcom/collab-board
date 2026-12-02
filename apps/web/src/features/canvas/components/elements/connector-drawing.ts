import {
  type ArrowheadKind,
  arrowheadGeometry,
  type ConnectorRoute,
  flattenRoute,
  type HeadPrimitive,
  type LabelSlot,
  labelPosition,
  outwardDirection,
  type Point,
  trimPolyline,
} from '@board/canvas-engine';
import type Konva from 'konva';

import { FONT_STACKS } from '../../model/element-model';

/** Board colour behind labels and inside hollow heads (the canvas is white). */
export const LABEL_BACKGROUND = '#ffffff';
const LABEL_PADDING = 3;
const LABEL_LINE_HEIGHT = 1.25;

export interface ConnectorDrawStyle {
  strokeColor: string;
  strokeWidth: number;
  dash: number[] | undefined;
  startArrowhead: ArrowheadKind;
  endArrowhead: ArrowheadKind;
  labels: Record<LabelSlot, string>;
}

export interface ConnectorScene {
  line: Point[];
  heads: HeadPrimitive[];
  labels: { slot: LabelSlot; text: string; at: Point }[];
}

export function labelFontSize(strokeWidth: number): number {
  return 12 + strokeWidth;
}

/** What to draw for a connector: the line (shortened under filled heads), both heads and the non-empty labels. */
export function connectorScene(route: ConnectorRoute, style: ConnectorDrawStyle): ConnectorScene {
  const points = flattenRoute(route);
  const start = points[0] ?? { x: 0, y: 0 };
  const end = points[points.length - 1] ?? start;
  const startHead = arrowheadGeometry(
    style.startArrowhead,
    start,
    outwardDirection(points, 'start'),
    style.strokeWidth,
  );
  const endHead = arrowheadGeometry(
    style.endArrowhead,
    end,
    outwardDirection(points, 'end'),
    style.strokeWidth,
  );
  const labels = (['start', 'middle', 'end'] as const)
    .filter((slot) => style.labels[slot].trim() !== '')
    .map((slot) => ({ slot, text: style.labels[slot], at: labelPosition(points, slot) }));
  return {
    line: trimPolyline(points, startHead.inset, endHead.inset),
    heads: [...startHead.primitives, ...endHead.primitives],
    labels,
  };
}

function fillOf(fill: HeadPrimitive['fill'], style: ConnectorDrawStyle): string | null {
  if (fill === 'stroke') return style.strokeColor;
  if (fill === 'background') return LABEL_BACKGROUND;
  return null;
}

/** Draws a connector scene on a Konva context (used by the connector shape's scene function). */
export function drawConnector(
  ctx: Konva.Context,
  scene: ConnectorScene,
  style: ConnectorDrawStyle,
): void {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = style.strokeWidth;
  ctx.strokeStyle = style.strokeColor;

  ctx.setLineDash(style.dash ?? []);
  ctx.beginPath();
  scene.line.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.stroke();
  ctx.setLineDash([]);

  for (const head of scene.heads) {
    ctx.beginPath();
    if (head.kind === 'circle') {
      ctx.arc(head.center.x, head.center.y, head.radius, 0, Math.PI * 2);
    } else {
      head.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      if (head.closed) ctx.closePath();
    }
    const fill = fillOf(head.fill, style);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    ctx.stroke();
  }

  const fontSize = labelFontSize(style.strokeWidth);
  const lineHeight = fontSize * LABEL_LINE_HEIGHT;
  ctx.font = `${fontSize}px ${FONT_STACKS.SANS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const label of scene.labels) {
    const lines = label.text.split('\n');
    const width = Math.max(...lines.map((line) => ctx.measureText(line).width));
    const height = lines.length * lineHeight;
    const left = label.at.x - width / 2 - LABEL_PADDING;
    const top = label.at.y - height / 2 - LABEL_PADDING;
    ctx.fillStyle = LABEL_BACKGROUND;
    ctx.beginPath();
    ctx.roundRect(left, top, width + LABEL_PADDING * 2, height + LABEL_PADDING * 2, 3);
    ctx.fill();
    ctx.fillStyle = style.strokeColor;
    lines.forEach((line, i) => {
      ctx.fillText(line, label.at.x, top + LABEL_PADDING + lineHeight * (i + 0.5));
    });
  }
}
