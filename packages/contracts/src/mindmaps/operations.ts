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
  BoundaryTitleSchema,
  MapPointSchema,
  MindMapBoundarySchema,
  MindMapRelationshipSchema,
  MindMapSummarySchema,
  RangeMemberIdsSchema,
  distinctEndpoints,
  RelationshipArrowSchema,
  RelationshipControlsSchema,
  RelationshipLabelSchema,
} from './structure.js';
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

/**
 * `parentId: null` + `floatingPosition` detaches (or repositions) a floating topic; a parent attaches it.
 * `floatingPosition` defaults to `null` so MM2 payloads keep parsing.
 */
export const MoveTopicOperationSchema = z.strictObject({
  type: z.literal('MOVE_TOPIC'),
  ...ExistingTopic,
  payload: z
    .strictObject({
      parentId: IdSchema.nullable(),
      orderKey: OrderKeySchema,
      side: TopicSideSchema.nullable(),
      floatingPosition: MapPointSchema.nullable().default(null),
    })
    .refine((payload) => payload.floatingPosition === null || payload.parentId === null, {
      message: 'A floating position needs parentId null',
      path: ['floatingPosition'],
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

const ExistingRelationship = { relationshipId: IdSchema, expectedVersion: VersionSchema };
const ExistingBoundary = { boundaryId: IdSchema, expectedVersion: VersionSchema };
const ExistingSummary = { summaryId: IdSchema, expectedVersion: VersionSchema };
const hasChanges = (changes: object): boolean => Object.keys(changes).length > 0;

export const RelationshipChangesSchema = z
  .strictObject({
    label: RelationshipLabelSchema,
    controls: RelationshipControlsSchema,
    startArrow: RelationshipArrowSchema,
    endArrow: RelationshipArrowSchema,
  })
  .partial()
  .refine(hasChanges, { message: 'No changes' });

export const BoundaryChangesSchema = z
  .strictObject({ title: BoundaryTitleSchema, memberIds: RangeMemberIdsSchema })
  .partial()
  .refine(hasChanges, { message: 'No changes' });

export const SummaryChangesSchema = z.strictObject({ memberIds: RangeMemberIdsSchema });

export const AddRelationshipOperationSchema = z.strictObject({
  type: z.literal('ADD_RELATIONSHIP'),
  relationshipId: IdSchema,
  payload: z
    .strictObject({
      fromTopicId: IdSchema,
      toTopicId: IdSchema,
      label: RelationshipLabelSchema,
      controls: RelationshipControlsSchema,
      startArrow: RelationshipArrowSchema,
      endArrow: RelationshipArrowSchema,
    })
    .refine(...distinctEndpoints),
});

export const UpdateRelationshipOperationSchema = z.strictObject({
  type: z.literal('UPDATE_RELATIONSHIP'),
  ...ExistingRelationship,
  payload: z.strictObject({ changes: RelationshipChangesSchema }),
});

export const DeleteRelationshipOperationSchema = z.strictObject({
  type: z.literal('DELETE_RELATIONSHIP'),
  ...ExistingRelationship,
  payload: z.strictObject({}),
});

export const RestoreRelationshipOperationSchema = z.strictObject({
  type: z.literal('RESTORE_RELATIONSHIP'),
  ...ExistingRelationship,
  payload: z.strictObject({}),
});

export const AddBoundaryOperationSchema = z.strictObject({
  type: z.literal('ADD_BOUNDARY'),
  boundaryId: IdSchema,
  payload: z.strictObject({
    parentTopicId: IdSchema,
    memberIds: RangeMemberIdsSchema,
    title: BoundaryTitleSchema,
  }),
});

export const UpdateBoundaryOperationSchema = z.strictObject({
  type: z.literal('UPDATE_BOUNDARY'),
  ...ExistingBoundary,
  payload: z.strictObject({ changes: BoundaryChangesSchema }),
});

export const DeleteBoundaryOperationSchema = z.strictObject({
  type: z.literal('DELETE_BOUNDARY'),
  ...ExistingBoundary,
  payload: z.strictObject({}),
});

export const RestoreBoundaryOperationSchema = z.strictObject({
  type: z.literal('RESTORE_BOUNDARY'),
  ...ExistingBoundary,
  payload: z.strictObject({}),
});

/** Also creates the summary topic `topicId` (with `title`). */
export const AddSummaryOperationSchema = z.strictObject({
  type: z.literal('ADD_SUMMARY'),
  summaryId: IdSchema,
  payload: z.strictObject({
    parentTopicId: IdSchema,
    memberIds: RangeMemberIdsSchema,
    topicId: IdSchema,
    title: TitleSchema,
  }),
});

export const UpdateSummaryOperationSchema = z.strictObject({
  type: z.literal('UPDATE_SUMMARY'),
  ...ExistingSummary,
  payload: z.strictObject({ changes: SummaryChangesSchema }),
});

/** Also deletes the summary topic subtree. */
export const DeleteSummaryOperationSchema = z.strictObject({
  type: z.literal('DELETE_SUMMARY'),
  ...ExistingSummary,
  payload: z.strictObject({}),
});

/** Also restores the summary topic only; its descendants are restored by their own `RESTORE_TOPIC`. */
export const RestoreSummaryOperationSchema = z.strictObject({
  type: z.literal('RESTORE_SUMMARY'),
  ...ExistingSummary,
  payload: z.strictObject({}),
});

export const MindMapOperationSchema = z.discriminatedUnion('type', [
  AddTopicOperationSchema,
  UpdateTopicOperationSchema,
  MoveTopicOperationSchema,
  DeleteTopicOperationSchema,
  RestoreTopicOperationSchema,
  UpdateMapOperationSchema,
  AddRelationshipOperationSchema,
  UpdateRelationshipOperationSchema,
  DeleteRelationshipOperationSchema,
  RestoreRelationshipOperationSchema,
  AddBoundaryOperationSchema,
  UpdateBoundaryOperationSchema,
  DeleteBoundaryOperationSchema,
  RestoreBoundaryOperationSchema,
  AddSummaryOperationSchema,
  UpdateSummaryOperationSchema,
  DeleteSummaryOperationSchema,
  RestoreSummaryOperationSchema,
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

/**
 * The server adjusted something while applying a batch: a topic was reattached or its move rejected, a relationship
 * lost an endpoint and was dropped, or a boundary/summary range was normalised (members removed or merged).
 */
export const TopicResolutionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('REATTACHED'),
    topicId: IdSchema,
    parentId: IdSchema.nullable(),
  }),
  z.object({
    kind: z.literal('MOVE_REJECTED'),
    topicId: IdSchema,
    parentId: IdSchema.nullable(),
  }),
  z.object({ kind: z.literal('RELATIONSHIP_DROPPED'), relationshipId: IdSchema }),
  z.object({ kind: z.literal('RANGE_NORMALISED'), rangeId: IdSchema }),
]);
export type TopicResolution = z.infer<typeof TopicResolutionSchema>;

/** Result of a committed batch. Holds every changed topic, relationship, boundary and summary, soft-deleted ones included. */
export const MindMapOperationResultSchema = z.object({
  operationId: IdSchema,
  revision: RevisionSchema,
  topics: z.array(MindMapTopicSchema),
  relationships: z.array(MindMapRelationshipSchema).default([]),
  boundaries: z.array(MindMapBoundarySchema).default([]),
  summaries: z.array(MindMapSummarySchema).default([]),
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
  relationships: z.array(MindMapRelationshipSchema).default([]),
  boundaries: z.array(MindMapBoundarySchema).default([]),
  summaries: z.array(MindMapSummarySchema).default([]),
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
export const MindMapConflictSchema = z.discriminatedUnion('target', [
  z.object({ target: z.literal('TOPIC'), id: IdSchema, current: MindMapTopicSchema.nullable() }),
  z.object({ target: z.literal('MAP'), id: IdSchema, current: MindMapSettingsSchema.nullable() }),
  z.object({
    target: z.literal('RELATIONSHIP'),
    id: IdSchema,
    current: MindMapRelationshipSchema.nullable(),
  }),
  z.object({
    target: z.literal('BOUNDARY'),
    id: IdSchema,
    current: MindMapBoundarySchema.nullable(),
  }),
  z.object({
    target: z.literal('SUMMARY'),
    id: IdSchema,
    current: MindMapSummarySchema.nullable(),
  }),
]);
export type MindMapConflict = z.infer<typeof MindMapConflictSchema>;

export const MindMapConflictResponseSchema = ErrorResponseSchema.extend({
  conflicts: z.array(MindMapConflictSchema),
});
export type MindMapConflictResponse = z.infer<typeof MindMapConflictResponseSchema>;
