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
  type Rect,
  trimPolyline,
} from '@board/canvas-engine';
import {
  type CanvasElement,
  CONNECTOR_LABEL_SLOTS,
  type ConnectorElement,
  connectorLabel,
} from '@board/contracts';
import type Konva from 'konva';

import { connectorGeometry } from '../../model/connectors';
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

function dashOf(style: ConnectorElement['properties']['strokeStyle'], width: number) {
  if (style === 'dashed') return [width * 4, width * 2.5];
  if (style === 'dotted') return [0.1, width * 2.5];
  return undefined;
}

export function connectorDrawStyle(connector: ConnectorElement): ConnectorDrawStyle {
  const p = connector.properties;
  const [start, middle, end] = CONNECTOR_LABEL_SLOTS.map((slot) => connectorLabel(p, slot));
  return {
    strokeColor: p.strokeColor,
    strokeWidth: p.strokeWidth,
    dash: dashOf(p.strokeStyle, p.strokeWidth),
    startArrowhead: p.startArrowhead,
    endArrowhead: p.endArrowhead,
    labels: { start: start!, middle: middle!, end: end! },
  };
}

/** Label boxes of a connector placed among `elements` (approximate text widths; for export bounds). */
export function connectorLabelRects(
  connector: ConnectorElement,
  elements: Readonly<Record<string, CanvasElement>>,
): Rect[] {
  const style = connectorDrawStyle(connector);
  const { route } = connectorGeometry(connector, elements);
  return labelBoxes(connectorScene(route, style), style.strokeWidth, approximateMeasure).map(
    (box) => box.rect,
  );
}

/** Label slot whose box contains `point`, if any. */
export function labelSlotAt(
  route: ConnectorRoute,
  style: ConnectorDrawStyle,
  point: Point,
): LabelSlot | null {
  const boxes = labelBoxes(connectorScene(route, style), style.strokeWidth, approximateMeasure);
  const hit = boxes.find(
    ({ rect }) =>
      point.x >= rect.x &&
      point.x <= rect.x + rect.width &&
      point.y >= rect.y &&
      point.y <= rect.y + rect.height,
  );
  return hit?.label.slot ?? null;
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

/** Width of `text` at `fontSize` in the label font. */
export type MeasureText = (text: string, fontSize: number) => number;

/** Rough measure for when no canvas is available (export bounds): generous average glyph width. */
export const approximateMeasure: MeasureText = (text, fontSize) => text.length * fontSize * 0.6;

export function labelFont(strokeWidth: number): string {
  return `${labelFontSize(strokeWidth)}px ${FONT_STACKS.SANS}`;
}

/** Background boxes of the labels (world coordinates): drawn behind the text, hit-testable, part of export bounds. */
export function labelBoxes(
  scene: ConnectorScene,
  strokeWidth: number,
  measure: MeasureText,
): { label: ConnectorScene['labels'][number]; lines: string[]; rect: Rect }[] {
  const fontSize = labelFontSize(strokeWidth);
  const lineHeight = fontSize * LABEL_LINE_HEIGHT;
  return scene.labels.map((label) => {
    const lines = label.text.split('\n');
    const width = Math.max(...lines.map((line) => measure(line, fontSize)));
    const height = lines.length * lineHeight;
    return {
      label,
      lines,
      rect: {
        x: label.at.x - width / 2 - LABEL_PADDING,
        y: label.at.y - height / 2 - LABEL_PADDING,
        width: width + LABEL_PADDING * 2,
        height: height + LABEL_PADDING * 2,
      },
    };
  });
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

  const lineHeight = labelFontSize(style.strokeWidth) * LABEL_LINE_HEIGHT;
  ctx.font = labelFont(style.strokeWidth);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const { label, lines, rect } of labelBoxes(
    scene,
    style.strokeWidth,
    (text) => ctx.measureText(text).width,
  )) {
    ctx.fillStyle = LABEL_BACKGROUND;
    ctx.beginPath();
    ctx.roundRect(rect.x, rect.y, rect.width, rect.height, 3);
    ctx.fill();
    ctx.fillStyle = style.strokeColor;
    lines.forEach((line, i) => {
      ctx.fillText(line, label.at.x, rect.y + LABEL_PADDING + lineHeight * (i + 0.5));
    });
  }
}
