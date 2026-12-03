import { z } from 'zod';

import { IdSchema } from '../common/ids.js';

/** Live relationships allowed in one map. */
export const MAX_RELATIONSHIPS_PER_MAP = 1000;
export const RELATIONSHIP_LABEL_MAX_LENGTH = 200;
export const BOUNDARY_TITLE_MAX_LENGTH = 200;
/** A boundary or summary covers 1..MAX_RANGE_MEMBERS sibling topics. */
export const MIN_RANGE_MEMBERS = 1;
export const MAX_RANGE_MEMBERS = 500;

export const RelationshipArrowSchema = z.enum(['NONE', 'ARROW']);
export type RelationshipArrow = z.infer<typeof RelationshipArrowSchema>;

/** A point or offset in map coordinates. */
export const MapPointSchema = z.strictObject({ x: z.number().finite(), y: z.number().finite() });
export type MapPoint = z.infer<typeof MapPointSchema>;

/** Offset of a Bezier control point from its anchor topic. */
export const ControlOffsetSchema = z.strictObject({
  dx: z.number().finite(),
  dy: z.number().finite(),
});
export type ControlOffset = z.infer<typeof ControlOffsetSchema>;

/** Control offsets: the first belongs to the source end, the second to the target end. */
export const RelationshipControlsSchema = z.tuple([ControlOffsetSchema, ControlOffsetSchema]);
export type RelationshipControls = z.infer<typeof RelationshipControlsSchema>;

export const RelationshipLabelSchema = z.string().max(RELATIONSHIP_LABEL_MAX_LENGTH);
export const BoundaryTitleSchema = z.string().max(BOUNDARY_TITLE_MAX_LENGTH);
export const RangeMemberIdsSchema = z
  .array(IdSchema)
  .min(MIN_RANGE_MEMBERS)
  .max(MAX_RANGE_MEMBERS)
  .refine((ids) => new Set(ids).size === ids.length, { message: 'Members must be unique' });

/** Refinement arguments shared by every schema with `fromTopicId` / `toTopicId`. */
export const distinctEndpoints = [
  (value: { fromTopicId: string; toTopicId: string }): boolean =>
    value.fromTopicId !== value.toTopicId,
  { message: 'A relationship needs two different topics', path: ['toTopicId'] as string[] },
] as const;

const lifecycle = {
  version: z.number().int().min(1),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  deletedAt: z.iso.datetime().nullable(),
};

/** A free link between two topics (not part of the tree). */
export const MindMapRelationshipSchema = z
  .object({
    id: IdSchema,
    boardId: IdSchema,
    fromTopicId: IdSchema,
    toTopicId: IdSchema,
    label: RelationshipLabelSchema.default(''),
    controls: RelationshipControlsSchema,
    startArrow: RelationshipArrowSchema.default('NONE'),
    endArrow: RelationshipArrowSchema.default('ARROW'),
    ...lifecycle,
  })
  .refine(...distinctEndpoints);
export type MindMapRelationship = z.infer<typeof MindMapRelationshipSchema>;

/** A boundary drawn around sibling topics of one parent. */
export const MindMapBoundarySchema = z.object({
  id: IdSchema,
  boardId: IdSchema,
  parentTopicId: IdSchema,
  memberIds: RangeMemberIdsSchema,
  title: BoundaryTitleSchema.default(''),
  ...lifecycle,
});
export type MindMapBoundary = z.infer<typeof MindMapBoundarySchema>;

/** A summary over sibling topics; its text lives in the summary topic `topicId`. */
export const MindMapSummarySchema = z.object({
  id: IdSchema,
  boardId: IdSchema,
  parentTopicId: IdSchema,
  memberIds: RangeMemberIdsSchema,
  topicId: IdSchema,
  ...lifecycle,
});
export type MindMapSummary = z.infer<typeof MindMapSummarySchema>;
