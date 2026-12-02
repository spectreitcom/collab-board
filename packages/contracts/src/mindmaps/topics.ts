import { z } from 'zod';

import { ColorSchema } from '../canvas/elements.js';
import { WebUrlSchema } from '../canvas/embeds.js';
import { OrderKeySchema } from '../canvas/operations.js';
import { IdSchema, RevisionSchema } from '../common/ids.js';
import {
  BranchColoringSchema,
  LineStyleSchema,
  MindMapLayoutSchema,
  ThemeIdSchema,
  TopicShapeSchema,
  TopicSideSchema,
} from '../enums/mindmap.js';
import { TopicMarkersSchema } from './markers.js';

export const TOPIC_TITLE_MAX_LENGTH = 2000;
export const MAX_TOPICS_PER_MAP = 10000;
export const TOPIC_NOTE_MAX_LENGTH = 20000;
export const MAX_LABELS_PER_TOPIC = 10;
export const LABEL_MAX_LENGTH = 40;
export const TOPIC_FONT_SIZE_MIN = 8;
export const TOPIC_FONT_SIZE_MAX = 48;
export const TOPIC_IMAGE_WIDTH_MIN = 16;
export const TOPIC_IMAGE_WIDTH_MAX = 2000;

export const TopicNoteSchema = z.string().max(TOPIC_NOTE_MAX_LENGTH);

/** Labels: trimmed, non-empty, unique ignoring case. */
export const TopicLabelsSchema = z
  .array(z.string().trim().min(1).max(LABEL_MAX_LENGTH))
  .max(MAX_LABELS_PER_TOPIC)
  .refine((labels) => new Set(labels.map((label) => label.toLowerCase())).size === labels.length, {
    message: 'Labels must be unique',
  });

/** Topic image: an asset and its display width in pixels (height follows the aspect ratio). */
export const TopicImageSchema = z.strictObject({
  assetId: IdSchema,
  width: z.number().int().min(TOPIC_IMAGE_WIDTH_MIN).max(TOPIC_IMAGE_WIDTH_MAX),
});
export type TopicImage = z.infer<typeof TopicImageSchema>;

/** Optional per-topic style overrides. */
export const TopicStyleSchema = z.strictObject({
  fillColor: ColorSchema.optional(),
  shape: TopicShapeSchema.optional(),
  borderColor: ColorSchema.optional(),
  textColor: ColorSchema.optional(),
  fontSize: z.number().int().min(TOPIC_FONT_SIZE_MIN).max(TOPIC_FONT_SIZE_MAX).optional(),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
});
export type TopicStyle = z.infer<typeof TopicStyleSchema>;

/** A mind map topic. The root topic has `id === boardId`. The title may be empty (the UI shows a placeholder). */
export const MindMapTopicSchema = z.object({
  id: IdSchema,
  boardId: IdSchema,
  parentId: IdSchema.nullable(),
  orderKey: OrderKeySchema,
  side: TopicSideSchema.nullable(),
  title: z.string().max(TOPIC_TITLE_MAX_LENGTH),
  note: TopicNoteSchema.default(''),
  markers: TopicMarkersSchema.default([]),
  labels: TopicLabelsSchema.default([]),
  hyperlink: WebUrlSchema.nullable().default(null),
  image: TopicImageSchema.nullable().default(null),
  style: TopicStyleSchema.default({}),
  version: z.number().int().min(1),
  createdBy: IdSchema,
  updatedBy: IdSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  deletedAt: z.iso.datetime().nullable(),
});
export type MindMapTopic = z.infer<typeof MindMapTopicSchema>;

/** Content fields of a new, empty topic (what the schema defaults produce). */
export function emptyTopicContent(): Pick<
  MindMapTopic,
  'note' | 'markers' | 'labels' | 'hyperlink' | 'image' | 'style'
> {
  return { note: '', markers: [], labels: [], hyperlink: null, image: null, style: {} };
}

export const MindMapSettingsSchema = z.object({
  layout: MindMapLayoutSchema,
  theme: ThemeIdSchema.default('default'),
  branchColoring: BranchColoringSchema.default('NONE'),
  lineStyle: LineStyleSchema.default('CURVED'),
  version: z.number().int().min(1),
});
export type MindMapSettings = z.infer<typeof MindMapSettingsSchema>;

/** Appearance settings of a map that was never styled (what the schema defaults produce). */
export const DEFAULT_MAP_APPEARANCE = {
  theme: 'default',
  branchColoring: 'NONE',
  lineStyle: 'CURVED',
} as const satisfies Pick<MindMapSettings, 'theme' | 'branchColoring' | 'lineStyle'>;

/** Consistent mind map state at one revision. Live topics only. */
export const MindMapSnapshotSchema = z.object({
  boardId: IdSchema,
  revision: RevisionSchema,
  settings: MindMapSettingsSchema,
  topics: z.array(MindMapTopicSchema),
});
export type MindMapSnapshot = z.infer<typeof MindMapSnapshotSchema>;
