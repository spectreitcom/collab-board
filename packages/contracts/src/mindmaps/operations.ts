import { z } from 'zod';

import { WebUrlSchema } from '../canvas/embeds.js';
import { ClientIdSchema, MAX_OPERATIONS_PAGE, OrderKeySchema } from '../canvas/operations.js';
import { ErrorResponseSchema } from '../common/errors.js';
import { IdSchema, RevisionSchema } from '../common/ids.js';
import {
  BackgroundPatternSchema,
  BranchColoringSchema,
  LineStyleSchema,
  MapFontFamilySchema,
  MapLineWidthSchema,
  MapSpacingSchema,
  MindMapLayoutSchema,
  ThemeIdSchema,
  TopicSideSchema,
} from '../enums/mindmap.js';
import { TopicMarkersSchema } from './markers.js';
import {
  MindMapSettingsSchema,
  MindMapTopicSchema,
  TOPIC_TITLE_MAX_LENGTH,
  TopicImageSchema,
  TopicLabelsSchema,
  TopicNoteSchema,
  TopicStyleSchema,
} from './topics.js';

/** Maximum operations in one mind map batch. */
export const MAX_MINDMAP_OPERATIONS_PER_BATCH = 200;

const TitleSchema = z.string().max(TOPIC_TITLE_MAX_LENGTH);
const VersionSchema = z.number().int().positive();
const ExistingTopic = { topicId: IdSchema, expectedVersion: VersionSchema };

/** Changed fields of a topic. `style` replaces the whole style object. */
export const TopicChangesSchema = z
  .strictObject({
    title: TitleSchema,
    note: TopicNoteSchema,
    markers: TopicMarkersSchema,
    labels: TopicLabelsSchema,
    hyperlink: WebUrlSchema.nullable(),
    image: TopicImageSchema.nullable(),
    style: TopicStyleSchema,
  })
  .partial()
  .refine((changes) => Object.keys(changes).length > 0, { message: 'No changes' });
export type TopicChanges = z.infer<typeof TopicChangesSchema>;

export const MapChangesSchema = z
  .strictObject({
    layout: MindMapLayoutSchema,
    theme: ThemeIdSchema,
    branchColoring: BranchColoringSchema,
    lineStyle: LineStyleSchema,
    spacing: MapSpacingSchema,
    lineWidth: MapLineWidthSchema,
    taperedBranches: z.boolean(),
    fontFamily: MapFontFamilySchema,
    backgroundPattern: BackgroundPatternSchema,
  })
  .partial()
  .refine((changes) => Object.keys(changes).length > 0, { message: 'No changes' });
export type MapChanges = z.infer<typeof MapChangesSchema>;

export const AddTopicOperationSchema = z.strictObject({
  type: z.literal('ADD_TOPIC'),
  topicId: IdSchema,
  payload: z.strictObject({
    parentId: IdSchema.nullable(),
    orderKey: OrderKeySchema,
    side: TopicSideSchema.nullable(),
    title: TitleSchema,
  }),
});

export const UpdateTopicOperationSchema = z.strictObject({
  type: z.literal('UPDATE_TOPIC'),
  ...ExistingTopic,
  payload: z.strictObject({ changes: TopicChangesSchema }),
});

export const MoveTopicOperationSchema = z.strictObject({
  type: z.literal('MOVE_TOPIC'),
  ...ExistingTopic,
  payload: z.strictObject({
    parentId: IdSchema.nullable(),
    orderKey: OrderKeySchema,
    side: TopicSideSchema.nullable(),
  }),
});

export const DeleteTopicOperationSchema = z.strictObject({
  type: z.literal('DELETE_TOPIC'),
  ...ExistingTopic,
  payload: z.strictObject({}),
});

export const RestoreTopicOperationSchema = z.strictObject({
  type: z.literal('RESTORE_TOPIC'),
  ...ExistingTopic,
  payload: z.strictObject({}),
});

export const UpdateMapOperationSchema = z.strictObject({
  type: z.literal('UPDATE_MAP'),
  expectedVersion: VersionSchema,
  payload: z.strictObject({ changes: MapChangesSchema }),
});

export const MindMapOperationSchema = z.discriminatedUnion('type', [
  AddTopicOperationSchema,
  UpdateTopicOperationSchema,
  MoveTopicOperationSchema,
  DeleteTopicOperationSchema,
  RestoreTopicOperationSchema,
  UpdateMapOperationSchema,
]);
export type MindMapOperation = z.infer<typeof MindMapOperationSchema>;
export type MindMapOperationType = MindMapOperation['type'];

/** A batch of mind map operations; applied atomically, idempotent by `operationId`. */
export const MindMapOperationRequestSchema = z.strictObject({
  operationId: IdSchema,
  boardId: IdSchema,
  clientId: ClientIdSchema,
  baseRevision: RevisionSchema,
  operations: z.array(MindMapOperationSchema).min(1).max(MAX_MINDMAP_OPERATIONS_PER_BATCH),
});
export type MindMapOperationRequest = z.infer<typeof MindMapOperationRequestSchema>;

/** The server adjusted a topic: it was reattached to another parent or its move was rejected. */
export const TopicResolutionSchema = z.object({
  topicId: IdSchema,
  kind: z.enum(['REATTACHED', 'MOVE_REJECTED']),
  parentId: IdSchema.nullable(),
});
export type TopicResolution = z.infer<typeof TopicResolutionSchema>;

/** Result of a committed batch. `topics` holds every changed topic, soft-deleted ones included. */
export const MindMapOperationResultSchema = z.object({
  operationId: IdSchema,
  revision: RevisionSchema,
  topics: z.array(MindMapTopicSchema),
  settings: MindMapSettingsSchema.nullable(),
  resolutions: z.array(TopicResolutionSchema),
  duplicate: z.boolean(),
});
export type MindMapOperationResult = z.infer<typeof MindMapOperationResultSchema>;

export const CommittedMindMapOperationSchema = z.object({
  operationId: IdSchema,
  revision: RevisionSchema,
  actorId: IdSchema,
  clientId: ClientIdSchema,
  operations: z.array(MindMapOperationSchema),
  topics: z.array(MindMapTopicSchema),
  settings: MindMapSettingsSchema.nullable(),
  createdAt: z.iso.datetime(),
});
export type CommittedMindMapOperation = z.infer<typeof CommittedMindMapOperationSchema>;

export const MindMapChangesQuerySchema = z.object({
  afterRevision: RevisionSchema,
  limit: z.coerce.number().int().min(1).max(MAX_OPERATIONS_PAGE).optional(),
});
export type MindMapChangesQuery = z.infer<typeof MindMapChangesQuerySchema>;

export const MindMapChangesResponseSchema = z.object({
  boardId: IdSchema,
  revision: RevisionSchema,
  operations: z.array(CommittedMindMapOperationSchema),
  hasMore: z.boolean(),
});
export type MindMapChangesResponse = z.infer<typeof MindMapChangesResponseSchema>;

/** Authoritative state of a target whose expected version did not match (null: it does not exist). */
export const MindMapConflictSchema = z.object({
  target: z.enum(['TOPIC', 'MAP']),
  id: IdSchema,
  current: z.union([MindMapTopicSchema, MindMapSettingsSchema]).nullable(),
});
export type MindMapConflict = z.infer<typeof MindMapConflictSchema>;

export const MindMapConflictResponseSchema = ErrorResponseSchema.extend({
  conflicts: z.array(MindMapConflictSchema),
});
export type MindMapConflictResponse = z.infer<typeof MindMapConflictResponseSchema>;
