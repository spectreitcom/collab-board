import { AggregateRoot, type UserId } from '../../../shared/domain';
import {
  BoardArchived,
  BoardCreated,
  BoardDeleted,
  BoardDuplicated,
  BoardPermissionChanged,
  BoardPermissionGranted,
  BoardPermissionRevoked,
  BoardRenamed,
  BoardRestored,
  BoardVisibilityChanged,
  type PermissionSource,
} from './board.events';
import {
  BoardArchivedException,
  BoardNotFoundException,
  BoardPermissionNotFoundException,
  BoardVersionConflictException,
  InvalidBoardRoleException,
  LinkSharingDisabledException,
  OwnerPermissionImmutableException,
} from './board.exceptions';
import {
  GRANTABLE_BOARD_ROLES,
  type GrantableBoardRole,
  strongerRole,
} from './board-access.policy';
import { BoardId } from './board-ids';
import { BoardDescription, type BoardName } from './board-name';

/**
 * PRIVATE: owner and explicit permissions only. WORKSPACE: workspace members view by default. SHARED_LINK: like
 * WORKSPACE, and active share links can be redeemed (ADR-018).
 */
export type BoardVisibility = 'PRIVATE' | 'WORKSPACE' | 'SHARED_LINK';
export type BoardKind = 'WHITEBOARD' | 'MIND_MAP';
export type BoardStatus = 'ACTIVE' | 'ARCHIVED' | 'DELETED';

export interface BoardProps {
  id: BoardId;
  workspaceId: string;
  ownerId: UserId;
  name: BoardName;
  description: BoardDescription;
  thumbnailUrl: string | null;
  visibility: BoardVisibility;
  kind: BoardKind;
  status: BoardStatus;
  /** Metadata version (optimistic concurrency); independent of the canvas revision. */
  version: number;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
  deletedAt: Date | null;
}

/** An explicit role of one user on the board (spec 12 BoardPermission). */
export interface BoardPermissionEntry {
  userId: string;
  role: GrantableBoardRole;
  grantedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Board lifecycle, metadata and explicit permissions. Never holds canvas elements (a board may contain thousands).
 * Archived boards are read-only; deleted boards behave as missing.
 */
export class Board extends AggregateRoot<BoardId> {
  /** Version as loaded, used by the repository for the optimistic concurrency check. */
  readonly loadedVersion: number;

  private readonly permissions: Map<string, BoardPermissionEntry>;
  /** Set when permissions changed, so the repository stores them. */
  permissionsChanged = false;

  private constructor(
    private props: BoardProps,
    permissions: readonly BoardPermissionEntry[] = [],
  ) {
    super(props.id);
    this.loadedVersion = props.version;
    this.permissions = new Map(permissions.map((p) => [p.userId, { ...p }]));
  }

  static create(input: {
    id: BoardId;
    workspaceId: string;
    ownerId: UserId;
    name: BoardName;
    description?: BoardDescription;
    visibility: BoardVisibility;
    kind: BoardKind;
    now: Date;
  }): Board {
    const board = new Board({
      id: input.id,
      workspaceId: input.workspaceId,
      ownerId: input.ownerId,
      name: input.name,
      description: input.description ?? BoardDescription.empty(),
      thumbnailUrl: null,
      visibility: input.visibility,
      kind: input.kind,
      status: 'ACTIVE',
      version: 1,
      createdAt: input.now,
      updatedAt: input.now,
      archivedAt: null,
      deletedAt: null,
    });
    board.raise(
      new BoardCreated(input.id, input.workspaceId, input.ownerId, input.now, input.kind),
    );
    return board;
  }

  static restore(props: BoardProps, permissions: readonly BoardPermissionEntry[] = []): Board {
    return new Board({ ...props }, permissions);
  }

  get workspaceId(): string {
    return this.props.workspaceId;
  }
  get ownerId(): UserId {
    return this.props.ownerId;
  }
  get visibility(): BoardVisibility {
    return this.props.visibility;
  }
  get kind(): BoardKind {
    return this.props.kind;
  }
  get status(): BoardStatus {
    return this.props.status;
  }
  get version(): number {
    return this.props.version;
  }
  get name(): BoardName {
    return this.props.name;
  }

  toSnapshot(): Readonly<BoardProps> {
    return { ...this.props };
  }

  /** Explicit role of a user, if any (owners have none: their access comes from ownership). */
  explicitRole(userId: string): GrantableBoardRole | null {
    return this.permissions.get(userId)?.role ?? null;
  }

  permissionEntries(): BoardPermissionEntry[] {
    return [...this.permissions.values()].map((p) => ({ ...p }));
  }

  /**
   * Gives a user a role on the board, or changes it (spec 12 Grant/ChangeBoardPermission). The caller checks that the
   * actor may manage the board and that the user belongs to its workspace. Idempotent for an unchanged role.
   */
  grantPermission(
    userId: string,
    role: string,
    actorId: UserId,
    now: Date,
    source: PermissionSource = 'DIRECT',
  ): void {
    this.assertEditable();
    if (!(GRANTABLE_BOARD_ROLES as readonly string[]).includes(role))
      throw new InvalidBoardRoleException();
    if (userId === this.props.ownerId) throw new OwnerPermissionImmutableException();
    const grantable = role as GrantableBoardRole;
    const existing = this.permissions.get(userId);
    if (existing?.role === grantable) return;
    this.permissions.set(userId, {
      userId,
      role: grantable,
      grantedBy: actorId,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });
    this.permissionsChanged = true;
    const Event = existing ? BoardPermissionChanged : BoardPermissionGranted;
    this.raise(new Event(this.id, this.workspaceId, actorId, now, userId, grantable, source));
  }

  /**
   * Grants a role through an accepted invitation or a share link: never lowers an existing explicit role and is a
   * no-op for the owner (spec 12: links never grant ownership). Returns whether access changed.
   */
  grantAtLeast(
    userId: string,
    role: GrantableBoardRole,
    grantedBy: UserId,
    now: Date,
    source: Exclude<PermissionSource, 'DIRECT'>,
  ): boolean {
    this.assertEditable();
    if (userId === this.props.ownerId) return false;
    const current = this.explicitRole(userId);
    if (strongerRole(current, role) === current) return false;
    this.grantPermission(userId, role, grantedBy, now, source);
    return true;
  }

  /** Invitations and new share links need an active board. */
  assertShareable(): void {
    this.assertEditable();
  }

  /** Share links work only while the board is shared by link (ADR-018). */
  assertLinkSharingEnabled(): void {
    this.assertEditable();
    if (this.props.visibility !== 'SHARED_LINK') throw new LinkSharingDisabledException();
  }

  /** Removes a user's explicit role; workspace-derived access (if any) remains (spec 12 RevokeBoardPermission). */
  revokePermission(userId: string, actorId: UserId, now: Date): void {
    this.assertNotDeleted();
    if (userId === this.props.ownerId) throw new OwnerPermissionImmutableException();
    if (!this.permissions.delete(userId)) throw new BoardPermissionNotFoundException();
    this.permissionsChanged = true;
    this.raise(new BoardPermissionRevoked(this.id, this.workspaceId, actorId, now, userId, null));
  }

  update(
    changes: { name?: BoardName; description?: BoardDescription; visibility?: BoardVisibility },
    expectedVersion: number,
    actorId: UserId,
    now: Date,
  ): void {
    this.assertEditable();
    if (expectedVersion !== this.props.version)
      throw new BoardVersionConflictException(this.props.version);

    const renamed = changes.name !== undefined && !changes.name.equals(this.props.name);
    const visibilityChanged =
      changes.visibility !== undefined && changes.visibility !== this.props.visibility;
    const described =
      changes.description !== undefined &&
      changes.description.value !== this.props.description.value;
    if (!renamed && !visibilityChanged && !described) return;

    this.props = {
      ...this.props,
      name: changes.name ?? this.props.name,
      description: changes.description ?? this.props.description,
      visibility: changes.visibility ?? this.props.visibility,
      version: this.props.version + 1,
      updatedAt: now,
    };
    if (renamed) this.raise(new BoardRenamed(this.id, this.workspaceId, actorId, now));
    if (visibilityChanged) {
      this.raise(
        new BoardVisibilityChanged(this.id, this.workspaceId, actorId, now, this.props.visibility),
      );
    }
  }

  archive(actorId: UserId, now: Date): void {
    this.assertNotDeleted();
    if (this.props.status === 'ARCHIVED') return;
    this.props = {
      ...this.props,
      status: 'ARCHIVED',
      archivedAt: now,
      version: this.props.version + 1,
      updatedAt: now,
    };
    this.raise(new BoardArchived(this.id, this.workspaceId, actorId, now));
  }

  restoreFromArchive(actorId: UserId, now: Date): void {
    this.assertNotDeleted();
    if (this.props.status !== 'ARCHIVED') return;
    this.props = {
      ...this.props,
      status: 'ACTIVE',
      archivedAt: null,
      version: this.props.version + 1,
      updatedAt: now,
    };
    this.raise(new BoardRestored(this.id, this.workspaceId, actorId, now));
  }

  delete(actorId: UserId, now: Date): void {
    if (this.props.status === 'DELETED') return;
    this.props = {
      ...this.props,
      status: 'DELETED',
      deletedAt: now,
      version: this.props.version + 1,
      updatedAt: now,
    };
    this.raise(new BoardDeleted(this.id, this.workspaceId, actorId, now));
  }

  /**
   * Copies the metadata into a new board owned by the actor. Canvas elements (with fresh identifiers and
   * remapped references) are copied by the canvas module once it exists (Phase 5).
   */
  duplicate(input: { newId: BoardId; ownerId: UserId; name: BoardName; now: Date }): Board {
    this.assertNotDeleted();
    const copy = new Board({
      ...this.props,
      id: input.newId,
      ownerId: input.ownerId,
      name: input.name,
      thumbnailUrl: null,
      visibility: this.props.visibility === 'SHARED_LINK' ? 'WORKSPACE' : this.props.visibility,
      status: 'ACTIVE',
      version: 1,
      createdAt: input.now,
      updatedAt: input.now,
      archivedAt: null,
      deletedAt: null,
    });
    copy.raise(
      new BoardDuplicated(
        input.newId,
        this.workspaceId,
        input.ownerId,
        input.now,
        this.id,
        this.props.kind,
      ),
    );
    return copy;
  }

  private assertNotDeleted(): void {
    if (this.props.status === 'DELETED') throw new BoardNotFoundException();
  }

  private assertEditable(): void {
    this.assertNotDeleted();
    if (this.props.status === 'ARCHIVED') throw new BoardArchivedException();
  }
}

export { BoardId };
