import {
  type CanvasElement,
  type ConnectorElement,
  type ConnectorEndpoint,
  type ConnectorRouting,
  COORDINATE_LIMIT,
  ELEMENT_MAX_SIZE,
  ELEMENT_MIN_SIZE,
  type EditableElementType,
  type ElementProperties,
  type EntityProperties,
  type FontFamily,
  type FontStyle,
  type FontWeight,
  type FrameElement,
  type LifelineProperties,
  type GroupElement,
  type FreehandTool,
  type LinkPreview,
  type ShapeElementType,
  type ShapeProperties,
  type StickyNoteProperties,
  type TextProperties,
  type TextStyle,
  type UmlClassProperties,
  VIDEO_PROVIDER_NAME,
} from '@board/contracts';
import {
  type Box,
  entityHeight,
  type HitShape,
  normalizeRotation,
  type Point,
  pointsBounds,
  parallelogramSlant,
  preparationDepth,
  pointsToFlat,
  type Rect,
  subprocessInset,
  umlClassHeight,
} from '@board/canvas-engine';

export interface ElementContext {
  boardId: string;
  userId: string;
  orderKey: string;
  now: Date;
  id?: string;
}

/** Element types with editable text. */
export type TextElementType = 'STICKY_NOTE' | 'TEXT' | ShapeElementType;
/** Element types placed as a box with default properties (sticky notes, text, shapes and entities). */
export type BoxElementType = TextElementType | 'ENTITY' | 'UML_CLASS' | 'LIFELINE';

export const DEFAULT_SIZE: Record<BoxElementType, { width: number; height: number }> = {
  STICKY_NOTE: { width: 200, height: 200 },
  TEXT: { width: 240, height: 48 },
  RECTANGLE: { width: 160, height: 120 },
  ELLIPSE: { width: 160, height: 120 },
  DIAMOND: { width: 160, height: 120 },
  TRIANGLE: { width: 160, height: 140 },
  TERMINATOR: { width: 160, height: 120 },
  PARALLELOGRAM: { width: 160, height: 120 },
  SUBPROCESS: { width: 160, height: 120 },
  PREPARATION: { width: 160, height: 120 },
  FINAL_STATE: { width: 32, height: 32 },
  INTERMEDIATE_EVENT: { width: 36, height: 36 },
  GATEWAY_EXCLUSIVE: { width: 50, height: 50 },
  GATEWAY_PARALLEL: { width: 50, height: 50 },
  GATEWAY_INCLUSIVE: { width: 50, height: 50 },
  // Entity height is derived from the font size and the column count (one column when created).
  ENTITY: { width: 240, height: entityHeight(14, 1) },
  // A class's height is derived too (empty compartments when created).
  UML_CLASS: {
    width: 240,
    height: umlClassHeight({ fontSize: 14, stereotype: false, attributes: 0, methods: 0 }),
  },
  LIFELINE: { width: 120, height: 360 },
};

/** Link cards: compact without a picture, taller with a 16:9 thumbnail. */
export const LINK_CARD = { width: 320, plainHeight: 96, mediaHeight: 268 } as const;
/** Longest side of a newly inserted image, in world units. */
export const IMAGE_INSERT_MAX_SIDE = 480;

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
export const PEN_COLORS = [
  '#111827',
  '#dc2626',
  '#2563eb',
  '#16a34a',
  '#9333ea',
  '#ea580c',
] as const;
export const FRAME_COLORS = [
  '#ffffff',
  '#f1f5f9',
  '#fef9c3',
  '#dcfce7',
  '#dbeafe',
  '#fce7f3',
] as const;
/** Entity header fills: the shape palette without `transparent`. */
export const ENTITY_HEADER_COLORS = SHAPE_FILLS.filter((color) => color !== 'transparent');
/** Class header fills: the class default (light amber) first, then the entity header palette. */
export const UML_CLASS_HEADER_COLORS = ['#fef3c7', ...ENTITY_HEADER_COLORS] as const;
/** Lifeline head fills: the lifeline default (light indigo) first, then the entity header palette. */
export const LIFELINE_HEADER_COLORS = ['#e0e7ff', ...ENTITY_HEADER_COLORS] as const;
export const HIGHLIGHTER_COLORS = ['#facc15', '#4ade80', '#f472b6', '#60a5fa', '#fb923c'] as const;

export const PEN_STYLE: Record<FreehandTool, { color: string; width: number; opacity: number }> = {
  pen: { color: PEN_COLORS[0], width: 3, opacity: 1 },
  highlighter: { color: HIGHLIGHTER_COLORS[0], width: 20, opacity: 0.45 },
};

/** Stroke widths offered for pen and highlighter strokes. */
export const STROKE_WIDTHS: Record<
  FreehandTool,
  ReadonlyArray<{ value: number; label: string }>
> = {
  pen: [
    { value: 2, label: 'Thin' },
    { value: 3, label: 'Medium' },
    { value: 6, label: 'Thick' },
  ],
  highlighter: [
    { value: 12, label: 'Thin' },
    { value: 20, label: 'Medium' },
    { value: 32, label: 'Thick' },
  ],
};

export const FONT_STACKS: Record<FontFamily, string> = {
  SANS: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
  SERIF: 'ui-serif, Georgia, "Times New Roman", serif',
  MONO: 'ui-monospace, Menlo, Consolas, monospace',
};

const TEXT_PADDING: Record<TextElementType, number> = {
  STICKY_NOTE: 12,
  TEXT: 4,
  RECTANGLE: 8,
  ELLIPSE: 8,
  DIAMOND: 8,
  TRIANGLE: 8,
  TERMINATOR: 8,
  PARALLELOGRAM: 8,
  SUBPROCESS: 8,
  PREPARATION: 8,
  FINAL_STATE: 4,
  INTERMEDIATE_EVENT: 4,
  GATEWAY_EXCLUSIVE: 4,
  GATEWAY_PARALLEL: 4,
  GATEWAY_INCLUSIVE: 4,
};

/**
 * Inner text insets (world units), shared by the canvas renderer and the HTML text editor. The base padding depends
 * on the type; flowchart symbols add the horizontal space their outline takes (rounded ends, slanted sides, inner
 * lines, points).
 */
export function textInsets(
  type: TextElementType,
  width: number,
  height: number,
): { x: number; y: number } {
  const base = TEXT_PADDING[type];
  switch (type) {
    case 'TERMINATOR':
      return { x: base + Math.min(width, height) / 4, y: base };
    case 'PARALLELOGRAM':
      return { x: base + parallelogramSlant(width, height), y: base };
    case 'SUBPROCESS':
      return { x: base + subprocessInset(width), y: base };
    case 'PREPARATION':
      return { x: base + preparationDepth(width, height), y: base };
    case 'FINAL_STATE':
    case 'INTERMEDIATE_EVENT':
    case 'GATEWAY_EXCLUSIVE':
    case 'GATEWAY_PARALLEL':
    case 'GATEWAY_INCLUSIVE':
    case 'STICKY_NOTE':
    case 'TEXT':
    case 'RECTANGLE':
    case 'ELLIPSE':
    case 'DIAMOND':
    case 'TRIANGLE':
      return { x: base, y: base };
  }
}

export const ELEMENT_LABEL: Record<EditableElementType, string> = {
  STICKY_NOTE: 'Sticky note',
  TEXT: 'Text',
  RECTANGLE: 'Rectangle',
  ELLIPSE: 'Ellipse',
  DIAMOND: 'Diamond',
  TRIANGLE: 'Triangle',
  TERMINATOR: 'Start / end',
  PARALLELOGRAM: 'Input / output',
  SUBPROCESS: 'Subprocess',
  PREPARATION: 'Loop',
  FINAL_STATE: 'Final state',
  INTERMEDIATE_EVENT: 'Intermediate event',
  GATEWAY_EXCLUSIVE: 'Exclusive gateway',
  GATEWAY_PARALLEL: 'Parallel gateway',
  GATEWAY_INCLUSIVE: 'Inclusive gateway',
  IMAGE: 'Image',
  LINK: 'Link',
  ENTITY: 'Entity',
  UML_CLASS: 'Class',
  LIFELINE: 'Lifeline',
  FREEHAND: 'Drawing',
  CONNECTOR: 'Connector',
  FRAME: 'Frame',
  GROUP: 'Group',
};

export const DEFAULT_FRAME_SIZE = { width: 800, height: 600 } as const;
/** Frame titles are drawn above the frame, at a constant screen size. */
export const FRAME_TITLE_FONT_SIZE = 13;

const STICKY_DEFAULTS: StickyNoteProperties = {
  text: '',
  backgroundColor: STICKY_COLORS[0],
  textColor: '#1f2937',
  fontFamily: 'SANS',
  fontSize: 20,
  textAlign: 'center',
  verticalAlign: 'middle',
};

/** Text styles in menu order, with the size and weight each one applies. */
export const TEXT_STYLE_PRESETS: Record<
  TextStyle,
  { label: string; fontSize: number; fontWeight: FontWeight }
> = {
  heading1: { label: 'Heading 1', fontSize: 48, fontWeight: 'bold' },
  heading2: { label: 'Heading 2', fontSize: 36, fontWeight: 'bold' },
  heading3: { label: 'Heading 3', fontSize: 28, fontWeight: 'bold' },
  body: { label: 'Paragraph', fontSize: 24, fontWeight: 'normal' },
  small: { label: 'Small text', fontSize: 16, fontWeight: 'normal' },
};
export const TEXT_STYLES = Object.keys(TEXT_STYLE_PRESETS) as TextStyle[];
/** Font sizes offered for text boxes (any 8–256 value is valid). */
export const FONT_SIZES = [12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 64, 72, 96] as const;

/** Styling of a text box as chosen in the text tool or the properties panel. */
export interface TextAppearance {
  textStyle: TextStyle;
  fontSize: number;
  fontWeight: FontWeight;
  fontStyle: FontStyle;
  color: string;
}

export const DEFAULT_TEXT_APPEARANCE: TextAppearance = {
  textStyle: 'body',
  fontSize: TEXT_STYLE_PRESETS.body.fontSize,
  fontWeight: 'normal',
  fontStyle: 'normal',
  color: TEXT_COLORS[0],
};

const TEXT_DEFAULTS: TextProperties = {
  text: '',
  color: DEFAULT_TEXT_APPEARANCE.color,
  fontFamily: 'SANS',
  fontSize: DEFAULT_TEXT_APPEARANCE.fontSize,
  textAlign: 'left',
  fontWeight: 'normal',
  fontStyle: 'normal',
  textStyle: 'body',
};

/** Appearance of a text box; boxes saved before styling existed read as regular paragraph text. */
export function textAppearance(properties: TextProperties): TextAppearance {
  return {
    textStyle: properties.textStyle ?? 'body',
    fontSize: properties.fontSize,
    fontWeight: properties.fontWeight ?? 'normal',
    fontStyle: properties.fontStyle ?? 'normal',
    color: properties.color,
  };
}

/** Konva `fontStyle` value (`normal`, `bold`, `italic` or `italic bold`). */
export function konvaFontStyle(weight: FontWeight, style: FontStyle): string {
  if (weight === 'bold' && style === 'italic') return 'italic bold';
  if (weight === 'bold') return 'bold';
  return style;
}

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

/** Dark outline and fill of UML pseudo-states (initial and final state, fork / join bars). */
const UML_DARK = { strokeColor: '#111827', fillColor: '#111827' } as const;

/** A tool's variant of a box element: its size when placed with a click, property overrides, and whether its text
 * editor opens right after it is created. */
export interface ElementPreset {
  type: BoxElementType;
  size: { width: number; height: number };
  properties?: Partial<ShapeProperties> | Partial<LifelineProperties>;
  editText?: boolean;
}

/** UML state diagram symbols (spec 8b.4 part 2): presets of existing shapes, plus the final-state bullseye. */
export const UML_STATE_PRESETS = {
  'uml-state': {
    type: 'RECTANGLE',
    size: { width: 160, height: 80 },
    properties: { borderRadius: 16, fillColor: '#ffffff', strokeColor: '#111827', fontSize: 16 },
    editText: true,
  },
  'uml-initial': { type: 'ELLIPSE', size: { width: 28, height: 28 }, properties: { ...UML_DARK } },
  'uml-final': { type: 'FINAL_STATE', size: { width: 32, height: 32 } },
  'uml-choice': {
    type: 'DIAMOND',
    size: { width: 40, height: 40 },
    properties: { fillColor: '#ffffff', strokeColor: '#111827' },
  },
  'uml-fork': {
    type: 'RECTANGLE',
    size: { width: 120, height: 8 },
    properties: { ...UML_DARK, borderRadius: 2 },
  },
} as const satisfies Record<string, ElementPreset>;

/** UML sequence diagram participants: a lifeline with an object box or an actor figure as its head. */
export const UML_SEQUENCE_PRESETS = {
  'uml-lifeline': { type: 'LIFELINE', size: DEFAULT_SIZE.LIFELINE },
  'uml-actor': { type: 'LIFELINE', size: DEFAULT_SIZE.LIFELINE, properties: { kind: 'actor' } },
} as const satisfies Record<string, ElementPreset>;

/** Dark outline on white: BPMN symbols. */
const BPMN_OUTLINE = { fillColor: '#ffffff', strokeColor: '#111827' } as const;

/** BPMN process symbols (spec 8b.5): presets of existing shapes plus the intermediate event and the gateways. */
export const BPMN_PRESETS = {
  'bpmn-task': {
    type: 'RECTANGLE',
    size: { width: 140, height: 80 },
    properties: { ...BPMN_OUTLINE, borderRadius: 10, fontSize: 16 },
    editText: true,
  },
  'bpmn-start': {
    type: 'ELLIPSE',
    size: { width: 36, height: 36 },
    properties: { ...BPMN_OUTLINE, strokeWidth: 2 },
  },
  'bpmn-intermediate': { type: 'INTERMEDIATE_EVENT', size: { width: 36, height: 36 } },
  'bpmn-end': {
    type: 'ELLIPSE',
    size: { width: 36, height: 36 },
    properties: { ...BPMN_OUTLINE, strokeWidth: 5 },
  },
  'bpmn-exclusive': { type: 'GATEWAY_EXCLUSIVE', size: { width: 50, height: 50 } },
  'bpmn-parallel': { type: 'GATEWAY_PARALLEL', size: { width: 50, height: 50 } },
  'bpmn-inclusive': { type: 'GATEWAY_INCLUSIVE', size: { width: 50, height: 50 } },
} as const satisfies Record<string, ElementPreset>;

/** Size of a pool placed with a click; it starts with two lanes. */
export const DEFAULT_POOL_SIZE = { width: 800, height: 400 } as const;

const LIFELINE_DEFAULTS: LifelineProperties = {
  name: 'participant',
  kind: 'object',
  activations: [],
  headerColor: LIFELINE_HEADER_COLORS[0],
  strokeColor: '#1e293b',
  textColor: '#111827',
  fontSize: 14,
};

const ENTITY_DEFAULTS: Omit<EntityProperties, 'columns'> = {
  name: 'table',
  headerColor: '#bfdbfe',
  fillColor: '#ffffff',
  strokeColor: '#1e293b',
  textColor: '#111827',
  fontSize: 14,
};

const UML_CLASS_DEFAULTS: UmlClassProperties = {
  name: 'ClassName',
  stereotype: '',
  abstract: false,
  attributes: [],
  methods: [],
  headerColor: UML_CLASS_HEADER_COLORS[0],
  fillColor: '#ffffff',
  strokeColor: '#1e293b',
  textColor: '#111827',
  fontSize: 14,
};

/** A new, non-empty column id (contract: 1–32 characters, unique within the entity). */
export function newEntityColumnId(): string {
  return crypto.randomUUID().replaceAll('-', '').slice(0, 16);
}

/** A new UML class member id (contract: 1–32 characters, unique within the class). */
export const newUmlMemberId = newEntityColumnId;

/** Element types whose height is derived from their properties (rows); they are never rotated. */
export type DerivedHeightType = 'ENTITY' | 'UML_CLASS';

export function hasDerivedHeight(type: EditableElementType): type is DerivedHeightType {
  return type === 'ENTITY' || type === 'UML_CLASS';
}

/** Element types that never rotate: entities, classes (rows) and lifelines (vertical by definition). */
export function isNeverRotated(type: EditableElementType): boolean {
  return hasDerivedHeight(type) || type === 'LIFELINE';
}

/** Height derived from (complete) properties of an entity or a class; undefined for other types. */
export function derivedHeightOf(
  type: EditableElementType,
  properties: ElementProperties,
): number | undefined {
  if (type === 'ENTITY') {
    const p = properties as EntityProperties;
    return entityHeight(p.fontSize, p.columns.length);
  }
  if (type === 'UML_CLASS') {
    const p = properties as UmlClassProperties;
    return umlClassHeight({
      fontSize: p.fontSize,
      stereotype: p.stereotype !== '',
      attributes: p.attributes.length,
      methods: p.methods.length,
    });
  }
  return undefined;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/**
 * Keeps geometry inside the contract's limits: finite, clamped coordinates, type minimum sizes, [0, 360) rotation.
 * Entities and classes are never rotated, and `derivedHeight` (from their rows) replaces the box height.
 */
export function normalizeBox(type: EditableElementType, box: Box, derivedHeight?: number): Box {
  const min = ELEMENT_MIN_SIZE[type];
  const finite = (value: number, fallback: number) => (Number.isFinite(value) ? value : fallback);
  const height = derivedHeight ?? box.height;
  return {
    x: clamp(finite(box.x, 0), -COORDINATE_LIMIT, COORDINATE_LIMIT),
    y: clamp(finite(box.y, 0), -COORDINATE_LIMIT, COORDINATE_LIMIT),
    width: clamp(finite(box.width, min.width), min.width, ELEMENT_MAX_SIZE),
    height: clamp(finite(height, min.height), min.height, ELEMENT_MAX_SIZE),
    rotation: isNeverRotated(type) ? 0 : normalizeRotation(finite(box.rotation, 0)),
  };
}

function baseFields(type: EditableElementType, rect: Rect, context: ElementContext) {
  const timestamp = context.now.toISOString();
  return {
    id: context.id ?? crypto.randomUUID(),
    boardId: context.boardId,
    ...normalizeBox(type, { ...rect, rotation: 0 }),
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
}

/**
 * A new sticky note, text box, shape or entity occupying `rect` (world coordinates), with the type's defaults. An
 * entity keeps the rect's width; its height is derived (one `id` column).
 */
export function createElement(
  type: BoxElementType,
  rect: Rect,
  context: ElementContext,
  text: TextAppearance = DEFAULT_TEXT_APPEARANCE,
): CanvasElement {
  const base = baseFields(type, rect, context);
  switch (type) {
    case 'STICKY_NOTE':
      return { ...base, type, properties: { ...STICKY_DEFAULTS } };
    case 'TEXT':
      return { ...base, type, properties: { ...TEXT_DEFAULTS, ...text } };
    case 'RECTANGLE':
      return { ...base, type, properties: { ...SHAPE_DEFAULTS, borderRadius: 8 } };
    case 'ELLIPSE':
    case 'DIAMOND':
    case 'TRIANGLE':
    case 'TERMINATOR':
    case 'PARALLELOGRAM':
    case 'SUBPROCESS':
    case 'PREPARATION':
      return { ...base, type, properties: { ...SHAPE_DEFAULTS } };
    case 'FINAL_STATE':
    case 'INTERMEDIATE_EVENT':
    case 'GATEWAY_EXCLUSIVE':
    case 'GATEWAY_PARALLEL':
    case 'GATEWAY_INCLUSIVE':
      return {
        ...base,
        type,
        properties: { ...SHAPE_DEFAULTS, ...UML_DARK, fillColor: '#ffffff' },
      };
    case 'ENTITY': {
      const columns = [{ id: newEntityColumnId(), name: 'id', type: 'uuid', pk: true, fk: false }];
      const properties = { ...ENTITY_DEFAULTS, columns };
      const box = normalizeBox(type, base, derivedHeightOf(type, properties));
      return { ...base, ...box, type, properties };
    }
    case 'LIFELINE':
      return { ...base, type, properties: { ...LIFELINE_DEFAULTS, activations: [] } };
    case 'UML_CLASS': {
      const properties = { ...UML_CLASS_DEFAULTS };
      const box = normalizeBox(type, base, derivedHeightOf(type, properties));
      return { ...base, ...box, type, properties };
    }
  }
}

/** Size of an inserted image: its natural size, scaled down to `IMAGE_INSERT_MAX_SIDE`. */
export function imageInsertSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, IMAGE_INSERT_MAX_SIDE / Math.max(width, height));
  return { width: width * scale, height: height * scale };
}

export function createImageElement(
  centre: Point,
  image: { assetId: string; width: number; height: number; alt: string },
  context: ElementContext,
): CanvasElement {
  const size = imageInsertSize(image.width, image.height);
  const rect = { x: centre.x - size.width / 2, y: centre.y - size.height / 2, ...size };
  return {
    ...baseFields('IMAGE', rect, context),
    type: 'IMAGE',
    properties: {
      assetId: image.assetId,
      originalWidth: image.width,
      originalHeight: image.height,
      alt: image.alt.slice(0, 500),
      crop: null,
    },
  };
}

export function linkCardHeight(preview: Pick<LinkPreview, 'imageAssetId' | 'embed'>): number {
  return preview.imageAssetId || preview.embed ? LINK_CARD.mediaHeight : LINK_CARD.plainHeight;
}

export function createLinkElement(
  centre: Point,
  preview: LinkPreview,
  context: ElementContext,
): CanvasElement {
  const height = linkCardHeight(preview);
  const rect = {
    x: centre.x - LINK_CARD.width / 2,
    y: centre.y - height / 2,
    width: LINK_CARD.width,
    height,
  };
  return {
    ...baseFields('LINK', rect, context),
    type: 'LINK',
    properties: {
      url: preview.url,
      title: preview.title.slice(0, 300),
      description: preview.description.slice(0, 1_000),
      siteName: preview.siteName.slice(0, 120),
      imageAssetId: preview.imageAssetId,
      embed: preview.embed,
    },
  };
}

/**
 * A pen or highlighter stroke from world points. The element box is the stroke's bounds (grown by half the stroke
 * width), and the points are stored relative to it.
 */
export function createFreehandElement(
  points: readonly Point[],
  tool: FreehandTool,
  style: { color: string; width: number; opacity: number },
  context: ElementContext,
): CanvasElement {
  const path = points.length === 1 ? [points[0]!, points[0]!] : points;
  const bounds = pointsBounds(pointsToFlat(path));
  const pad = style.width / 2;
  const x = bounds.x - pad;
  const y = bounds.y - pad;
  const rect = { x, y, width: bounds.width + pad * 2, height: bounds.height + pad * 2 };
  const base = baseFields('FREEHAND', rect, context);
  return {
    ...base,
    opacity: style.opacity,
    type: 'FREEHAND',
    properties: {
      points: pointsToFlat(path.map((p) => ({ x: p.x - base.x, y: p.y - base.y }))),
      strokeColor: style.color,
      strokeWidth: style.width,
      tension: tool === 'pen' ? 0.4 : 0.2,
      tool,
    },
  };
}

export function createConnectorElement(
  source: ConnectorEndpoint,
  target: ConnectorEndpoint,
  context: ElementContext,
  routing: ConnectorRouting = 'straight',
): ConnectorElement {
  const base = baseFields(
    'CONNECTOR',
    { x: Math.min(source.x, target.x), y: Math.min(source.y, target.y), width: 1, height: 1 },
    context,
  );
  return {
    ...base,
    type: 'CONNECTOR',
    properties: {
      source,
      target,
      routing,
      strokeColor: '#334155',
      strokeWidth: 2,
      strokeStyle: 'solid',
      startArrowhead: 'none',
      endArrowhead: 'arrow',
      startLabel: '',
      middleLabel: '',
      endLabel: '',
      points: [],
    },
  };
}

/**
 * Fills properties added after an element was saved (connector labels, text styling), so every element in the
 * editor has all its keys: an undo that restores an old state then sends the default value instead of silently
 * omitting the key.
 */
export function withPropertyDefaults(element: CanvasElement): CanvasElement {
  if (element.type === 'TEXT') {
    const p = element.properties;
    if (p.fontWeight !== undefined && p.fontStyle !== undefined && p.textStyle !== undefined) {
      return element;
    }
    return { ...element, properties: { ...p, ...textAppearance(p) } };
  }
  if (element.type !== 'CONNECTOR') return element;
  const p = element.properties;
  if (p.startLabel !== undefined && p.middleLabel !== undefined && p.endLabel !== undefined) {
    return element;
  }
  return {
    ...element,
    properties: {
      ...p,
      startLabel: p.startLabel ?? '',
      middleLabel: p.middleLabel ?? '',
      endLabel: p.endLabel ?? '',
    },
  };
}

/** A frame occupying `rect` (spec 23: frames with titles). */
export function createFrameElement(
  rect: Rect,
  title: string,
  context: ElementContext,
): FrameElement {
  return {
    ...baseFields('FRAME', rect, context),
    type: 'FRAME',
    properties: { title, backgroundColor: FRAME_COLORS[0] },
  };
}

/** A group around members occupying `bounds`; the members reference it through `parentId`. */
export function createGroupElement(
  bounds: Rect,
  parentId: string | null,
  context: ElementContext,
): GroupElement {
  return {
    ...baseFields('GROUP', bounds, context),
    parentId,
    type: 'GROUP',
    properties: {},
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
    case 'TERMINATOR':
      return 'terminator';
    case 'PARALLELOGRAM':
      return 'parallelogram';
    case 'PREPARATION':
      return 'preparation';
    case 'FINAL_STATE':
    case 'INTERMEDIATE_EVENT':
      return 'ellipse';
    case 'GATEWAY_EXCLUSIVE':
    case 'GATEWAY_PARALLEL':
    case 'GATEWAY_INCLUSIVE':
      return 'diamond';
    case 'SUBPROCESS':
    case 'STICKY_NOTE':
    case 'TEXT':
    case 'RECTANGLE':
    case 'IMAGE':
    case 'LINK':
    case 'ENTITY':
    case 'UML_CLASS':
    case 'LIFELINE':
    case 'FREEHAND':
    case 'CONNECTOR':
    case 'FRAME':
    case 'GROUP':
      return 'rect';
  }
}

export function isTextElementType(type: EditableElementType): type is TextElementType {
  return (
    type === 'STICKY_NOTE' ||
    type === 'TEXT' ||
    type === 'RECTANGLE' ||
    type === 'ELLIPSE' ||
    type === 'DIAMOND' ||
    type === 'TRIANGLE' ||
    type === 'TERMINATOR' ||
    type === 'PARALLELOGRAM' ||
    type === 'SUBPROCESS' ||
    type === 'PREPARATION' ||
    type === 'FINAL_STATE' ||
    type === 'INTERMEDIATE_EVENT' ||
    type === 'GATEWAY_EXCLUSIVE' ||
    type === 'GATEWAY_PARALLEL' ||
    type === 'GATEWAY_INCLUSIVE'
  );
}

/** Element types that offer the "next step" quick-add. */
export const NEXT_STEP_SOURCE_TYPES: readonly EditableElementType[] = [
  'STICKY_NOTE',
  'RECTANGLE',
  'ELLIPSE',
  'DIAMOND',
  'TRIANGLE',
  'TERMINATOR',
  'PARALLELOGRAM',
  'SUBPROCESS',
  'PREPARATION',
];

export function isNextStepSource(type: EditableElementType): boolean {
  return NEXT_STEP_SOURCE_TYPES.includes(type);
}

/** Editable text of the element, or null for types without text. */
export function textOf(element: CanvasElement): string | null {
  switch (element.type) {
    case 'STICKY_NOTE':
    case 'TEXT':
    case 'RECTANGLE':
    case 'ELLIPSE':
    case 'DIAMOND':
    case 'TRIANGLE':
    case 'TERMINATOR':
    case 'PARALLELOGRAM':
    case 'SUBPROCESS':
    case 'PREPARATION':
    case 'FINAL_STATE':
    case 'INTERMEDIATE_EVENT':
    case 'GATEWAY_EXCLUSIVE':
    case 'GATEWAY_PARALLEL':
    case 'GATEWAY_INCLUSIVE':
      return element.properties.text;
    case 'ENTITY':
    case 'UML_CLASS':
    case 'LIFELINE':
      return element.properties.name;
    case 'IMAGE':
    case 'LINK':
    case 'FREEHAND':
    case 'CONNECTOR':
    case 'FRAME':
    case 'GROUP':
      return null;
  }
}

/** Text shown in the accessible element list and used for tests. */
export function describeElement(element: CanvasElement): string {
  switch (element.type) {
    case 'IMAGE': {
      const alt = element.properties.alt.trim();
      return alt ? `Image: ${alt}` : 'Image';
    }
    case 'LINK': {
      const p = element.properties;
      const label = p.embed ? `${VIDEO_PROVIDER_NAME[p.embed.provider]} video` : 'Link';
      return `${label}: ${p.title.trim() || p.url}`;
    }
    case 'ENTITY': {
      const name = element.properties.name.trim();
      return name ? `Entity: ${name}` : 'Entity';
    }
    case 'UML_CLASS': {
      const name = element.properties.name.trim();
      return name ? `Class: ${name}` : 'Class';
    }
    case 'LIFELINE': {
      const name = element.properties.name.trim();
      return name ? `Lifeline: ${name}` : 'Lifeline';
    }
    case 'FREEHAND':
      return element.properties.tool === 'highlighter' ? 'Highlight' : 'Drawing';
    case 'CONNECTOR':
      return 'Connector';
    case 'FRAME': {
      const title = element.properties.title.trim();
      return title ? `Frame: ${title}` : 'Frame';
    }
    case 'GROUP':
      return 'Group';
    case 'STICKY_NOTE':
    case 'TEXT':
    case 'RECTANGLE':
    case 'ELLIPSE':
    case 'DIAMOND':
    case 'TRIANGLE':
    case 'TERMINATOR':
    case 'PARALLELOGRAM':
    case 'SUBPROCESS':
    case 'PREPARATION':
    case 'INTERMEDIATE_EVENT':
    case 'GATEWAY_EXCLUSIVE':
    case 'GATEWAY_PARALLEL':
    case 'GATEWAY_INCLUSIVE':
    case 'FINAL_STATE': {
      const text = element.properties.text.trim();
      const label = ELEMENT_LABEL[element.type];
      return text ? `${label}: ${text}` : label;
    }
  }
}

export type ColorProperty =
  'backgroundColor' | 'fillColor' | 'color' | 'strokeColor' | 'headerColor';

/** The property a colour swatch changes for this element, or null when it has no colour. */
export function colorPropertyOf(element: CanvasElement): ColorProperty | null {
  switch (element.type) {
    case 'STICKY_NOTE':
    case 'FRAME':
      return 'backgroundColor';
    case 'TEXT':
      return 'color';
    case 'RECTANGLE':
    case 'ELLIPSE':
    case 'DIAMOND':
    case 'TRIANGLE':
    case 'TERMINATOR':
    case 'PARALLELOGRAM':
    case 'SUBPROCESS':
    case 'PREPARATION':
    case 'FINAL_STATE':
    case 'INTERMEDIATE_EVENT':
    case 'GATEWAY_EXCLUSIVE':
    case 'GATEWAY_PARALLEL':
    case 'GATEWAY_INCLUSIVE':
      return 'fillColor';
    case 'FREEHAND':
    case 'CONNECTOR':
      return 'strokeColor';
    case 'ENTITY':
    case 'UML_CLASS':
    case 'LIFELINE':
      return 'headerColor';
    case 'IMAGE':
    case 'LINK':
    case 'GROUP':
      return null;
  }
}

export function currentColor(element: CanvasElement): string | null {
  switch (element.type) {
    case 'STICKY_NOTE':
    case 'FRAME':
      return element.properties.backgroundColor;
    case 'TEXT':
      return element.properties.color;
    case 'RECTANGLE':
    case 'ELLIPSE':
    case 'DIAMOND':
    case 'TRIANGLE':
    case 'TERMINATOR':
    case 'PARALLELOGRAM':
    case 'SUBPROCESS':
    case 'PREPARATION':
    case 'FINAL_STATE':
    case 'INTERMEDIATE_EVENT':
    case 'GATEWAY_EXCLUSIVE':
    case 'GATEWAY_PARALLEL':
    case 'GATEWAY_INCLUSIVE':
      return element.properties.fillColor;
    case 'FREEHAND':
    case 'CONNECTOR':
      return element.properties.strokeColor;
    case 'ENTITY':
    case 'UML_CLASS':
    case 'LIFELINE':
      return element.properties.headerColor;
    case 'IMAGE':
    case 'LINK':
    case 'GROUP':
      return null;
  }
}

/** Swatches offered for the element's colour property. */
export function paletteFor(element: CanvasElement): readonly string[] {
  switch (element.type) {
    case 'STICKY_NOTE':
      return STICKY_COLORS;
    case 'TEXT':
      return TEXT_COLORS;
    case 'FREEHAND':
      return element.properties.tool === 'highlighter' ? HIGHLIGHTER_COLORS : PEN_COLORS;
    case 'CONNECTOR':
      return ['#334155', ...PEN_COLORS.slice(1)];
    case 'RECTANGLE':
    case 'ELLIPSE':
    case 'DIAMOND':
    case 'TRIANGLE':
    case 'TERMINATOR':
    case 'PARALLELOGRAM':
    case 'SUBPROCESS':
    case 'PREPARATION':
    case 'FINAL_STATE':
    case 'INTERMEDIATE_EVENT':
    case 'GATEWAY_EXCLUSIVE':
    case 'GATEWAY_PARALLEL':
    case 'GATEWAY_INCLUSIVE':
      return SHAPE_FILLS;
    case 'FRAME':
      return FRAME_COLORS;
    case 'ENTITY':
      return ENTITY_HEADER_COLORS;
    case 'UML_CLASS':
      return UML_CLASS_HEADER_COLORS;
    case 'LIFELINE':
      return LIFELINE_HEADER_COLORS;
    case 'IMAGE':
    case 'LINK':
    case 'GROUP':
      return [];
  }
}
