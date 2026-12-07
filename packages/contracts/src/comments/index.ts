import { z } from 'zod';

import { COORDINATE_LIMIT } from '../canvas/elements.js';
import { IdSchema } from '../common/ids.js';

/*
 * Comment threads on whiteboards (spec 13, docs/superpowers/specs/2026-12-07-comments-design.md).
 * Bodies are plain text; a mention is stored as the token `<@userId>`.
 */

export const COMMENT_BODY_MAX_LENGTH = 5000;
/** Mention token inside a comment body. Global: use with `matchAll` / `replace` (never `.test` on a shared instance). */
export const MENTION_TOKEN = /<@([0-9a-f-]{36})>/g;

const CommentUserSchema = z.object({ id: IdSchema, displayName: z.string() });
export type CommentUser = z.infer<typeof CommentUserSchema>;

const CoordinateSchema = z.number().min(-COORDINATE_LIMIT).max(COORDINATE_LIMIT);
const CommentBodySchema = z.string().min(1).max(COMMENT_BODY_MAX_LENGTH);

export const CommentThreadStatusSchema = z.enum(['OPEN', 'RESOLVED']);
export type CommentThreadStatus = z.infer<typeof CommentThreadStatusSchema>;

/** A deleted comment keeps its place: `body` is `''` and `mentions` is `[]`. */
export const CommentSchema = z.object({
  id: IdSchema,
  threadId: IdSchema,
  author: CommentUserSchema,
  body: z.string().max(COMMENT_BODY_MAX_LENGTH),
  mentions: z.array(CommentUserSchema),
  createdAt: z.iso.datetime(),
  editedAt: z.iso.datetime().nullable(),
  deleted: z.boolean(),
});
export type Comment = z.infer<typeof CommentSchema>;

export const CommentThreadSchema = z.object({
  id: IdSchema,
  boardId: IdSchema,
  /** Element the pin is attached to; null for a free pin. */
  elementId: IdSchema.nullable(),
  /** Offset from the element's x, y when attached, board coordinates otherwise. */
  x: CoordinateSchema,
  y: CoordinateSchema,
  /** Element position stored when the element was deleted (pin is "detached"); null otherwise. */
  detachedX: z.number().nullable(),
  detachedY: z.number().nullable(),
  status: CommentThreadStatusSchema,
  createdBy: CommentUserSchema,
  createdAt: z.iso.datetime(),
  resolvedAt: z.iso.datetime().nullable(),
  resolvedBy: CommentUserSchema.nullable(),
  version: z.number().int().positive(),
  comments: z.array(CommentSchema),
});
export type CommentThread = z.infer<typeof CommentThreadSchema>;

export const CommentThreadListSchema = z.object({ items: z.array(CommentThreadSchema) });
export type CommentThreadList = z.infer<typeof CommentThreadListSchema>;

export const CreateCommentThreadRequestSchema = z.object({
  elementId: IdSchema.optional(),
  x: CoordinateSchema,
  y: CoordinateSchema,
  body: CommentBodySchema,
});
export type CreateCommentThreadRequest = z.infer<typeof CreateCommentThreadRequestSchema>;

export const AddCommentRequestSchema = z.object({ body: CommentBodySchema });
export type AddCommentRequest = z.infer<typeof AddCommentRequestSchema>;

export const UpdateCommentRequestSchema = z.object({ body: CommentBodySchema });
export type UpdateCommentRequest = z.infer<typeof UpdateCommentRequestSchema>;

/** `GET /boards/:boardId/mentionable-users?q=` */
export const MentionableUserSchema = z.object({
  id: IdSchema,
  displayName: z.string(),
  email: z.string(),
});
export type MentionableUser = z.infer<typeof MentionableUserSchema>;

export const MentionableUserListSchema = z.object({ items: z.array(MentionableUserSchema) });
export type MentionableUserList = z.infer<typeof MentionableUserListSchema>;

/** `comment:thread-upserted` (to the board room). */
export const CommentThreadUpsertedSchema = z.object({ thread: CommentThreadSchema });
export type CommentThreadUpserted = z.infer<typeof CommentThreadUpsertedSchema>;

/** `comment:thread-deleted` (to the board room). */
export const CommentThreadDeletedSchema = z.object({ boardId: IdSchema, threadId: IdSchema });
export type CommentThreadDeleted = z.infer<typeof CommentThreadDeletedSchema>;
