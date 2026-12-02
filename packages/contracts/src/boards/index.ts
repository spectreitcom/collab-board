import { z } from 'zod';

import { IdSchema } from '../common/ids.js';
import { BoardRoleSchema, BoardStatusSchema, BoardVisibilitySchema } from '../enums/board.js';

export const BOARD_NAME_MAX_LENGTH = 120;
export const BOARD_DESCRIPTION_MAX_LENGTH = 1000;
export const BOARD_SEARCH_MAX_LENGTH = 100;

export const BoardNameSchema = z.string().trim().min(1).max(BOARD_NAME_MAX_LENGTH);
export const BoardDescriptionSchema = z.string().trim().max(BOARD_DESCRIPTION_MAX_LENGTH);

/** Visibilities available before share links exist (Phase 8). */
export const SelectableBoardVisibilitySchema = z.enum(['PRIVATE', 'WORKSPACE']);

// ---------------------------------------------------------------------------------------------
// Requests

export const CreateBoardRequestSchema = z.object({
  name: BoardNameSchema,
  description: BoardDescriptionSchema.optional(),
  visibility: SelectableBoardVisibilitySchema.default('WORKSPACE'),
});
export type CreateBoardRequest = z.input<typeof CreateBoardRequestSchema>;

/** Metadata update with optimistic concurrency on the board's metadata version. */
export const UpdateBoardRequestSchema = z
  .object({
    name: BoardNameSchema.optional(),
    description: BoardDescriptionSchema.optional(),
    visibility: SelectableBoardVisibilitySchema.optional(),
    expectedVersion: z.number().int().positive(),
  })
  .refine(
    (v) => v.name !== undefined || v.description !== undefined || v.visibility !== undefined,
    {
      message: 'Nothing to update',
    },
  );
export type UpdateBoardRequest = z.infer<typeof UpdateBoardRequestSchema>;

export const DuplicateBoardRequestSchema = z.object({ name: BoardNameSchema.optional() });
export type DuplicateBoardRequest = z.infer<typeof DuplicateBoardRequestSchema>;

export const BoardListQuerySchema = z.object({
  query: z.string().trim().max(BOARD_SEARCH_MAX_LENGTH).optional(),
  status: z.enum(['ACTIVE', 'ARCHIVED']).default('ACTIVE'),
});
export type BoardListQuery = z.input<typeof BoardListQuerySchema>;

// ---------------------------------------------------------------------------------------------
// Responses

export const BoardPermissionsSchema = z.object({
  canEdit: z.boolean(),
  canComment: z.boolean(),
  canManage: z.boolean(),
  canDelete: z.boolean(),
});
export type BoardPermissions = z.infer<typeof BoardPermissionsSchema>;

export const BoardSchema = z.object({
  id: IdSchema,
  workspaceId: IdSchema,
  workspaceName: z.string(),
  ownerId: IdSchema,
  name: z.string(),
  description: z.string(),
  thumbnailUrl: z.string().nullable(),
  visibility: BoardVisibilitySchema,
  status: BoardStatusSchema,
  version: z.number().int().positive(),
  /** Effective role of the requesting user (BoardAccessPolicy). */
  role: BoardRoleSchema,
  permissions: BoardPermissionsSchema,
  isFavorite: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  archivedAt: z.iso.datetime().nullable(),
});
export type Board = z.infer<typeof BoardSchema>;

export const BoardListResponseSchema = z.object({ items: z.array(BoardSchema) });
export type BoardListResponse = z.infer<typeof BoardListResponseSchema>;

// ---------------------------------------------------------------------------------------------
// Board permissions (spec 12)

/** Roles that can be granted on a board; ownership is never granted. */
export const GrantableBoardRoleSchema = z.enum(['EDITOR', 'COMMENTER', 'VIEWER']);
export type GrantableBoardRole = z.infer<typeof GrantableBoardRoleSchema>;

export const GrantBoardPermissionRequestSchema = z.object({
  /** A member (or guest) of the board's workspace. */
  userId: IdSchema,
  role: GrantableBoardRoleSchema,
});
export type GrantBoardPermissionRequest = z.infer<typeof GrantBoardPermissionRequestSchema>;

export const UpdateBoardPermissionRequestSchema = z.object({ role: GrantableBoardRoleSchema });
export type UpdateBoardPermissionRequest = z.infer<typeof UpdateBoardPermissionRequestSchema>;

/** Someone with access through ownership or an explicit permission. */
export const BoardAccessEntrySchema = z.object({
  userId: IdSchema,
  displayName: z.string(),
  email: z.string(),
  role: BoardRoleSchema,
  /** `OWNER`: the board owner; `EXPLICIT`: a granted permission. */
  source: z.enum(['OWNER', 'EXPLICIT']),
  grantedAt: z.iso.datetime().nullable(),
});
export type BoardAccessEntry = z.infer<typeof BoardAccessEntrySchema>;

export const BoardAccessListSchema = z.object({
  /** The owner first, then explicit permissions by name. */
  items: z.array(BoardAccessEntrySchema),
});
export type BoardAccessList = z.infer<typeof BoardAccessListSchema>;
