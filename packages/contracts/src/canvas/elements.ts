import { z } from 'zod';

import { IdSchema } from '../common/ids.js';

/*
 * Canvas element contracts (spec sections 10.3–10.5). Shared by the editor (local model since Phase 4) and the
 * API (persistence from Phase 5). The union grows with each element type the editor supports; types not listed
 * here (lines, connectors, freehand, images, frames, groups, links) arrive in later phases.
 */

/** Board-space coordinates are limited to keep numbers well inside double precision. */
export const COORDINATE_LIMIT = 1_000_000;
export const ELEMENT_MAX_SIZE = 100_000;
export const ELEMENT_TEXT_MAX_LENGTH = 10_000;
export const ORDER_KEY_MAX_LENGTH = 128;

export const ShapeElementTypeSchema = z.enum(['RECTANGLE', 'ELLIPSE', 'DIAMOND', 'TRIANGLE']);
export type ShapeElementType = z.infer<typeof ShapeElementTypeSchema>;

/** Element types the editor can create today. */
export const EditableElementTypeSchema = z.enum([
  'STICKY_NOTE',
  'TEXT',
  ...ShapeElementTypeSchema.options,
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

export const CanvasElementSchema = z
  .discriminatedUnion('type', [StickyNoteElementSchema, TextElementSchema, ShapeElementSchema])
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
export type CanvasElement = z.infer<typeof CanvasElementSchema>;

/** Element properties by type, for type-safe updates. */
export type ElementProperties = CanvasElement['properties'];
