import { z } from 'zod';

import { ErrorResponseSchema } from '../common/errors.js';
import { IdSchema, RevisionSchema } from '../common/ids.js';
import {
  COORDINATE_LIMIT,
  CanvasElementSchema,
  ConnectorElementSchema,
  ELEMENT_MAX_SIZE,
  ELEMENT_MIN_SIZE,
  FrameElementSchema,
  FreehandElementSchema,
  GroupElementSchema,
  ImageElementSchema,
  EntityElementSchema,
  UmlClassElementSchema,
  LifelineElementSchema,
  LinkElementSchema,
  ORDER_KEY_MAX_LENGTH,
  ShapeElementSchema,
  StickyNoteElementSchema,
  TextElementSchema,
} from './elements.js';

/*
 * Canvas operations (spec sections 10.10, 11 "Operation Contract", 15). A batch of element operations is applied
 * atomically and receives one board revision. The same contract is used by REST (Phase 5) and WebSocket (Phase 6).
 */

/** Spec 11 "Limit operations per request". */
export const MAX_OPERATIONS_PER_BATCH = 200;
/** Page size limit for `GET /boards/:id/operations`. */
export const MAX_OPERATIONS_PAGE = 500;

const CoordinateSchema = z.number().min(-COORDINATE_LIMIT).max(COORDINATE_LIMIT);
const DimensionSchema = z.number().positive().max(ELEMENT_MAX_SIZE);
const RotationSchema = z.number().min(0).lt(360);
export const OrderKeySchema = z
  .string()
  .min(1)
  .max(ORDER_KEY_MAX_LENGTH)
  .regex(/^[0-9A-Za-z]+$/);
export const ElementVersionSchema = z.number().int().positive();

/** Fields assigned by the server: the board comes from the URL, authors from the session (spec 11). */
const SERVER_FIELDS = {
  boardId: true,
  version: true,
  createdBy: true,
  updatedBy: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
} as const;

/** A new element as submitted by a client (`CREATE_ELEMENT`). */
export const CanvasElementDraftSchema = z
  .discriminatedUnion('type', [
    StickyNoteElementSchema.omit(SERVER_FIELDS),
    TextElementSchema.omit(SERVER_FIELDS),
    ShapeElementSchema.omit(SERVER_FIELDS),
    ImageElementSchema.omit(SERVER_FIELDS),
    LinkElementSchema.omit(SERVER_FIELDS),
    EntityElementSchema.omit(SERVER_FIELDS),
    UmlClassElementSchema.omit(SERVER_FIELDS),
    LifelineElementSchema.omit(SERVER_FIELDS),
    FreehandElementSchema.omit(SERVER_FIELDS),
    ConnectorElementSchema.omit(SERVER_FIELDS),
    FrameElementSchema.omit(SERVER_FIELDS),
    GroupElementSchema.omit(SERVER_FIELDS),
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
export type CanvasElementDraft = z.infer<typeof CanvasElementDraftSchema>;

/**
 * Changed fields of an existing element. `properties` is a partial update merged into the current properties; the
 * result is validated against the element type on the server.
 */
export const ElementChangesSchema = z
  .strictObject({
    x: CoordinateSchema,
    y: CoordinateSchema,
    width: DimensionSchema,
    height: DimensionSchema,
    rotation: RotationSchema,
    opacity: z.number().min(0).max(1),
    locked: z.boolean(),
    visible: z.boolean(),
    orderKey: OrderKeySchema,
    /** Moves the element into a group or frame, or out of it (null). */
    parentId: IdSchema.nullable(),
    properties: z.record(z.string(), z.unknown()),
  })
  .partial()
  .refine((changes) => Object.keys(changes).length > 0, { message: 'No changes' });
export type ElementChanges = z.infer<typeof ElementChangesSchema>;

const ExistingElement = { elementId: IdSchema, expectedVersion: ElementVersionSchema };

export const CreateElementOperationSchema = z
  .strictObject({
    type: z.literal('CREATE_ELEMENT'),
    elementId: IdSchema,
    payload: z.strictObject({ element: CanvasElementDraftSchema }),
  })
  .refine((op) => op.payload.element.id === op.elementId, {
    message: 'elementId must match the new element id',
    path: ['elementId'],
  });

export const UpdateElementOperationSchema = z.strictObject({
  type: z.literal('UPDATE_ELEMENT'),
  ...ExistingElement,
  payload: z.strictObject({ changes: ElementChangesSchema }),
});

export const MoveElementOperationSchema = z.strictObject({
  type: z.literal('MOVE_ELEMENT'),
  ...ExistingElement,
  payload: z.strictObject({ x: CoordinateSchema, y: CoordinateSchema }),
});

export const ResizeElementOperationSchema = z.strictObject({
  type: z.literal('RESIZE_ELEMENT'),
  ...ExistingElement,
  payload: z.strictObject({
    x: CoordinateSchema,
    y: CoordinateSchema,
    width: DimensionSchema,
    height: DimensionSchema,
  }),
});

/** Elements rotate around their top-left corner, so a rotation also moves the origin. */
export const RotateElementOperationSchema = z.strictObject({
  type: z.literal('ROTATE_ELEMENT'),
  ...ExistingElement,
  payload: z.strictObject({ x: CoordinateSchema, y: CoordinateSchema, rotation: RotationSchema }),
});

export const DeleteElementOperationSchema = z.strictObject({
  type: z.literal('DELETE_ELEMENT'),
  ...ExistingElement,
  payload: z.strictObject({}),
});

export const RestoreElementOperationSchema = z.strictObject({
  type: z.literal('RESTORE_ELEMENT'),
  ...ExistingElement,
  payload: z.strictObject({}),
});

export const ReorderElementOperationSchema = z.strictObject({
  type: z.literal('REORDER_ELEMENT'),
  ...ExistingElement,
  payload: z.strictObject({ orderKey: OrderKeySchema }),
});

/**
 * One change to one element (spec 11). `expectedVersion` (optimistic concurrency, spec 10.13) is required for every
 * operation on an existing element. Grouping is a batch that creates a GROUP element and sets the members'
 * `parentId`; ungrouping deletes the group and resets `parentId` (ADR-017).
 */
export const ElementOperationSchema = z.discriminatedUnion('type', [
  CreateElementOperationSchema,
  UpdateElementOperationSchema,
  MoveElementOperationSchema,
  ResizeElementOperationSchema,
  RotateElementOperationSchema,
  DeleteElementOperationSchema,
  RestoreElementOperationSchema,
  ReorderElementOperationSchema,
]);
export type ElementOperation = z.infer<typeof ElementOperationSchema>;
export type ElementOperationType = ElementOperation['type'];

/** Identifies the submitting editor instance (one per browser tab). */
export const ClientIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[0-9A-Za-z_-]+$/);

/**
 * A batch of element operations (spec 11 "BoardOperation"). Applied atomically; `operationId` makes it idempotent.
 * `baseRevision` is the revision the client last saw — informational: independent elements are still accepted when
 * the board moved on (spec 11 "Synchronization Strategy"). The actor comes from the session, never from the client.
 */
export const BoardOperationRequestSchema = z.strictObject({
  operationId: IdSchema,
  boardId: IdSchema,
  clientId: ClientIdSchema,
  baseRevision: RevisionSchema,
  operations: z.array(ElementOperationSchema).min(1).max(MAX_OPERATIONS_PER_BATCH),
});
export type BoardOperationRequest = z.infer<typeof BoardOperationRequestSchema>;

/** Result of a committed batch: the new revision and the state of every affected element (deleted ones too). */
export const BoardOperationResultSchema = z.object({
  operationId: IdSchema,
  revision: RevisionSchema,
  elements: z.array(CanvasElementSchema),
  /** True when the batch had already been committed earlier; the original result is returned. */
  duplicate: z.boolean(),
});
export type BoardOperationResult = z.infer<typeof BoardOperationResultSchema>;

/** Consistent canvas state at one revision (`GET /boards/:id/canvas`). Only elements that are not deleted. */
export const CanvasSnapshotSchema = z.object({
  boardId: IdSchema,
  revision: RevisionSchema,
  elements: z.array(CanvasElementSchema),
});
export type CanvasSnapshot = z.infer<typeof CanvasSnapshotSchema>;

/** A committed batch from the operation journal (spec 15). */
export const CommittedBoardOperationSchema = z.object({
  operationId: IdSchema,
  revision: RevisionSchema,
  actorId: IdSchema,
  clientId: ClientIdSchema,
  operations: z.array(ElementOperationSchema),
  /** Element states after the batch. */
  elements: z.array(CanvasElementSchema),
  createdAt: z.iso.datetime(),
});
export type CommittedBoardOperation = z.infer<typeof CommittedBoardOperationSchema>;

export const CanvasChangesQuerySchema = z.object({
  afterRevision: RevisionSchema,
  limit: z.coerce.number().int().min(1).max(MAX_OPERATIONS_PAGE).optional(),
});
export type CanvasChangesQuery = z.infer<typeof CanvasChangesQuerySchema>;

/** Committed batches after `afterRevision`, in revision order (`GET /boards/:id/operations`). */
export const CanvasChangesResponseSchema = z.object({
  boardId: IdSchema,
  /** The board's current revision. */
  revision: RevisionSchema,
  operations: z.array(CommittedBoardOperationSchema),
  /** More batches exist after the last one returned. */
  hasMore: z.boolean(),
});
export type CanvasChangesResponse = z.infer<typeof CanvasChangesResponseSchema>;

/** Authoritative state of an element whose expected version did not match (null: the element does not exist). */
export const ElementConflictSchema = z.object({
  elementId: IdSchema,
  element: CanvasElementSchema.nullable(),
});
export type ElementConflict = z.infer<typeof ElementConflictSchema>;

/**
 * `409 VERSION_CONFLICT` body of `POST /boards/:id/operations`: nothing from the batch was applied
 * (spec 11 "Conflict Resolution": return the authoritative element state).
 */
export const CanvasConflictResponseSchema = ErrorResponseSchema.extend({
  conflicts: z.array(ElementConflictSchema),
});
export type CanvasConflictResponse = z.infer<typeof CanvasConflictResponseSchema>;
