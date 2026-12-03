import { Inject, Injectable } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';

import {
  BOARD_CONTENT_COPIERS,
  type BoardContentCopierRegistry,
  CLOCK,
  type Clock,
  OUTBOX,
  type Outbox,
  type OutboxableDomainEvent,
  toIntegrationEvent,
  TRANSACTION_MANAGER,
  type TransactionManager,
  WORKSPACE_DIRECTORY,
  type WorkspaceDirectory,
} from '../../../shared/application';
import { UserId } from '../../../shared/domain';
import {
  Board,
  BoardDescription,
  BoardId,
  BoardName,
  BoardPermissionDeniedException,
  BOARD_FAVORITES,
  BOARD_INVITATION_REPOSITORY,
  BOARD_REPOSITORY,
  type BoardFavorites,
  type BoardInvitation,
  type BoardInvitationRepository,
  type BoardKind,
  type BoardRepository,
  type BoardVisibility,
  SHARE_LINK_REPOSITORY,
  type ShareLink,
  type ShareLinkRepository,
} from '../domain';
import { BoardAccess } from './board-access';
import { BoardViews } from './board-views';
import type { BoardView } from './views';

/**
 * Saves boards, invitations and share links and enqueues their domain events (outbox) in one transaction. Joins an
 * active transaction (e.g. together with a workspace guest enrollment).
 */
@Injectable()
export class BoardUnitOfWork {
  constructor(
    @Inject(BOARD_REPOSITORY) private readonly boards: BoardRepository,
    @Inject(BOARD_INVITATION_REPOSITORY) private readonly invitations: BoardInvitationRepository,
    @Inject(SHARE_LINK_REPOSITORY) private readonly links: ShareLinkRepository,
    @Inject(TRANSACTION_MANAGER) private readonly tx: TransactionManager,
    @Inject(OUTBOX) private readonly outbox: Outbox,
  ) {}

  commit(...boards: Board[]): Promise<void> {
    return this.commitAll({ boards });
  }

  async commitAll(changes: {
    boards?: Board[];
    invitations?: BoardInvitation[];
    links?: ShareLink[];
  }): Promise<void> {
    await this.tx.run(async () => {
      const events: OutboxableDomainEvent[] = [];
      for (const board of changes.boards ?? []) {
        await this.boards.save(board);
        events.push(...(board.pullDomainEvents() as OutboxableDomainEvent[]));
      }
      for (const invitation of changes.invitations ?? []) {
        await this.invitations.save(invitation);
        events.push(...(invitation.pullDomainEvents() as OutboxableDomainEvent[]));
      }
      for (const link of changes.links ?? []) {
        await this.links.save(link);
        events.push(...(link.pullDomainEvents() as OutboxableDomainEvent[]));
      }
      await this.outbox.enqueue(events.map(toIntegrationEvent));
    });
  }
}

const asUserId = (raw: string) => raw as UserId;

export class CreateBoardCommand {
  constructor(
    readonly actorId: string,
    readonly workspaceId: string,
    readonly name: string,
    readonly description: string | undefined,
    readonly visibility: BoardVisibility,
    readonly kind: BoardKind = 'WHITEBOARD',
  ) {}
}

@CommandHandler(CreateBoardCommand)
export class CreateBoardHandler implements ICommandHandler<CreateBoardCommand, BoardView> {
  constructor(
    @Inject(WORKSPACE_DIRECTORY) private readonly workspaces: WorkspaceDirectory,
    private readonly uow: BoardUnitOfWork,
    private readonly views: BoardViews,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: CreateBoardCommand): Promise<BoardView> {
    const membership = await this.workspaces.membership(command.workspaceId, command.actorId);
    // Not a member (or unknown workspace): same answer as for missing workspaces.
    if (!membership) throw new BoardPermissionDeniedException('create boards in this workspace');
    if (membership.role === 'GUEST')
      throw new BoardPermissionDeniedException('create boards in this workspace');

    const board = Board.create({
      id: BoardId.generate(),
      workspaceId: membership.workspaceId,
      ownerId: asUserId(command.actorId),
      name: BoardName.create(command.name),
      description:
        command.description !== undefined
          ? BoardDescription.create(command.description)
          : undefined,
      visibility: command.visibility,
      kind: command.kind,
      now: this.clock.now(),
    });
    await this.uow.commit(board);
    return this.views.byId(board.id, command.actorId);
  }
}

export class UpdateBoardCommand {
  constructor(
    readonly actorId: string,
    readonly boardId: string,
    readonly changes: { name?: string; description?: string; visibility?: BoardVisibility },
    readonly expectedVersion: number,
  ) {}
}

@CommandHandler(UpdateBoardCommand)
export class UpdateBoardHandler implements ICommandHandler<UpdateBoardCommand, BoardView> {
  constructor(
    private readonly access: BoardAccess,
    private readonly uow: BoardUnitOfWork,
    private readonly views: BoardViews,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: UpdateBoardCommand): Promise<BoardView> {
    const { board } = await this.access.require(command.boardId, command.actorId, 'canManage');
    const { name, description, visibility } = command.changes;
    board.update(
      {
        name: name !== undefined ? BoardName.create(name) : undefined,
        description: description !== undefined ? BoardDescription.create(description) : undefined,
        visibility,
      },
      command.expectedVersion,
      asUserId(command.actorId),
      this.clock.now(),
    );
    await this.uow.commit(board);
    return this.views.byId(board.id, command.actorId);
  }
}

type Lifecycle = 'archive' | 'restore' | 'delete';

export class ChangeBoardLifecycleCommand {
  constructor(
    readonly actorId: string,
    readonly boardId: string,
    readonly action: Lifecycle,
  ) {}
}

/** Archive / restore (managers) and delete (owners per the permission matrix). */
@CommandHandler(ChangeBoardLifecycleCommand)
export class ChangeBoardLifecycleHandler implements ICommandHandler<
  ChangeBoardLifecycleCommand,
  void
> {
  constructor(
    private readonly access: BoardAccess,
    private readonly uow: BoardUnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: ChangeBoardLifecycleCommand): Promise<void> {
    const capability = command.action === 'delete' ? 'canDelete' : 'canManage';
    const { board } = await this.access.require(command.boardId, command.actorId, capability);
    const actor = asUserId(command.actorId);
    const now = this.clock.now();
    if (command.action === 'archive') board.archive(actor, now);
    else if (command.action === 'restore') board.restoreFromArchive(actor, now);
    else board.delete(actor, now);
    await this.uow.commit(board);
  }
}

export class DuplicateBoardCommand {
  constructor(
    readonly actorId: string,
    readonly boardId: string,
    readonly name: string | undefined,
  ) {}
}

/**
 * A copy of a map at the topic limit (10 000 topics) took about 3 s in the integration test, close to Prisma's 5 s
 * default transaction timeout; the copy gets more room.
 */
export const DUPLICATE_TRANSACTION_TIMEOUT_MS = 30_000;

/**
 * Anyone who can view the board and create boards in its workspace may duplicate it; they own the copy. The content
 * copier of the board kind (if any) copies the content in the same transaction, so the copy is a consistent snapshot.
 */
@CommandHandler(DuplicateBoardCommand)
export class DuplicateBoardHandler implements ICommandHandler<DuplicateBoardCommand, BoardView> {
  constructor(
    private readonly access: BoardAccess,
    @Inject(WORKSPACE_DIRECTORY) private readonly workspaces: WorkspaceDirectory,
    private readonly uow: BoardUnitOfWork,
    private readonly views: BoardViews,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(TRANSACTION_MANAGER) private readonly tx: TransactionManager,
    @Inject(BOARD_CONTENT_COPIERS) private readonly copiers: BoardContentCopierRegistry,
  ) {}

  async execute(command: DuplicateBoardCommand): Promise<BoardView> {
    const { board } = await this.access.require(command.boardId, command.actorId);
    const membership = await this.workspaces.membership(board.workspaceId, command.actorId);
    if (!membership || membership.role === 'GUEST') {
      throw new BoardPermissionDeniedException('create boards in this workspace');
    }
    const name = command.name ?? `${board.name.value} (copy)`.slice(0, 120);
    const now = this.clock.now();
    const copy = board.duplicate({
      newId: BoardId.generate(),
      ownerId: asUserId(command.actorId),
      name: BoardName.create(name),
      now,
    });
    await this.tx.run(
      async () => {
        await this.uow.commit(copy);
        await this.copiers.copierFor(board.kind)?.copy({
          sourceBoardId: board.id,
          targetBoardId: copy.id,
          actorId: command.actorId,
          now,
        });
      },
      { timeoutMs: DUPLICATE_TRANSACTION_TIMEOUT_MS },
    );
    return this.views.byId(copy.id, command.actorId);
  }
}

export class SetBoardFavoriteCommand {
  constructor(
    readonly actorId: string,
    readonly boardId: string,
    readonly favorite: boolean,
  ) {}
}

/** Favorites are per user and idempotent; only viewable boards can be favorited. */
@CommandHandler(SetBoardFavoriteCommand)
export class SetBoardFavoriteHandler implements ICommandHandler<SetBoardFavoriteCommand, void> {
  constructor(
    private readonly access: BoardAccess,
    @Inject(BOARD_FAVORITES) private readonly favorites: BoardFavorites,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: SetBoardFavoriteCommand): Promise<void> {
    const { board } = await this.access.require(command.boardId, command.actorId);
    if (command.favorite) await this.favorites.add(command.actorId, board.id, this.clock.now());
    else await this.favorites.remove(command.actorId, board.id);
  }
}
