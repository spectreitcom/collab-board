/*
 * Published cross-module interfaces (spec section 5.4: modules talk through explicit public interfaces,
 * never through each other's repositories). Each is implemented by the owning module.
 */

export interface UserSummary {
  id: string;
  email: string;
  displayName: string;
}

/** Implemented by the Identity module. */
export const USER_DIRECTORY = Symbol('UserDirectory');
export interface UserDirectory {
  findByIds(ids: readonly string[]): Promise<UserSummary[]>;
  findByEmail(email: string): Promise<UserSummary | null>;
}

export type WorkspaceRoleName = 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST';

export interface WorkspaceMembershipSummary {
  workspaceId: string;
  workspaceName: string;
  role: WorkspaceRoleName;
}

/** Implemented by the Workspaces module. Deleted workspaces are never returned. */
export const WORKSPACE_DIRECTORY = Symbol('WorkspaceDirectory');
export interface WorkspaceDirectory {
  membership(workspaceId: string, userId: string): Promise<WorkspaceMembershipSummary | null>;
  memberships(userId: string): Promise<WorkspaceMembershipSummary[]>;
  /** Members of a workspace without access checks (internal use, e.g. board viewers); empty when deleted. */
  listMembers(
    workspaceId: string,
  ): Promise<Array<{ userId: string; role: WorkspaceMembershipSummary['role'] }>>;
  /** Name of a workspace, without access checks (internal use, e.g. notifications); null when deleted. */
  describe(workspaceId: string): Promise<{ id: string; name: string } | null>;
}

/** Cryptographically random tokens stored only as hashes (invitations, later share links). */
export const SECURE_TOKENS = Symbol('SecureTokens');
export interface SecureTokens {
  generate(): { token: string; hash: string };
  hash(token: string): string;
}

export interface BoardAccessSummary {
  boardId: string;
  workspaceId: string;
  kind: 'WHITEBOARD' | 'MIND_MAP';
  canView: boolean;
  canEdit: boolean;
  canComment: boolean;
  /** Owner, or workspace owner/admin (the boards module's manage right, e.g. permissions and invitations). */
  canManage: boolean;
  /** The board is archived (read-only for everyone). */
  archived: boolean;
}

/** Implemented by the Boards module (BoardAccessPolicy). Returns null when the caller cannot see the board. */
export const BOARD_DIRECTORY = Symbol('BoardDirectory');
export interface BoardDirectory {
  access(boardId: string, userId: string): Promise<BoardAccessSummary | null>;
  /**
   * Ids of the users who can view the board now (same rules as `access`, without the caller): the owner, users with
   * explicit permissions and workspace members when the visibility lets them see it. Empty for missing/deleted boards.
   */
  viewers(boardId: string): Promise<string[]>;
  /** Name of a board, without access checks (internal use, e.g. notifications); null when deleted. */
  describe(boardId: string): Promise<{ id: string; name: string; workspaceId: string } | null>;
}

/** Implemented by the Assets module (through its own repository). Returns null when the asset does not exist. */
export const ASSET_DIRECTORY = Symbol('AssetDirectory');
export interface AssetDirectory {
  find(assetId: string): Promise<{ boardId: string; status: 'PENDING' | 'READY' } | null>;
}

export interface AuthenticatedSession {
  userId: string;
  sessionId: string;
}

/**
 * Implemented by the Identity module: verifies access tokens for transports other than HTTP (WebSocket handshake) and
 * tells whether a session is still active (not revoked).
 */
export const SESSION_AUTHENTICATOR = Symbol('SessionAuthenticator');
export interface SessionAuthenticator {
  authenticate(accessToken: string): Promise<AuthenticatedSession | null>;
  isActive(sessionId: string): Promise<boolean>;
}

/**
 * Implemented by the Workspaces module: lets board sharing (accepted board invitations, share links) bring people into
 * a board's workspace as guests. Joins the caller's active transaction.
 */
export const WORKSPACE_ENROLLMENT = Symbol('WorkspaceEnrollment');
export interface WorkspaceEnrollment {
  /** Adds the user as a GUEST unless they already belong to the workspace; returns whether they joined. */
  ensureMember(
    workspaceId: string,
    userId: string,
    invitedBy: string,
  ): Promise<{ joined: boolean }>;
}

/**
 * Implemented by the Collaboration module: pushes an event to every open connection of a user (`user:{id}` room).
 * Fire-and-forget; call after the data is committed.
 */
export const USER_CHANNEL = Symbol('UserChannel');
export interface UserChannel {
  emitToUser(userId: string, event: string, payload: unknown): void;
}

/** Board content copied by `POST /boards/:id/duplicate` (the board row itself is copied by the Boards module). */
export interface BoardContentCopyInput {
  sourceBoardId: string;
  targetBoardId: string;
  actorId: string;
  now: Date;
}

/**
 * Implemented by a content module (e.g. Mind maps) and registered in the Boards module's registry on module init.
 * Runs inside the duplicate transaction, after the copy's board row is saved.
 */
export interface BoardContentCopier {
  readonly kind: 'WHITEBOARD' | 'MIND_MAP';
  copy(input: BoardContentCopyInput): Promise<void>;
}

/** Provided and exported by the Boards module. At most one copier per board kind. */
export const BOARD_CONTENT_COPIERS = Symbol('BoardContentCopiers');
export interface BoardContentCopierRegistry {
  register(copier: BoardContentCopier): void;
  copierFor(kind: 'WHITEBOARD' | 'MIND_MAP'): BoardContentCopier | null;
}

/** Implemented and exported by the Notifications module: lets other modules mark a user's notifications read. */
export const NOTIFICATION_INBOX = Symbol('NotificationInbox');
export interface NotificationInbox {
  /** Marks the user's unread notifications about the subject read and tells their open connections. */
  markSubjectRead(userId: string, subjectId: string): Promise<void>;
}
