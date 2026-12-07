import type {
  Notification as NotificationContract,
  NotificationList,
  NotificationListQuery,
} from '@board/contracts';

import type { Notification, NotificationKind } from './notification';

export const NOTIFICATION_REPOSITORY = Symbol('NotificationRepository');
export interface NotificationRepository {
  /** Returns false (and stores nothing) when `(sourceEventId, userId)` already exists. */
  insertIfAbsent(notification: Notification): Promise<boolean>;
  findOwned(id: string, userId: string): Promise<Notification | null>;
  save(notification: Notification): Promise<void>;
  delete(id: string): Promise<void>;
  /** Returns how many notifications changed. */
  markAllRead(userId: string, now: Date): Promise<number>;
  /** Marks unread notifications about the subject read (all users when `userId` is null); returns affected user ids. */
  markReadBySubject(userId: string | null, subjectId: string, now: Date): Promise<string[]>;
  /** Deletes every notification about the subject (repeatable); returns the affected user ids. */
  deleteBySubject(subjectId: string): Promise<string[]>;
  /** Marks the user's other unread notifications of the type for the same target read (supersedes invitations). */
  markReadByTarget(
    userId: string,
    type: NotificationKind,
    targetKey: 'workspaceId' | 'boardId',
    targetId: string,
    exceptId: string,
    now: Date,
  ): Promise<number>;
}

export const NOTIFICATION_READ_MODEL = Symbol('NotificationReadModel');
export interface NotificationReadModel {
  /** Newest first; the cursor is the id of the last item of the previous page. */
  list(userId: string, query: NotificationListParams): Promise<NotificationList>;
  unreadCount(userId: string): Promise<number>;
  /** Null when the notification no longer exists (e.g. deleted between commit and push). */
  get(id: string): Promise<NotificationContract | null>;
}

export type NotificationListParams = Pick<NotificationListQuery, 'cursor'> & {
  limit: number;
  unreadOnly: boolean;
};
