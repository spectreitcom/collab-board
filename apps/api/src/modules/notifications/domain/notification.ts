import { type Brand, idType } from '../../../shared/domain';

export type NotificationId = Brand<string, 'NotificationId'>;
export const NotificationId = idType<'NotificationId'>();

export type NotificationKind =
  | 'WORKSPACE_INVITATION'
  | 'BOARD_INVITATION'
  | 'USER_MENTION'
  | 'COMMENT_REPLY'
  | 'BOARD_PERMISSION_CHANGED';

export interface NotificationActor {
  id: string;
  displayName: string;
}

/** Loosely typed JSON payload; validated against the contract when mapped to the API (infrastructure). */
export type NotificationData = Record<string, unknown>;

export interface NotificationProps {
  id: string;
  userId: string;
  type: NotificationKind;
  actor: NotificationActor | null;
  data: NotificationData;
  /** What the notification is about (invitation, comment thread, ...); used to mark it read when resolved. */
  subjectId: string;
  /** Outbox event it was created from; `(sourceEventId, userId)` is unique, which makes consumers idempotent. */
  sourceEventId: string;
  readAt: Date | null;
  createdAt: Date;
}

/** An in-app notification addressed to one user. */
export class Notification {
  private constructor(private props: NotificationProps) {}

  static create(input: {
    id: string;
    userId: string;
    type: NotificationKind;
    actor: NotificationActor | null;
    data: NotificationData;
    subjectId: string;
    sourceEventId: string;
    now: Date;
  }): Notification {
    const { now, ...rest } = input;
    return new Notification({ ...rest, readAt: null, createdAt: now });
  }

  static restore(props: NotificationProps): Notification {
    return new Notification({ ...props });
  }

  /** Idempotent: the first read time is kept. */
  markRead(now: Date): void {
    this.props.readAt ??= now;
  }

  get id(): string {
    return this.props.id;
  }
  get userId(): string {
    return this.props.userId;
  }
  get type(): NotificationKind {
    return this.props.type;
  }
  get actor(): NotificationActor | null {
    return this.props.actor;
  }
  get data(): NotificationData {
    return this.props.data;
  }
  get subjectId(): string {
    return this.props.subjectId;
  }
  get sourceEventId(): string {
    return this.props.sourceEventId;
  }
  get readAt(): Date | null {
    return this.props.readAt;
  }
  get createdAt(): Date {
    return this.props.createdAt;
  }
}
