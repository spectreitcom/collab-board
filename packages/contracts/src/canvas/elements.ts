import { z } from 'zod';

import { IdSchema } from '../common/ids.js';
import { VideoEmbedSchema, WebUrlSchema } from './embeds.js';

/*
 * Canvas element contracts (spec sections 10.3–10.8). Shared by the editor (local model since Phase 4) and the
 * API (persistence from Phase 5). Lines and arrows are connectors (with or without arrowheads); the remaining types
 * of spec 10.1 arrive in later phases.
 */

/** Board-space coordinates are limited to keep numbers well inside double precision. */
export const COORDINATE_LIMIT = 1_000_000;
export const ELEMENT_MAX_SIZE = 100_000;
export const ELEMENT_TEXT_MAX_LENGTH = 10_000;
export const ORDER_KEY_MAX_LENGTH = 128;
/** Spec 10.7: "Validate the maximum number of points" (pairs of x, y). */
export const FREEHAND_MAX_POINTS = 5_000;
export const CONNECTOR_MAX_WAYPOINTS = 100;
export const FRAME_TITLE_MAX_LENGTH = 200;
export const CONNECTOR_LABEL_MAX_LENGTH = 200;
export const ENTITY_MAX_COLUMNS = 100;
export const ENTITY_TEXT_MAX_LENGTH = 128;
export const ENTITY_COLUMN_ID_MAX_LENGTH = 32;
export const UML_CLASS_MAX_MEMBERS = 100;
export const UML_CLASS_NAME_MAX_LENGTH = 128;
export const UML_STEREOTYPE_MAX_LENGTH = 64;
export const UML_MEMBER_TEXT_MAX_LENGTH = 256;
export const UML_MEMBER_ID_MAX_LENGTH = 32;
export const LIFELINE_MAX_ACTIVATIONS = 100;
export const LIFELINE_NAME_MAX_LENGTH = 128;
/** Smallest activation bar (world units). */
export const ACTIVATION_MIN_HEIGHT = 8;
/** Two ends of a self-message on one lifeline must be at least this far apart (world units). */
export const SELF_MESSAGE_MIN_GAP = 1;
/** Parent chains (frame → groups → element) deeper than this are rejected. */
export const MAX_NESTING_DEPTH = 16;

export const ShapeElementTypeSchema = z.enum([
  'RECTANGLE',
  'ELLIPSE',
  'DIAMOND',
  'TRIANGLE',
  'TERMINATOR',
  'PARALLELOGRAM',
  'SUBPROCESS',
  'PREPARATION',
  /** UML final state (bullseye). */
  'FINAL_STATE',
  /** BPMN intermediate event (double ring) and gateways (diamond with ×, + or ○). */
  'INTERMEDIATE_EVENT',
  'GATEWAY_EXCLUSIVE',
  'GATEWAY_PARALLEL',
  'GATEWAY_INCLUSIVE',
]);
export type ShapeElementType = z.infer<typeof ShapeElementTypeSchema>;

/** Element types the editor can create today. */
export const EditableElementTypeSchema = z.enum([
  'STICKY_NOTE',
  'TEXT',
  ...ShapeElementTypeSchema.options,
  'IMAGE',
  'LINK',
  'ENTITY',
  'UML_CLASS',
  'LIFELINE',
  'FREEHAND',
  'CONNECTOR',
  'FRAME',
  'GROUP',
]);
export type EditableElementType = z.infer<typeof EditableElementTypeSchema>;

/** Type-specific minimum dimensions (spec 10.13: "dimensions must respect type-specific constraints"). */
export const ELEMENT_MIN_SIZE: Readonly<
  Record<EditableElementType, { width: number; height: number }>
> = {
  STICKY_NOTE: { width: 40, height: 40 },
  TEXT: { width: 20, height: 16 },
  RECTANGLE: { width: 4, height: 4 },
  ELLIPSE: { width: 4, height: 4 },
  DIAMOND: { width: 4, height: 4 },
  TRIANGLE: { width: 4, height: 4 },
  TERMINATOR: { width: 4, height: 4 },
  PARALLELOGRAM: { width: 4, height: 4 },
  SUBPROCESS: { width: 4, height: 4 },
  PREPARATION: { width: 4, height: 4 },
  FINAL_STATE: { width: 4, height: 4 },
  INTERMEDIATE_EVENT: { width: 4, height: 4 },
  GATEWAY_EXCLUSIVE: { width: 4, height: 4 },
  GATEWAY_PARALLEL: { width: 4, height: 4 },
  GATEWAY_INCLUSIVE: { width: 4, height: 4 },
  IMAGE: { width: 16, height: 16 },
  LINK: { width: 160, height: 60 },
  ENTITY: { width: 120, height: 4 },
  UML_CLASS: { width: 120, height: 4 },
  LIFELINE: { width: 60, height: 80 },
  // Strokes and connectors take the size of their points; a straight horizontal line is 1 unit high.
  FREEHAND: { width: 1, height: 1 },
  CONNECTOR: { width: 1, height: 1 },
  FRAME: { width: 40, height: 40 },
  // A group's box is the bounds of its members.
  GROUP: { width: 1, height: 1 },
};

/** Elements that can contain others through `parentId` (spec 23 "Groups and Frames"). */
export const CONTAINER_ELEMENT_TYPES = ['FRAME', 'GROUP'] as const;
export type ContainerElementType = (typeof CONTAINER_ELEMENT_TYPES)[number];
export function isContainerType(type: string): type is ContainerElementType {
  return (CONTAINER_ELEMENT_TYPES as readonly string[]).includes(type);
}

const CoordinateSchema = z.number().min(-COORDINATE_LIMIT).max(COORDINATE_LIMIT);
const DimensionSchema = z.number().positive().max(ELEMENT_MAX_SIZE);

/** `#rrggbb`, `#rrggbbaa` or `transparent`. */
export const ColorSchema = z.union([
  z.string().regex(/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/, 'Expected a hex colour'),
  z.literal('transparent'),
]);
export type Color = z.infer<typeof ColorSchema>;

export const FontFamilySchema = z.enum(['SANS', 'SERIF', 'MONO']);
export type FontFamily = z.infer<typeof FontFamilySchema>;
export const TextAlignSchema = z.enum(['left', 'center', 'right']);
export type TextAlign = z.infer<typeof TextAlignSchema>;
export const VerticalAlignSchema = z.enum(['top', 'middle', 'bottom']);
export type VerticalAlign = z.infer<typeof VerticalAlignSchema>;
export const BorderStyleSchema = z.enum(['solid', 'dashed', 'dotted']);
export type BorderStyle = z.infer<typeof BorderStyleSchema>;

export const FontSizeSchema = z.number().int().min(8).max(256);
const TextContentSchema = z.string().max(ELEMENT_TEXT_MAX_LENGTH);

export const StickyNotePropertiesSchema = z.object({
  text: TextContentSchema,
  backgroundColor: ColorSchema,
  textColor: ColorSchema,
  fontFamily: FontFamilySchema,
  fontSize: FontSizeSchema,
  textAlign: TextAlignSchema,
  verticalAlign: VerticalAlignSchema,
});
export type StickyNoteProperties = z.infer<typeof StickyNotePropertiesSchema>;

export const FontWeightSchema = z.enum(['normal', 'bold']);
export type FontWeight = z.infer<typeof FontWeightSchema>;
export const FontStyleSchema = z.enum(['normal', 'italic']);
export type FontStyle = z.infer<typeof FontStyleSchema>;
/** Semantic role of a text box; picking one applies its size and weight preset. */
export const TextStyleSchema = z.enum(['heading1', 'heading2', 'heading3', 'body', 'small']);
export type TextStyle = z.infer<typeof TextStyleSchema>;

export const TextPropertiesSchema = z.object({
  text: TextContentSchema,
  color: ColorSchema,
  fontFamily: FontFamilySchema,
  fontSize: FontSizeSchema,
  textAlign: TextAlignSchema,
  /**
   * Added after text boxes were first saved, so optional (missing reads as `normal` / `normal` / `body`). Flat fields:
   * property patches merge shallowly.
   */
  fontWeight: FontWeightSchema.optional(),
  fontStyle: FontStyleSchema.optional(),
  textStyle: TextStyleSchema.optional(),
});
export type TextProperties = z.infer<typeof TextPropertiesSchema>;

export const ShapePropertiesSchema = z.object({
  fillColor: ColorSchema,
  strokeColor: ColorSchema,
  strokeWidth: z.number().min(0).max(64),
  /** Rectangles only; ignored by other shapes. */
  borderRadius: z.number().min(0).max(1_000),
  borderStyle: BorderStyleSchema,
  text: TextContentSchema,
  textColor: ColorSchema,
  fontSize: FontSizeSchema,
  textAlign: TextAlignSchema,
});
export type ShapeProperties = z.infer<typeof ShapePropertiesSchema>;

export const ImagePropertiesSchema = z.object({
  /** Asset in the board's workspace (spec section 14); the content is served by the API. */
  assetId: IdSchema,
  originalWidth: z.number().int().positive(),
  originalHeight: z.number().int().positive(),
  alt: z.string().max(500),
  /** Cropping arrives with the image editing tools; always null for now. */
  crop: z.null(),
});
export type ImageProperties = z.infer<typeof ImagePropertiesSchema>;

export const LinkPropertiesSchema = z.object({
  url: WebUrlSchema,
  title: z.string().max(300),
  description: z.string().max(1_000),
  siteName: z.string().max(120),
  /** Preview image stored as an asset (fetched by the API), or null. */
  imageAssetId: IdSchema.nullable(),
  /** Set for supported video links: the card plays the video in place. */
  embed: VideoEmbedSchema.nullable(),
});
export type LinkProperties = z.infer<typeof LinkPropertiesSchema>;

export const EntityColumnSchema = z.object({
  /** Stable id (nanoid-like); connector ends reference columns by it. Unique within the entity. */
  id: z.string().min(1).max(ENTITY_COLUMN_ID_MAX_LENGTH),
  name: z.string().max(ENTITY_TEXT_MAX_LENGTH),
  type: z.string().max(ENTITY_TEXT_MAX_LENGTH),
  pk: z.boolean(),
  fk: z.boolean(),
});
export type EntityColumn = z.infer<typeof EntityColumnSchema>;

/** An ER entity: a table with a header (name) and one row per column. */
export const EntityPropertiesSchema = z.object({
  name: z.string().max(ENTITY_TEXT_MAX_LENGTH),
  columns: z
    .array(EntityColumnSchema)
    .max(ENTITY_MAX_COLUMNS)
    .refine((columns) => new Set(columns.map((c) => c.id)).size === columns.length, {
      message: 'Column ids must be unique',
    }),
  headerColor: ColorSchema.default('#bfdbfe'),
  fillColor: ColorSchema.default('#ffffff'),
  strokeColor: ColorSchema.default('#1e293b'),
  textColor: ColorSchema.default('#111827'),
  fontSize: FontSizeSchema.default(14),
});
export type EntityProperties = z.infer<typeof EntityPropertiesSchema>;

export const UmlClassMemberSchema = z.object({
  /** Stable id (nanoid-like), unique across the attributes and methods of the class. */
  id: z.string().min(1).max(UML_MEMBER_ID_MAX_LENGTH),
  /** Free text, e.g. `+ name: String` or `- save(): void` (drawings only: never parsed). */
  text: z.string().max(UML_MEMBER_TEXT_MAX_LENGTH),
  /** Static members are underlined. */
  static: z.boolean(),
});
export type UmlClassMember = z.infer<typeof UmlClassMemberSchema>;

export const UML_CLASS_SECTIONS = ['attributes', 'methods'] as const;
export type UmlClassSection = (typeof UML_CLASS_SECTIONS)[number];

/** A UML class: a name compartment (optional stereotype, abstract in italics), attributes and methods. */
export const UmlClassPropertiesSchema = z
  .object({
    name: z.string().max(UML_CLASS_NAME_MAX_LENGTH),
    /** Drawn as «stereotype» above the name; empty means none. */
    stereotype: z.string().max(UML_STEREOTYPE_MAX_LENGTH).default(''),
    abstract: z.boolean().default(false),
    attributes: z.array(UmlClassMemberSchema).max(UML_CLASS_MAX_MEMBERS),
    methods: z.array(UmlClassMemberSchema).max(UML_CLASS_MAX_MEMBERS),
    headerColor: ColorSchema.default('#fef3c7'),
    fillColor: ColorSchema.default('#ffffff'),
    strokeColor: ColorSchema.default('#1e293b'),
    textColor: ColorSchema.default('#111827'),
    fontSize: FontSizeSchema.default(14),
  })
  .refine(
    (p) => {
      const ids = [...p.attributes, ...p.methods].map((m) => m.id);
      return new Set(ids).size === ids.length;
    },
    { message: 'Member ids must be unique', path: ['methods'] },
  );
export type UmlClassProperties = z.infer<typeof UmlClassPropertiesSchema>;

export const ActivationSchema = z.object({
  id: z.string().min(1).max(UML_MEMBER_ID_MAX_LENGTH),
  /** Local offset from the lifeline's top. */
  top: z.number().finite().min(0).max(ELEMENT_MAX_SIZE),
  height: z.number().finite().min(ACTIVATION_MIN_HEIGHT).max(ELEMENT_MAX_SIZE),
});
export type Activation = z.infer<typeof ActivationSchema>;

export const LifelineKindSchema = z.enum(['object', 'actor']);
export type LifelineKind = z.infer<typeof LifelineKindSchema>;

/** A UML sequence diagram participant: a head (box or actor figure) and a dashed line with activation bars. */
export const LifelinePropertiesSchema = z.object({
  name: z.string().max(LIFELINE_NAME_MAX_LENGTH),
  kind: LifelineKindSchema.default('object'),
  activations: z
    .array(ActivationSchema)
    .max(LIFELINE_MAX_ACTIVATIONS)
    .refine((bars) => new Set(bars.map((b) => b.id)).size === bars.length, {
      message: 'Activation ids must be unique',
    }),
  headerColor: ColorSchema.default('#e0e7ff'),
  strokeColor: ColorSchema.default('#1e293b'),
  textColor: ColorSchema.default('#111827'),
  fontSize: FontSizeSchema.default(14),
});
export type LifelineProperties = z.infer<typeof LifelinePropertiesSchema>;

export const FreehandToolSchema = z.enum(['pen', 'highlighter']);
export type FreehandTool = z.infer<typeof FreehandToolSchema>;

export const FreehandPropertiesSchema = z.object({
  /** Flat `[x0, y0, x1, y1, …]` in element-local coordinates. */
  points: z
    .array(z.number().min(-ELEMENT_MAX_SIZE).max(ELEMENT_MAX_SIZE))
    .min(2)
    .max(FREEHAND_MAX_POINTS * 2)
    .refine((points) => points.length % 2 === 0, { message: 'Points come in x, y pairs' }),
  strokeColor: ColorSchema,
  strokeWidth: z.number().min(1).max(64),
  /** Curve smoothing (Konva line tension). */
  tension: z.number().min(0).max(1),
  tool: FreehandToolSchema,
});
export type FreehandProperties = z.infer<typeof FreehandPropertiesSchema>;

export const ConnectorAnchorSchema = z.enum(['auto', 'top', 'right', 'bottom', 'left']);
export type ConnectorAnchor = z.infer<typeof ConnectorAnchorSchema>;

/** An attached end follows its element; `x`/`y` (world) are the free position or the last attached position. */
export const ConnectorEndpointSchema = z.object({
  elementId: IdSchema.nullable(),
  /** Row of an `ENTITY` the end is attached to (always with `anchor: 'auto'`); the server never checks it exists. */
  columnId: z.string().max(ENTITY_COLUMN_ID_MAX_LENGTH).optional(),
  /** Height on a `LIFELINE` the end is attached to, from the lifeline's top (sequence diagram messages). */
  lifelineY: z.number().finite().min(0).max(ELEMENT_MAX_SIZE).optional(),
  anchor: ConnectorAnchorSchema,
  x: CoordinateSchema,
  y: CoordinateSchema,
});
export type ConnectorEndpoint = z.infer<typeof ConnectorEndpointSchema>;

/** Straight (MVP), orthogonal (elbows) or curved (bezier) routes between the ends (spec 10.6). */
export const ConnectorRoutingSchema = z.enum(['straight', 'orthogonal', 'curved']);
export type ConnectorRouting = z.infer<typeof ConnectorRoutingSchema>;

/** Line ends: general, UML (triangle, diamonds) and ER crow's foot notations. */
export const ArrowheadSchema = z.enum([
  'none',
  'arrow',
  'open-arrow',
  'circle',
  'triangle',
  'diamond',
  'diamond-filled',
  'er-one',
  'er-only-one',
  'er-zero-or-one',
  'er-many',
  'er-one-or-many',
  'er-zero-or-many',
]);
export type Arrowhead = z.infer<typeof ArrowheadSchema>;

const ConnectorLabelSchema = z.string().max(CONNECTOR_LABEL_MAX_LENGTH);

export const ConnectorPropertiesSchema = z
  .object({
    source: ConnectorEndpointSchema,
    target: ConnectorEndpointSchema,
    routing: ConnectorRoutingSchema,
    strokeColor: ColorSchema,
    strokeWidth: z.number().min(1).max(32),
    strokeStyle: BorderStyleSchema,
    startArrowhead: ArrowheadSchema,
    endArrowhead: ArrowheadSchema,
    /*
     * Labels near the start, in the middle and near the end. Flat optional fields: property patches merge shallowly,
     * so concurrent edits of different slots do not overwrite each other, and older connectors stay valid.
     */
    startLabel: ConnectorLabelSchema.optional(),
    middleLabel: ConnectorLabelSchema.optional(),
    endLabel: ConnectorLabelSchema.optional(),
    /** Manual intermediate points (world coordinates); reserved — routes are computed, so this stays empty. */
    points: z
      .array(z.object({ x: CoordinateSchema, y: CoordinateSchema }))
      .max(CONNECTOR_MAX_WAYPOINTS),
  })
  .refine(
    (c) =>
      c.source.elementId === null ||
      c.source.elementId !== c.target.elementId ||
      (c.source.columnId !== undefined &&
        c.target.columnId !== undefined &&
        c.source.columnId !== c.target.columnId) ||
      (c.source.lifelineY !== undefined &&
        c.target.lifelineY !== undefined &&
        Math.abs(c.source.lifelineY - c.target.lifelineY) >= SELF_MESSAGE_MIN_GAP),
    {
      // Whether the element is an ENTITY or a LIFELINE is enforced by the API; the contract cannot see it.
      message:
        'A connector can connect an element to itself only between two different entity columns or lifeline heights',
      path: ['target'],
    },
  );
export type ConnectorProperties = z.infer<typeof ConnectorPropertiesSchema>;

export const CONNECTOR_LABEL_SLOTS = ['start', 'middle', 'end'] as const;
export type ConnectorLabelSlot = (typeof CONNECTOR_LABEL_SLOTS)[number];
export const CONNECTOR_LABEL_FIELD: Readonly<
  Record<ConnectorLabelSlot, 'startLabel' | 'middleLabel' | 'endLabel'>
> = { start: 'startLabel', middle: 'middleLabel', end: 'endLabel' };

/** Label text of a slot; connectors saved before labels existed read as empty. */
export function connectorLabel(properties: ConnectorProperties, slot: ConnectorLabelSlot): string {
  return properties[CONNECTOR_LABEL_FIELD[slot]] ?? '';
}

/** A frame: a titled area; elements whose `parentId` is the frame move with it (spec 23). Frames are never nested. */
export const POOL_MAX_LANES = 50;
export const LANE_NAME_MAX_LENGTH = 128;

/** A lane of a pool: `size` is a relative weight — lane heights are the pool height split by these weights. */
export const LaneSchema = z.object({
  id: z.string().min(1).max(32),
  name: z.string().max(LANE_NAME_MAX_LENGTH),
  size: z.number().positive().max(ELEMENT_MAX_SIZE),
});
export type Lane = z.infer<typeof LaneSchema>;

export const FramePropertiesSchema = z.object({
  title: z.string().max(FRAME_TITLE_MAX_LENGTH),
  backgroundColor: ColorSchema,
  /** A frame with lanes is a BPMN pool (Phase 8b.5); frames without lanes are unchanged. */
  lanes: z
    .array(LaneSchema)
    .min(1)
    .max(POOL_MAX_LANES)
    .refine((lanes) => new Set(lanes.map((l) => l.id)).size === lanes.length, {
      message: 'Lane ids must be unique',
    })
    .optional(),
});
export type FrameProperties = z.infer<typeof FramePropertiesSchema>;

/** A group has no own properties: its members reference it through `parentId`; its box is their bounds. */
export const GroupPropertiesSchema = z.object({});
export type GroupProperties = z.infer<typeof GroupPropertiesSchema>;

const ElementBaseSchema = z.object({
  id: IdSchema,
  boardId: IdSchema,
  x: CoordinateSchema,
  y: CoordinateSchema,
  width: DimensionSchema,
  height: DimensionSchema,
  /** Degrees in [0, 360), clockwise, around the top-left corner. */
  rotation: z.number().min(0).lt(360),
  orderKey: z
    .string()
    .min(1)
    .max(ORDER_KEY_MAX_LENGTH)
    .regex(/^[0-9A-Za-z]+$/),
  opacity: z.number().min(0).max(1),
  locked: z.boolean(),
  visible: z.boolean(),
  parentId: IdSchema.nullable(),
  version: z.number().int().positive(),
  createdBy: IdSchema,
  updatedBy: IdSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  deletedAt: z.iso.datetime().nullable(),
});

export const StickyNoteElementSchema = ElementBaseSchema.extend({
  type: z.literal('STICKY_NOTE'),
  properties: StickyNotePropertiesSchema,
});
export const TextElementSchema = ElementBaseSchema.extend({
  type: z.literal('TEXT'),
  properties: TextPropertiesSchema,
});
export const ShapeElementSchema = ElementBaseSchema.extend({
  type: ShapeElementTypeSchema,
  properties: ShapePropertiesSchema,
});

export const ImageElementSchema = ElementBaseSchema.extend({
  type: z.literal('IMAGE'),
  properties: ImagePropertiesSchema,
});
export const LinkElementSchema = ElementBaseSchema.extend({
  type: z.literal('LINK'),
  properties: LinkPropertiesSchema,
});
export const EntityElementSchema = ElementBaseSchema.extend({
  type: z.literal('ENTITY'),
  properties: EntityPropertiesSchema,
});
export const UmlClassElementSchema = ElementBaseSchema.extend({
  type: z.literal('UML_CLASS'),
  properties: UmlClassPropertiesSchema,
});
export const LifelineElementSchema = ElementBaseSchema.extend({
  type: z.literal('LIFELINE'),
  properties: LifelinePropertiesSchema,
});
export const FreehandElementSchema = ElementBaseSchema.extend({
  type: z.literal('FREEHAND'),
  properties: FreehandPropertiesSchema,
});
/** Geometry (x, y, width, height) is the bounding box of the endpoints, kept in sync by the editor. */
export const ConnectorElementSchema = ElementBaseSchema.extend({
  type: z.literal('CONNECTOR'),
  properties: ConnectorPropertiesSchema,
});
export const FrameElementSchema = ElementBaseSchema.extend({
  type: z.literal('FRAME'),
  properties: FramePropertiesSchema,
});
/** Geometry is the bounding box of the members, kept in sync by the editor. */
export const GroupElementSchema = ElementBaseSchema.extend({
  type: z.literal('GROUP'),
  properties: GroupPropertiesSchema,
});

export const CanvasElementSchema = z
  .discriminatedUnion('type', [
    StickyNoteElementSchema,
    TextElementSchema,
    ShapeElementSchema,
    ImageElementSchema,
    LinkElementSchema,
    EntityElementSchema,
    UmlClassElementSchema,
    LifelineElementSchema,
    FreehandElementSchema,
    ConnectorElementSchema,
    FrameElementSchema,
    GroupElementSchema,
  ])
  .superRefine((element, ctx) => {
    const min = ELEMENT_MIN_SIZE[element.type];
    if (element.width < min.width || element.height < min.height) {
      ctx.addIssue({
        code: 'custom',
        path: ['width'],
        message: `${element.type} must be at least ${min.width}×${min.height}`,
      });
    }
  });

export type StickyNoteElement = z.infer<typeof StickyNoteElementSchema>;
export type TextElement = z.infer<typeof TextElementSchema>;
export type ShapeElement = z.infer<typeof ShapeElementSchema>;
export type ImageElement = z.infer<typeof ImageElementSchema>;
export type LinkElement = z.infer<typeof LinkElementSchema>;
export type EntityElement = z.infer<typeof EntityElementSchema>;
export type UmlClassElement = z.infer<typeof UmlClassElementSchema>;
export type LifelineElement = z.infer<typeof LifelineElementSchema>;
export type FreehandElement = z.infer<typeof FreehandElementSchema>;
export type ConnectorElement = z.infer<typeof ConnectorElementSchema>;
export type FrameElement = z.infer<typeof FrameElementSchema>;
export type GroupElement = z.infer<typeof GroupElementSchema>;
export type CanvasElement = z.infer<typeof CanvasElementSchema>;

/** Element properties by type, for type-safe updates. */
export type ElementProperties = CanvasElement['properties'];

/** Property schema per element type (server-side validation of merged partial updates, spec 10.13). */
export const ELEMENT_PROPERTIES_SCHEMAS: Readonly<Record<EditableElementType, z.ZodType>> = {
  STICKY_NOTE: StickyNotePropertiesSchema,
  TEXT: TextPropertiesSchema,
  RECTANGLE: ShapePropertiesSchema,
  ELLIPSE: ShapePropertiesSchema,
  DIAMOND: ShapePropertiesSchema,
  TRIANGLE: ShapePropertiesSchema,
  TERMINATOR: ShapePropertiesSchema,
  PARALLELOGRAM: ShapePropertiesSchema,
  SUBPROCESS: ShapePropertiesSchema,
  PREPARATION: ShapePropertiesSchema,
  FINAL_STATE: ShapePropertiesSchema,
  INTERMEDIATE_EVENT: ShapePropertiesSchema,
  GATEWAY_EXCLUSIVE: ShapePropertiesSchema,
  GATEWAY_PARALLEL: ShapePropertiesSchema,
  GATEWAY_INCLUSIVE: ShapePropertiesSchema,
  IMAGE: ImagePropertiesSchema,
  LINK: LinkPropertiesSchema,
  ENTITY: EntityPropertiesSchema,
  UML_CLASS: UmlClassPropertiesSchema,
  LIFELINE: LifelinePropertiesSchema,
  FREEHAND: FreehandPropertiesSchema,
  CONNECTOR: ConnectorPropertiesSchema,
  FRAME: FramePropertiesSchema,
  GROUP: GroupPropertiesSchema,
};
