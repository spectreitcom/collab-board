import {
  type CanvasElement,
  COORDINATE_LIMIT,
  ELEMENT_MAX_SIZE,
  ELEMENT_MIN_SIZE,
  type EditableElementType,
  type FontFamily,
  type ShapeProperties,
  type StickyNoteProperties,
  type TextProperties,
} from '@board/contracts';
import { type Box, type HitShape, normalizeRotation, type Rect } from '@board/canvas-engine';

export interface ElementContext {
  boardId: string;
  userId: string;
  orderKey: string;
  now: Date;
  id?: string;
}

export const DEFAULT_SIZE: Record<EditableElementType, { width: number; height: number }> = {
  STICKY_NOTE: { width: 200, height: 200 },
  TEXT: { width: 240, height: 48 },
  RECTANGLE: { width: 160, height: 120 },
  ELLIPSE: { width: 160, height: 120 },
  DIAMOND: { width: 160, height: 120 },
  TRIANGLE: { width: 160, height: 140 },
};

export const STICKY_COLORS = [
  '#fde68a',
  '#fed7aa',
  '#fbcfe8',
  '#bbf7d0',
  '#bfdbfe',
  '#ddd6fe',
  '#e5e7eb',
] as const;
export const SHAPE_FILLS = ['transparent', '#ffffff', ...STICKY_COLORS.slice(0, 6)] as const;
export const TEXT_COLORS = ['#111827', '#dc2626', '#2563eb', '#16a34a', '#9333ea'] as const;

export const FONT_STACKS: Record<FontFamily, string> = {
  SANS: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
  SERIF: 'ui-serif, Georgia, "Times New Roman", serif',
  MONO: 'ui-monospace, Menlo, Consolas, monospace',
};

/** Inner text padding (world units), shared by the canvas renderer and the HTML text editor. */
export const TEXT_PADDING: Record<EditableElementType, number> = {
  STICKY_NOTE: 12,
  TEXT: 4,
  RECTANGLE: 8,
  ELLIPSE: 8,
  DIAMOND: 8,
  TRIANGLE: 8,
};

export const ELEMENT_LABEL: Record<EditableElementType, string> = {
  STICKY_NOTE: 'Sticky note',
  TEXT: 'Text',
  RECTANGLE: 'Rectangle',
  ELLIPSE: 'Ellipse',
  DIAMOND: 'Diamond',
  TRIANGLE: 'Triangle',
};

const STICKY_DEFAULTS: StickyNoteProperties = {
  text: '',
  backgroundColor: STICKY_COLORS[0],
  textColor: '#1f2937',
  fontFamily: 'SANS',
  fontSize: 20,
  textAlign: 'center',
  verticalAlign: 'middle',
};

const TEXT_DEFAULTS: TextProperties = {
  text: '',
  color: '#111827',
  fontFamily: 'SANS',
  fontSize: 24,
  textAlign: 'left',
};

const SHAPE_DEFAULTS: ShapeProperties = {
  fillColor: '#bfdbfe',
  strokeColor: '#1e3a8a',
  strokeWidth: 2,
  borderRadius: 0,
  borderStyle: 'solid',
  text: '',
  textColor: '#111827',
  fontSize: 18,
  textAlign: 'center',
};

/** A new element of `type` occupying `rect` (world coordinates), with the type's defaults. */
export function createElement(
  type: EditableElementType,
  rect: Rect,
  context: ElementContext,
): CanvasElement {
  const timestamp = context.now.toISOString();
  const box = normalizeBox(type, { ...rect, rotation: 0 });
  const base = {
    id: context.id ?? crypto.randomUUID(),
    boardId: context.boardId,
    ...box,
    orderKey: context.orderKey,
    opacity: 1,
    locked: false,
    visible: true,
    parentId: null,
    version: 1,
    createdBy: context.userId,
    updatedBy: context.userId,
    createdAt: timestamp,
    updatedAt: timestamp,
    deletedAt: null,
  };
  switch (type) {
    case 'STICKY_NOTE':
      return { ...base, type, properties: { ...STICKY_DEFAULTS } };
    case 'TEXT':
      return { ...base, type, properties: { ...TEXT_DEFAULTS } };
    case 'RECTANGLE':
      return { ...base, type, properties: { ...SHAPE_DEFAULTS, borderRadius: 8 } };
    case 'ELLIPSE':
    case 'DIAMOND':
    case 'TRIANGLE':
      return { ...base, type, properties: { ...SHAPE_DEFAULTS } };
  }
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** Keeps geometry inside the contract's limits: finite, clamped coordinates, type minimum sizes, [0, 360) rotation. */
export function normalizeBox(type: EditableElementType, box: Box): Box {
  const min = ELEMENT_MIN_SIZE[type];
  const finite = (value: number, fallback: number) => (Number.isFinite(value) ? value : fallback);
  return {
    x: clamp(finite(box.x, 0), -COORDINATE_LIMIT, COORDINATE_LIMIT),
    y: clamp(finite(box.y, 0), -COORDINATE_LIMIT, COORDINATE_LIMIT),
    width: clamp(finite(box.width, min.width), min.width, ELEMENT_MAX_SIZE),
    height: clamp(finite(box.height, min.height), min.height, ELEMENT_MAX_SIZE),
    rotation: normalizeRotation(finite(box.rotation, 0)),
  };
}

export function toBox(element: CanvasElement): Box {
  return {
    x: element.x,
    y: element.y,
    width: element.width,
    height: element.height,
    rotation: element.rotation,
  };
}

export function hitShapeOf(type: EditableElementType): HitShape {
  switch (type) {
    case 'ELLIPSE':
      return 'ellipse';
    case 'DIAMOND':
      return 'diamond';
    case 'TRIANGLE':
      return 'triangle';
    case 'STICKY_NOTE':
    case 'TEXT':
    case 'RECTANGLE':
      return 'rect';
  }
}

/** Text shown in the accessible element list and used for tests. */
export function describeElement(element: CanvasElement): string {
  const text = element.properties.text.trim();
  const label = ELEMENT_LABEL[element.type];
  return text ? `${label}: ${text}` : label;
}

/** The property a colour swatch changes for this element. */
export function colorPropertyOf(element: CanvasElement): 'backgroundColor' | 'fillColor' | 'color' {
  switch (element.type) {
    case 'STICKY_NOTE':
      return 'backgroundColor';
    case 'TEXT':
      return 'color';
    case 'RECTANGLE':
    case 'ELLIPSE':
    case 'DIAMOND':
    case 'TRIANGLE':
      return 'fillColor';
  }
}

export function currentColor(element: CanvasElement): string {
  switch (element.type) {
    case 'STICKY_NOTE':
      return element.properties.backgroundColor;
    case 'TEXT':
      return element.properties.color;
    case 'RECTANGLE':
    case 'ELLIPSE':
    case 'DIAMOND':
    case 'TRIANGLE':
      return element.properties.fillColor;
  }
}
