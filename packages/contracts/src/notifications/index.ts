import { z } from 'zod';

import { GrantableBoardRoleSchema } from '../boards/index.js';
import { IdSchema } from '../common/ids.js';
import { AssignableWorkspaceRoleSchema } from '../workspaces/index.js';

/** Notification types (spec 17). */
export const NotificationTypeSchema = z.enum([
  'WORKSPACE_INVITATION',
  'BOARD_INVITATION',
  'USER_MENTION',
  'COMMENT_REPLY',
  'BOARD_PERMISSION_CHANGED',
]);
export type NotificationType = z.infer<typeof NotificationTypeSchema>;

export const NOTIFICATIONS_PAGE_MAX = 50;
export const NOTIFICATION_EXCERPT_MAX_LENGTH = 140;

const base = {
  id: IdSchema,
  read: z.boolean(),
  createdAt: z.iso.datetime(),
  /** Who caused it (name as it was then); null when unknown. */
  actor: z.object({ id: IdSchema, displayName: z.string() }).nullable(),
};

const commentData = z.object({
  boardId: IdSchema,
  boardName: z.string(),
  threadId: IdSchema,
  commentId: IdSchema,
  excerpt: z.string().max(NOTIFICATION_EXCERPT_MAX_LENGTH),
});

export const NotificationSchema = z.discriminatedUnion('type', [
  z.object({
    ...base,
    type: z.literal('WORKSPACE_INVITATION'),
    data: z.object({
      workspaceId: IdSchema,
      workspaceName: z.string(),
      invitationId: IdSchema,
      role: AssignableWorkspaceRoleSchema,
    }),
  }),
  z.object({
    ...base,
    type: z.literal('BOARD_INVITATION'),
    data: z.object({
      boardId: IdSchema,
      boardName: z.string(),
      invitationId: IdSchema,
      role: GrantableBoardRoleSchema,
    }),
  }),
  z.object({ ...base, type: z.literal('USER_MENTION'), data: commentData }),
  z.object({ ...base, type: z.literal('COMMENT_REPLY'), data: commentData }),
  z.object({
    ...base,
    type: z.literal('BOARD_PERMISSION_CHANGED'),
    data: z.object({
      boardId: IdSchema,
      boardName: z.string(),
      /** The new explicit role; null when it was removed. */
      role: GrantableBoardRoleSchema.nullable(),
    }),
  }),
]);
export type Notification = z.infer<typeof NotificationSchema>;

export const NotificationListQuerySchema = z.object({
  /** `nextCursor` of the previous page. */
  cursor: IdSchema.optional(),
  limit: z.coerce.number().int().min(1).max(NOTIFICATIONS_PAGE_MAX).default(20),
  unreadOnly: z.stringbool().optional(),
});
export type NotificationListQuery = z.input<typeof NotificationListQuerySchema>;

/** Newest first. */
export const NotificationListSchema = z.object({
  items: z.array(NotificationSchema),
  nextCursor: IdSchema.nullable(),
});
export type NotificationList = z.infer<typeof NotificationListSchema>;

export const UnreadNotificationsCountSchema = z.object({ count: z.number().int().nonnegative() });
export type UnreadNotificationsCount = z.infer<typeof UnreadNotificationsCountSchema>;

/** `notification:created` (to `user:{id}`). */
export const NotificationCreatedSchema = z.object({
  notification: NotificationSchema,
  unreadCount: z.number().int().nonnegative(),
});
export type NotificationCreated = z.infer<typeof NotificationCreatedSchema>;

/** `notifications:changed` (to `user:{id}`): read or deleted elsewhere (other tabs). */
export const NotificationsChangedSchema = z.object({
  unreadCount: z.number().int().nonnegative(),
});
export type NotificationsChanged = z.infer<typeof NotificationsChangedSchema>;
