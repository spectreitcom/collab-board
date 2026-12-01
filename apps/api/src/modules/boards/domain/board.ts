import { AggregateRoot, type UserId } from '../../../shared/domain';
import {
  BoardArchived,
  BoardCreated,
  BoardDeleted,
  BoardDuplicated,
  BoardRenamed,
  BoardRestored,
  BoardVisibilityChanged,
} from './board.events';
import {
  BoardArchivedException,
  BoardNotFoundException,
  BoardVersionConflictException,
  UnsupportedBoardVisibilityException,
} from './board.exceptions';
import { BoardId } from './board-ids';
import { BoardDescription, type BoardName } from './board-name';

export type BoardVisibility = 'PRIVATE' | 'WORKSPACE' | 'SHARED_LINK';
export type BoardStatus = 'ACTIVE' | 'ARCHIVED' | 'DELETED';

export interface BoardProps {
  id: BoardId;
  workspaceId: string;
  ownerId: UserId;
  name: BoardName;
  description: BoardDescription;
  thumbnailUrl: string | null;
  visibility: BoardVisibility;
  status: BoardStatus;
  /** Metadata version (optimistic concurrency); independent of the canvas revision. */
  version: number;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
  deletedAt: Date | null;
}

/**
 * Board lifecycle and metadata. Never holds canvas elements (a board may contain thousands).
 * Archived boards are read-only; deleted boards behave as missing.
 */
export class Board extends AggregateRoot<BoardId> {
  /** Version as loaded, used by the repository for the optimistic concurrency check. */
  readonly loadedVersion: number;

  private constructor(private props: BoardProps) {
    super(props.id);
    this.loadedVersion = props.version;
  }

  static create(input: {
    id: BoardId;
    workspaceId: string;
    ownerId: UserId;
    name: BoardName;
    description?: BoardDescription;
    visibility: BoardVisibility;
    now: Date;
  }): Board {
    assertSupportedVisibility(input.visibility);
    const board = new Board({
      id: input.id,
      workspaceId: input.workspaceId,
      ownerId: input.ownerId,
      name: input.name,
      description: input.description ?? BoardDescription.empty(),
      thumbnailUrl: null,
      visibility: input.visibility,
      status: 'ACTIVE',
      version: 1,
      createdAt: input.now,
      updatedAt: input.now,
      archivedAt: null,
      deletedAt: null,
    });
    board.raise(new BoardCreated(input.id, input.workspaceId, input.ownerId, input.now));
    return board;
  }

  static restore(props: BoardProps): Board {
    return new Board({ ...props });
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

  update(
    changes: { name?: BoardName; description?: BoardDescription; visibility?: BoardVisibility },
    expectedVersion: number,
    actorId: UserId,
    now: Date,
  ): void {
    this.assertEditable();
    if (expectedVersion !== this.props.version)
      throw new BoardVersionConflictException(this.props.version);
    if (changes.visibility) assertSupportedVisibility(changes.visibility);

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
      new BoardDuplicated(input.newId, this.workspaceId, input.ownerId, input.now, this.id),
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

function assertSupportedVisibility(visibility: BoardVisibility): void {
  if (visibility === 'SHARED_LINK') throw new UnsupportedBoardVisibilityException();
}

export { BoardId };
