import { z } from 'zod';

import { IdSchema } from '../common/ids.js';
import {
  BoardKindSchema,
  BoardRoleSchema,
  BoardStatusSchema,
  BoardVisibilitySchema,
} from '../enums/board.js';

export const BOARD_NAME_MAX_LENGTH = 120;
export const BOARD_DESCRIPTION_MAX_LENGTH = 1000;
export const BOARD_SEARCH_MAX_LENGTH = 100;

export const BoardNameSchema = z.string().trim().min(1).max(BOARD_NAME_MAX_LENGTH);
export const BoardDescriptionSchema = z.string().trim().max(BOARD_DESCRIPTION_MAX_LENGTH);

/** Visibilities a board can be created with or changed to (SHARED_LINK: workspace + share links, ADR-018). */
export const SelectableBoardVisibilitySchema = z.enum(['PRIVATE', 'WORKSPACE', 'SHARED_LINK']);

// ---------------------------------------------------------------------------------------------
// Requests

export const CreateBoardRequestSchema = z.object({
  name: BoardNameSchema,
  description: BoardDescriptionSchema.optional(),
  visibility: SelectableBoardVisibilitySchema.default('WORKSPACE'),
  kind: BoardKindSchema.default('WHITEBOARD'),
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
  kind: BoardKindSchema,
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

// ---------------------------------------------------------------------------------------------
// Board invitations and share links (spec 12, ADR-018)

export const SHARE_LINK_MAX_TTL_DAYS = 365;

export const CreateBoardInvitationRequestSchema = z.object({
  email: z.string().trim().max(254).pipe(z.email()),
  role: GrantableBoardRoleSchema,
});
export type CreateBoardInvitationRequest = z.infer<typeof CreateBoardInvitationRequestSchema>;

export const BoardInvitationSchema = z.object({
  id: IdSchema,
  boardId: IdSchema,
  email: z.string(),
  role: GrantableBoardRoleSchema,
  invitedBy: IdSchema,
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
});
export type BoardInvitation = z.infer<typeof BoardInvitationSchema>;

/** Pending invitations only. */
export const BoardInvitationListSchema = z.object({ items: z.array(BoardInvitationSchema) });
export type BoardInvitationList = z.infer<typeof BoardInvitationListSchema>;

/** Returned once, when the invitation is created: the inviter shares the link; only a hash is stored. */
export const CreatedBoardInvitationSchema = z.object({
  invitation: BoardInvitationSchema,
  token: z.string().min(1),
});
export type CreatedBoardInvitation = z.infer<typeof CreatedBoardInvitationSchema>;

/** Result of accepting an invitation or joining through a share link. */
export const JoinedBoardSchema = z.object({ boardId: IdSchema });
export type JoinedBoard = z.infer<typeof JoinedBoardSchema>;

export const CreateShareLinkRequestSchema = z.object({
  role: GrantableBoardRoleSchema,
  /** Whole days; omitted or null for a link that does not expire. */
  expiresInDays: z.number().int().min(1).max(SHARE_LINK_MAX_TTL_DAYS).nullable().optional(),
});
export type CreateShareLinkRequest = z.infer<typeof CreateShareLinkRequestSchema>;

export const ShareLinkSchema = z.object({
  id: IdSchema,
  boardId: IdSchema,
  role: GrantableBoardRoleSchema,
  createdBy: IdSchema,
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime().nullable(),
});
export type ShareLink = z.infer<typeof ShareLinkSchema>;

/** Active (not revoked, not expired) links, newest first. */
export const ShareLinkListSchema = z.object({ items: z.array(ShareLinkSchema) });
export type ShareLinkList = z.infer<typeof ShareLinkListSchema>;

export const CreatedShareLinkSchema = z.object({ link: ShareLinkSchema, token: z.string().min(1) });
export type CreatedShareLink = z.infer<typeof CreatedShareLinkSchema>;

/** What an authenticated user sees before joining through a link. */
export const ShareLinkPreviewSchema = z.object({
  boardId: IdSchema,
  boardName: z.string(),
  role: GrantableBoardRoleSchema,
  expiresAt: z.iso.datetime().nullable(),
  /** The caller's current role on the board, if they can already open it. */
  currentRole: BoardRoleSchema.nullable(),
});
export type ShareLinkPreview = z.infer<typeof ShareLinkPreviewSchema>;
