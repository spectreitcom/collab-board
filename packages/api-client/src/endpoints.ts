import {
  type AddCommentRequest,
  type CommentThread,
  type CommentThreadList,
  CommentThreadListSchema,
  CommentThreadSchema,
  type CreateCommentThreadRequest,
  type MentionableUserList,
  MentionableUserListSchema,
  type UpdateCommentRequest,
  type NotificationList,
  NotificationListSchema,
  type UnreadNotificationsCount,
  UnreadNotificationsCountSchema,
  type BoardAccessList,
  BoardAccessListSchema,
  type BoardInvitationList,
  BoardInvitationListSchema,
  type CreateBoardInvitationRequest,
  type CreatedBoardInvitation,
  CreatedBoardInvitationSchema,
  type CreatedShareLink,
  CreatedShareLinkSchema,
  type CreateShareLinkRequest,
  type JoinedBoard,
  JoinedBoardSchema,
  type ShareLinkList,
  ShareLinkListSchema,
  type ShareLinkPreview,
  ShareLinkPreviewSchema,
  type GrantBoardPermissionRequest,
  type UpdateBoardPermissionRequest,
  type BoardOperationRequest,
  type BoardOperationResult,
  BoardOperationResultSchema,
  type CanvasChangesResponse,
  CanvasChangesResponseSchema,
  CanvasConflictResponseSchema,
  type CanvasSnapshot,
  CanvasSnapshotSchema,
  type ElementConflict,
  type MindMapChangesResponse,
  MindMapChangesResponseSchema,
  type MindMapConflict,
  MindMapConflictResponseSchema,
  type MindMapOperationRequest,
  type MindMapOperationResult,
  MindMapOperationResultSchema,
  type MindMapSnapshot,
  MindMapSnapshotSchema,
  type MindMapViewState,
  MindMapViewStateSchema,
  type SaveMindMapViewStateRequest,
  type Asset,
  AssetSchema,
  type AssetUploadTicket,
  AssetUploadTicketSchema,
  type LinkPreview,
  LinkPreviewSchema,
  type RequestAssetUploadRequest,
  type AcceptedWorkspaceInvitation,
  AcceptedWorkspaceInvitationSchema,
  type AssignableWorkspaceRole,
  type Board,
  type BoardListResponse,
  BoardListResponseSchema,
  BoardSchema,
  type CreateBoardRequest,
  type CreatedWorkspaceInvitation,
  CreatedWorkspaceInvitationSchema,
  type InviteWorkspaceMemberRequest,
  type UpdateBoardRequest,
  type Workspace,
  type WorkspaceInvitationListResponse,
  WorkspaceInvitationListResponseSchema,
  type WorkspaceListResponse,
  WorkspaceListResponseSchema,
  type WorkspaceMemberListResponse,
  WorkspaceMemberListResponseSchema,
  WorkspaceSchema,
  type AuthResponse,
  AuthResponseSchema,
  type ChangePasswordRequest,
  type CsrfTokenResponse,
  CsrfTokenResponseSchema,
  type LoginRequest,
  type RegisterRequest,
  type SessionListResponse,
  SessionListResponseSchema,
  type UpdateProfileRequest,
  type UserProfile,
  UserProfileSchema,
} from '@board/contracts';

import { ApiError } from './api-error.js';
import type { HttpClient } from './http-client.js';

/** Paths are relative to the API base URL (`/api`). */
export const AUTH_PATHS = {
  csrf: 'v1/auth/csrf',
  register: 'v1/auth/register',
  login: 'v1/auth/login',
  refresh: 'v1/auth/refresh',
  logout: 'v1/auth/logout',
} as const;

export function createAuthApi(http: HttpClient) {
  return {
    csrf: (): Promise<CsrfTokenResponse> =>
      http.request('GET', AUTH_PATHS.csrf, { schema: CsrfTokenResponseSchema }),
    register: (body: RegisterRequest): Promise<AuthResponse> =>
      http.request('POST', AUTH_PATHS.register, { body, schema: AuthResponseSchema }),
    login: (body: LoginRequest): Promise<AuthResponse> =>
      http.request('POST', AUTH_PATHS.login, { body, schema: AuthResponseSchema }),
    logout: (): Promise<void> => http.request('POST', AUTH_PATHS.logout),
  };
}

export function createUsersApi(http: HttpClient) {
  return {
    me: (): Promise<UserProfile> =>
      http.request('GET', 'v1/users/me', { schema: UserProfileSchema }),
    updateProfile: (body: UpdateProfileRequest): Promise<UserProfile> =>
      http.request('PATCH', 'v1/users/me', { body, schema: UserProfileSchema }),
    changePassword: (body: ChangePasswordRequest): Promise<void> =>
      http.request('POST', 'v1/users/me/password', { body }),
    sessions: (): Promise<SessionListResponse> =>
      http.request('GET', 'v1/users/me/sessions', { schema: SessionListResponseSchema }),
    revokeSession: (sessionId: string): Promise<void> =>
      http.request('DELETE', `v1/users/me/sessions/${encodeURIComponent(sessionId)}`),
  };
}

export type AuthApi = ReturnType<typeof createAuthApi>;
export type UsersApi = ReturnType<typeof createUsersApi>;

const enc = encodeURIComponent;

export function createWorkspacesApi(http: HttpClient) {
  const base = (id: string) => `v1/workspaces/${enc(id)}`;
  return {
    list: (): Promise<WorkspaceListResponse> =>
      http.request('GET', 'v1/workspaces', { schema: WorkspaceListResponseSchema }),
    get: (id: string): Promise<Workspace> =>
      http.request('GET', base(id), { schema: WorkspaceSchema }),
    create: (name: string): Promise<Workspace> =>
      http.request('POST', 'v1/workspaces', { body: { name }, schema: WorkspaceSchema }),
    rename: (id: string, name: string): Promise<Workspace> =>
      http.request('PATCH', base(id), { body: { name }, schema: WorkspaceSchema }),
    remove: (id: string): Promise<void> => http.request('DELETE', base(id)),
    members: (id: string): Promise<WorkspaceMemberListResponse> =>
      http.request('GET', `${base(id)}/members`, { schema: WorkspaceMemberListResponseSchema }),
    changeRole: (id: string, userId: string, role: AssignableWorkspaceRole): Promise<void> =>
      http.request('PATCH', `${base(id)}/members/${enc(userId)}`, { body: { role } }),
    removeMember: (id: string, userId: string): Promise<void> =>
      http.request('DELETE', `${base(id)}/members/${enc(userId)}`),
    transferOwnership: (id: string, userId: string): Promise<void> =>
      http.request('POST', `${base(id)}/ownership`, { body: { userId } }),
    invitations: (id: string): Promise<WorkspaceInvitationListResponse> =>
      http.request('GET', `${base(id)}/invitations`, {
        schema: WorkspaceInvitationListResponseSchema,
      }),
    invite: (id: string, body: InviteWorkspaceMemberRequest): Promise<CreatedWorkspaceInvitation> =>
      http.request('POST', `${base(id)}/invitations`, {
        body,
        schema: CreatedWorkspaceInvitationSchema,
      }),
    revokeInvitation: (id: string, invitationId: string): Promise<void> =>
      http.request('DELETE', `${base(id)}/invitations/${enc(invitationId)}`),
    acceptInvitation: (token: string): Promise<AcceptedWorkspaceInvitation> =>
      http.request('POST', `v1/invitations/${enc(token)}/accept`, {
        schema: AcceptedWorkspaceInvitationSchema,
      }),
    acceptInvitationById: (invitationId: string): Promise<AcceptedWorkspaceInvitation> =>
      http.request('POST', `v1/invitations/by-id/${enc(invitationId)}/accept`, {
        schema: AcceptedWorkspaceInvitationSchema,
      }),
  };
}

export interface BoardListOptions {
  query?: string;
  status?: 'ACTIVE' | 'ARCHIVED';
}

export function createBoardsApi(http: HttpClient) {
  const base = (id: string) => `v1/boards/${enc(id)}`;
  return {
    listInWorkspace: (
      workspaceId: string,
      options: BoardListOptions = {},
    ): Promise<BoardListResponse> =>
      http.request('GET', `v1/workspaces/${enc(workspaceId)}/boards`, {
        query: { ...options },
        schema: BoardListResponseSchema,
      }),
    search: (
      options: BoardListOptions & { scope?: 'all' | 'favorites' | 'recent' } = {},
    ): Promise<BoardListResponse> =>
      http.request('GET', 'v1/boards', { query: { ...options }, schema: BoardListResponseSchema }),
    get: (id: string): Promise<Board> => http.request('GET', base(id), { schema: BoardSchema }),
    /** Owner and explicit permissions (spec 12). */
    permissions: (id: string): Promise<BoardAccessList> =>
      http.request('GET', `${base(id)}/permissions`, { schema: BoardAccessListSchema }),
    grantPermission: (id: string, body: GrantBoardPermissionRequest): Promise<BoardAccessList> =>
      http.request('POST', `${base(id)}/permissions`, { body, schema: BoardAccessListSchema }),
    changePermission: (
      id: string,
      userId: string,
      body: UpdateBoardPermissionRequest,
    ): Promise<BoardAccessList> =>
      http.request('PATCH', `${base(id)}/permissions/${enc(userId)}`, {
        body,
        schema: BoardAccessListSchema,
      }),
    revokePermission: (id: string, userId: string): Promise<void> =>
      http.request('DELETE', `${base(id)}/permissions/${enc(userId)}`),
    /** Pending board invitations (managers). */
    invitations: (id: string): Promise<BoardInvitationList> =>
      http.request('GET', `${base(id)}/invitations`, { schema: BoardInvitationListSchema }),
    invite: (id: string, body: CreateBoardInvitationRequest): Promise<CreatedBoardInvitation> =>
      http.request('POST', `${base(id)}/invitations`, {
        body,
        schema: CreatedBoardInvitationSchema,
      }),
    revokeInvitation: (id: string, invitationId: string): Promise<void> =>
      http.request('DELETE', `${base(id)}/invitations/${enc(invitationId)}`),
    acceptInvitation: (token: string): Promise<JoinedBoard> =>
      http.request('POST', `v1/board-invitations/${enc(token)}/accept`, {
        schema: JoinedBoardSchema,
      }),
    acceptInvitationById: (invitationId: string): Promise<JoinedBoard> =>
      http.request('POST', `v1/board-invitations/by-id/${enc(invitationId)}/accept`, {
        schema: JoinedBoardSchema,
      }),
    /** Active share links (managers). */
    shareLinks: (id: string): Promise<ShareLinkList> =>
      http.request('GET', `${base(id)}/share-links`, { schema: ShareLinkListSchema }),
    createShareLink: (id: string, body: CreateShareLinkRequest): Promise<CreatedShareLink> =>
      http.request('POST', `${base(id)}/share-links`, { body, schema: CreatedShareLinkSchema }),
    revokeShareLink: (id: string, linkId: string): Promise<void> =>
      http.request('DELETE', `${base(id)}/share-links/${enc(linkId)}`),
    shareLinkPreview: (token: string): Promise<ShareLinkPreview> =>
      http.request('GET', `v1/share-links/${enc(token)}`, { schema: ShareLinkPreviewSchema }),
    joinViaShareLink: (token: string): Promise<JoinedBoard> =>
      http.request('POST', `v1/share-links/${enc(token)}/join`, { schema: JoinedBoardSchema }),
    create: (workspaceId: string, body: CreateBoardRequest): Promise<Board> =>
      http.request('POST', `v1/workspaces/${enc(workspaceId)}/boards`, {
        body,
        schema: BoardSchema,
      }),
    update: (id: string, body: UpdateBoardRequest): Promise<Board> =>
      http.request('PATCH', base(id), { body, schema: BoardSchema }),
    archive: (id: string): Promise<Board> =>
      http.request('POST', `${base(id)}/archive`, { schema: BoardSchema }),
    restore: (id: string): Promise<Board> =>
      http.request('POST', `${base(id)}/restore`, { schema: BoardSchema }),
    duplicate: (id: string, name?: string): Promise<Board> =>
      http.request('POST', `${base(id)}/duplicate`, {
        body: name ? { name } : {},
        schema: BoardSchema,
      }),
    remove: (id: string): Promise<void> => http.request('DELETE', base(id)),
    favorite: (id: string): Promise<void> => http.request('POST', `${base(id)}/favorite`),
    unfavorite: (id: string): Promise<void> => http.request('DELETE', `${base(id)}/favorite`),
  };
}

export type WorkspacesApi = ReturnType<typeof createWorkspacesApi>;
export type BoardsApi = ReturnType<typeof createBoardsApi>;

/** Assets (spec section 14) and link previews. Uploading the file itself goes straight to storage (presigned POST). */
export function createAssetsApi(http: HttpClient) {
  return {
    requestUpload: (body: RequestAssetUploadRequest): Promise<AssetUploadTicket> =>
      http.request('POST', 'v1/assets/uploads', { body, schema: AssetUploadTicketSchema }),
    complete: (assetId: string): Promise<Asset> =>
      http.request('POST', `v1/assets/${enc(assetId)}/complete`, { schema: AssetSchema }),
    get: (assetId: string): Promise<Asset> =>
      http.request('GET', `v1/assets/${enc(assetId)}`, { schema: AssetSchema }),
    remove: (assetId: string): Promise<void> => http.request('DELETE', `v1/assets/${enc(assetId)}`),
    linkPreview: (boardId: string, url: string): Promise<LinkPreview> =>
      http.request('POST', `v1/boards/${enc(boardId)}/link-previews`, {
        body: { url },
        schema: LinkPreviewSchema,
      }),
  };
}

export type AssetsApi = ReturnType<typeof createAssetsApi>;

/** Authoritative states returned with a `409 VERSION_CONFLICT` from `POST /boards/:id/operations`, or null. */
export function canvasConflictsOf(error: unknown): ElementConflict[] | null {
  if (!(error instanceof ApiError) || error.code !== 'VERSION_CONFLICT') return null;
  const parsed = CanvasConflictResponseSchema.safeParse(error.body);
  return parsed.success ? parsed.data.conflicts : null;
}

export function createCanvasApi(http: HttpClient) {
  return {
    snapshot: (boardId: string, signal?: AbortSignal): Promise<CanvasSnapshot> =>
      http.request('GET', `v1/boards/${enc(boardId)}/canvas`, {
        schema: CanvasSnapshotSchema,
        ...(signal ? { signal } : {}),
      }),
    changes: (
      boardId: string,
      afterRevision: string,
      limit?: number,
    ): Promise<CanvasChangesResponse> =>
      http.request('GET', `v1/boards/${enc(boardId)}/operations`, {
        query: { afterRevision, limit },
        schema: CanvasChangesResponseSchema,
      }),
    /** Commits a batch; a stale element version rejects with an ApiError (see `canvasConflictsOf`). */
    apply: (batch: BoardOperationRequest): Promise<BoardOperationResult> =>
      http.request('POST', `v1/boards/${enc(batch.boardId)}/operations`, {
        body: batch,
        schema: BoardOperationResultSchema,
      }),
  };
}

export type CanvasApi = ReturnType<typeof createCanvasApi>;

/** Authoritative states returned with a `409 VERSION_CONFLICT` from `POST /boards/:id/mindmap/operations`, or null. */
export function mindMapConflictsOf(error: unknown): MindMapConflict[] | null {
  if (!(error instanceof ApiError) || error.code !== 'VERSION_CONFLICT') return null;
  const parsed = MindMapConflictResponseSchema.safeParse(error.body);
  return parsed.success ? parsed.data.conflicts : null;
}

/** Mind map documents (ADR-020): snapshot, operation batches, the change journal and the caller's view state. */
export function createMindMapsApi(http: HttpClient) {
  const base = (boardId: string) => `v1/boards/${enc(boardId)}/mindmap`;
  return {
    snapshot: (boardId: string, signal?: AbortSignal): Promise<MindMapSnapshot> =>
      http.request('GET', base(boardId), {
        schema: MindMapSnapshotSchema,
        ...(signal ? { signal } : {}),
      }),
    /** Commits a batch; a stale version rejects with an ApiError (see `mindMapConflictsOf`). */
    apply: (batch: MindMapOperationRequest): Promise<MindMapOperationResult> =>
      http.request('POST', `${base(batch.boardId)}/operations`, {
        body: batch,
        schema: MindMapOperationResultSchema,
      }),
    changes: (
      boardId: string,
      afterRevision: string,
      limit?: number,
    ): Promise<MindMapChangesResponse> =>
      http.request('GET', `${base(boardId)}/changes`, {
        query: { afterRevision, limit },
        schema: MindMapChangesResponseSchema,
      }),
    viewState: (boardId: string): Promise<MindMapViewState> =>
      http.request('GET', `${base(boardId)}/view`, { schema: MindMapViewStateSchema }),
    saveViewState: (boardId: string, state: SaveMindMapViewStateRequest): Promise<void> =>
      http.request('PUT', `${base(boardId)}/view`, { body: state }),
  };
}

export type MindMapsApi = ReturnType<typeof createMindMapsApi>;

/** Query as the web sends it (the contract's input type models the raw query string). */
export interface NotificationListOptions {
  cursor?: string;
  limit?: number;
  unreadOnly?: boolean;
}

/** In-app notifications (spec 17). */
export function createNotificationsApi(http: HttpClient) {
  return {
    list: (query: NotificationListOptions = {}): Promise<NotificationList> =>
      http.request('GET', 'v1/notifications', {
        query: { ...query },
        schema: NotificationListSchema,
      }),
    unreadCount: (): Promise<UnreadNotificationsCount> =>
      http.request('GET', 'v1/notifications/unread-count', {
        schema: UnreadNotificationsCountSchema,
      }),
    markRead: (id: string): Promise<void> =>
      http.request('PATCH', `v1/notifications/${enc(id)}/read`),
    markAllRead: (): Promise<void> => http.request('POST', 'v1/notifications/read-all'),
    remove: (id: string): Promise<void> => http.request('DELETE', `v1/notifications/${enc(id)}`),
  };
}

export type NotificationsApi = ReturnType<typeof createNotificationsApi>;

/** Comment threads on whiteboards (spec 13). */
export function createCommentsApi(http: HttpClient) {
  return {
    list: (boardId: string): Promise<CommentThreadList> =>
      http.request('GET', `v1/boards/${enc(boardId)}/comment-threads`, {
        schema: CommentThreadListSchema,
      }),
    get: (threadId: string): Promise<CommentThread> =>
      http.request('GET', `v1/comment-threads/${enc(threadId)}`, { schema: CommentThreadSchema }),
    create: (boardId: string, body: CreateCommentThreadRequest): Promise<CommentThread> =>
      http.request('POST', `v1/boards/${enc(boardId)}/comment-threads`, {
        body,
        schema: CommentThreadSchema,
      }),
    reply: (threadId: string, body: AddCommentRequest): Promise<CommentThread> =>
      http.request('POST', `v1/comment-threads/${enc(threadId)}/comments`, {
        body,
        schema: CommentThreadSchema,
      }),
    update: (commentId: string, body: UpdateCommentRequest): Promise<CommentThread> =>
      http.request('PATCH', `v1/comments/${enc(commentId)}`, { body, schema: CommentThreadSchema }),
    /** Resolves to the updated thread, or null when the whole thread was deleted (204). */
    remove: async (commentId: string): Promise<CommentThread | null> => {
      const thread = await http.request<CommentThread | undefined>(
        'DELETE',
        `v1/comments/${enc(commentId)}`,
        { schema: CommentThreadSchema },
      );
      return thread ?? null;
    },
    resolve: (threadId: string): Promise<CommentThread> =>
      http.request('POST', `v1/comment-threads/${enc(threadId)}/resolve`, {
        schema: CommentThreadSchema,
      }),
    reopen: (threadId: string): Promise<CommentThread> =>
      http.request('POST', `v1/comment-threads/${enc(threadId)}/reopen`, {
        schema: CommentThreadSchema,
      }),
    seen: (threadId: string): Promise<void> =>
      http.request('POST', `v1/comment-threads/${enc(threadId)}/seen`),
    mentionable: (boardId: string, q: string): Promise<MentionableUserList> =>
      http.request('GET', `v1/boards/${enc(boardId)}/mentionable-users`, {
        query: { q },
        schema: MentionableUserListSchema,
      }),
  };
}

export type CommentsApi = ReturnType<typeof createCommentsApi>;
