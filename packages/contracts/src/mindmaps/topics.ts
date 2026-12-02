import { z } from 'zod';

import { OrderKeySchema } from '../canvas/operations.js';
import { IdSchema, RevisionSchema } from '../common/ids.js';
import { MindMapLayoutSchema, TopicSideSchema } from '../enums/mindmap.js';

export const TOPIC_TITLE_MAX_LENGTH = 2000;
export const MAX_TOPICS_PER_MAP = 10000;

/** A mind map topic. The root topic has `id === boardId`. The title may be empty (the UI shows a placeholder). */
export const MindMapTopicSchema = z.object({
  id: IdSchema,
  boardId: IdSchema,
  parentId: IdSchema.nullable(),
  orderKey: OrderKeySchema,
  side: TopicSideSchema.nullable(),
  title: z.string().max(TOPIC_TITLE_MAX_LENGTH),
  version: z.number().int().min(1),
  createdBy: IdSchema,
  updatedBy: IdSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  deletedAt: z.iso.datetime().nullable(),
});
export type MindMapTopic = z.infer<typeof MindMapTopicSchema>;

export const MindMapSettingsSchema = z.object({
  layout: MindMapLayoutSchema,
  version: z.number().int().min(1),
});
export type MindMapSettings = z.infer<typeof MindMapSettingsSchema>;

/** Consistent mind map state at one revision. Live topics only. */
export const MindMapSnapshotSchema = z.object({
  boardId: IdSchema,
  revision: RevisionSchema,
  settings: MindMapSettingsSchema,
  topics: z.array(MindMapTopicSchema),
});
export type MindMapSnapshot = z.infer<typeof MindMapSnapshotSchema>;
