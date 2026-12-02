import { z } from 'zod';

import { IdSchema } from '../common/ids.js';
import { VideoEmbedSchema, WebUrlSchema } from './embeds.js';

/*
 * Canvas element contracts (spec sections 10.3–10.8). Shared by the editor (local model since Phase 4) and the
 * API (persistence from Phase 5). The union grows with each element type the editor supports; types not listed
 * here (lines, arrows, frames, groups) arrive in later phases.
 */

/** Board-space coordinates are limited to keep numbers well inside double precision. */
export const COORDINATE_LIMIT = 1_000_000;
export const ELEMENT_MAX_SIZE = 100_000;
export const ELEMENT_TEXT_MAX_LENGTH = 10_000;
export const ORDER_KEY_MAX_LENGTH = 128;
/** Spec 10.7: "Validate the maximum number of points" (pairs of x, y). */
export const FREEHAND_MAX_POINTS = 5_000;
export const CONNECTOR_MAX_WAYPOINTS = 100;

export const ShapeElementTypeSchema = z.enum(['RECTANGLE', 'ELLIPSE', 'DIAMOND', 'TRIANGLE']);
export type ShapeElementType = z.infer<typeof ShapeElementTypeSchema>;

/** Element types the editor can create today. */
export const EditableElementTypeSchema = z.enum([
  'STICKY_NOTE',
  'TEXT',
  ...ShapeElementTypeSchema.options,
  'IMAGE',
  'LINK',
  'FREEHAND',
  'CONNECTOR',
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
  IMAGE: { width: 16, height: 16 },
  LINK: { width: 160, height: 60 },
  // Strokes and connectors take the size of their points; a straight horizontal line is 1 unit high.
  FREEHAND: { width: 1, height: 1 },
  CONNECTOR: { width: 1, height: 1 },
};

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

export const TextPropertiesSchema = z.object({
  text: TextContentSchema,
  color: ColorSchema,
  fontFamily: FontFamilySchema,
  fontSize: FontSizeSchema,
  textAlign: TextAlignSchema,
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
  anchor: ConnectorAnchorSchema,
  x: CoordinateSchema,
  y: CoordinateSchema,
});
export type ConnectorEndpoint = z.infer<typeof ConnectorEndpointSchema>;

export const ArrowheadSchema = z.enum(['none', 'arrow']);
export type Arrowhead = z.infer<typeof ArrowheadSchema>;

export const ConnectorPropertiesSchema = z
  .object({
    source: ConnectorEndpointSchema,
    target: ConnectorEndpointSchema,
    /** MVP: straight connectors (spec 10.6); orthogonal and curved routing come later. */
    routing: z.literal('straight'),
    strokeColor: ColorSchema,
    strokeWidth: z.number().min(1).max(32),
    strokeStyle: BorderStyleSchema,
    startArrowhead: ArrowheadSchema,
    endArrowhead: ArrowheadSchema,
    /** Intermediate points (world coordinates) for future routings; empty for straight connectors. */
    points: z
      .array(z.object({ x: CoordinateSchema, y: CoordinateSchema }))
      .max(CONNECTOR_MAX_WAYPOINTS),
  })
  .refine((c) => c.source.elementId === null || c.source.elementId !== c.target.elementId, {
    message: 'A connector cannot connect an element to itself',
    path: ['target'],
  });
export type ConnectorProperties = z.infer<typeof ConnectorPropertiesSchema>;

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
export const FreehandElementSchema = ElementBaseSchema.extend({
  type: z.literal('FREEHAND'),
  properties: FreehandPropertiesSchema,
});
/** Geometry (x, y, width, height) is the bounding box of the endpoints, kept in sync by the editor. */
export const ConnectorElementSchema = ElementBaseSchema.extend({
  type: z.literal('CONNECTOR'),
  properties: ConnectorPropertiesSchema,
});

export const CanvasElementSchema = z
  .discriminatedUnion('type', [
    StickyNoteElementSchema,
    TextElementSchema,
    ShapeElementSchema,
    ImageElementSchema,
    LinkElementSchema,
    FreehandElementSchema,
    ConnectorElementSchema,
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
export type FreehandElement = z.infer<typeof FreehandElementSchema>;
export type ConnectorElement = z.infer<typeof ConnectorElementSchema>;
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
  IMAGE: ImagePropertiesSchema,
  LINK: LinkPropertiesSchema,
  FREEHAND: FreehandPropertiesSchema,
  CONNECTOR: ConnectorPropertiesSchema,
};
