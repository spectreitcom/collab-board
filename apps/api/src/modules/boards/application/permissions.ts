import type { BoardAccessEntry, BoardAccessList } from '@board/contracts';
import { Inject, Injectable } from '@nestjs/common';
import {
  CommandHandler,
  type ICommandHandler,
  type IQueryHandler,
  QueryHandler,
} from '@nestjs/cqrs';

import {
  CLOCK,
  type Clock,
  USER_DIRECTORY,
  type UserDirectory,
  WORKSPACE_DIRECTORY,
  type WorkspaceDirectory,
} from '../../../shared/application';
import type { UserId } from '../../../shared/domain';
import {
  type Board,
  BoardPermissionNotFoundException,
  PermissionTargetNotMemberException,
} from '../domain';
import { BoardAccess } from './board-access';
import { BoardUnitOfWork } from './commands';

/** Owner first, then explicit permissions by name (users the directory no longer knows are skipped). */
@Injectable()
export class BoardAccessListBuilder {
  constructor(@Inject(USER_DIRECTORY) private readonly users: UserDirectory) {}

  async build(board: Board): Promise<BoardAccessList> {
    const entries = board.permissionEntries();
    const users = new Map(
      (await this.users.findByIds([board.ownerId, ...entries.map((e) => e.userId)])).map((u) => [
        u.id,
        u,
      ]),
    );
    const owner = users.get(board.ownerId);
    const explicit: BoardAccessEntry[] = entries.flatMap((entry) => {
      const user = users.get(entry.userId);
      return user
        ? [
            {
              userId: user.id,
              displayName: user.displayName,
              email: user.email,
              role: entry.role,
              source: 'EXPLICIT' as const,
              grantedAt: entry.createdAt.toISOString(),
            },
          ]
        : [];
    });
    explicit.sort((a, b) => a.displayName.localeCompare(b.displayName));
    return {
      items: [
        ...(owner
          ? [
              {
                userId: owner.id,
                displayName: owner.displayName,
                email: owner.email,
                role: 'OWNER' as const,
                source: 'OWNER' as const,
                grantedAt: null,
              },
            ]
          : []),
        ...explicit,
      ],
    };
  }
}

export class GetBoardPermissionsQuery {
  constructor(
    readonly userId: string,
    readonly boardId: string,
  ) {}
}

/** GetBoardPermissionsQuery (spec 12): who has access beyond the workspace defaults. Anyone who can view the board. */
@QueryHandler(GetBoardPermissionsQuery)
export class GetBoardPermissionsHandler implements IQueryHandler<
  GetBoardPermissionsQuery,
  BoardAccessList
> {
  constructor(
    private readonly access: BoardAccess,
    private readonly list: BoardAccessListBuilder,
  ) {}

  async execute(query: GetBoardPermissionsQuery): Promise<BoardAccessList> {
    const { board } = await this.access.require(query.boardId, query.userId);
    return this.list.build(board);
  }
}

export class GrantBoardPermissionCommand {
  constructor(
    readonly actorId: string,
    readonly boardId: string,
    readonly userId: string,
    readonly role: string,
    /** PATCH changes an existing permission only. */
    readonly mustExist = false,
  ) {}
}

/**
 * Grant/ChangeBoardPermissionCommand (spec 12): board managers (owner, workspace owners/admins) give a member or guest
 * of the board's workspace a role. The change reaches open connections through the outbox (Collaboration re-checks
 * their access).
 */
@CommandHandler(GrantBoardPermissionCommand)
export class GrantBoardPermissionHandler implements ICommandHandler<
  GrantBoardPermissionCommand,
  BoardAccessList
> {
  constructor(
    private readonly access: BoardAccess,
    @Inject(WORKSPACE_DIRECTORY) private readonly workspaces: WorkspaceDirectory,
    private readonly uow: BoardUnitOfWork,
    private readonly list: BoardAccessListBuilder,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: GrantBoardPermissionCommand): Promise<BoardAccessList> {
    const { board } = await this.access.require(command.boardId, command.actorId, 'canManage');
    if (command.mustExist && !board.explicitRole(command.userId))
      throw new BoardPermissionNotFoundException();
    if (!(await this.workspaces.membership(board.workspaceId, command.userId)))
      throw new PermissionTargetNotMemberException();
    board.grantPermission(
      command.userId,
      command.role,
      command.actorId as UserId,
      this.clock.now(),
    );
    await this.uow.commit(board);
    return this.list.build(board);
  }
}

export class RevokeBoardPermissionCommand {
  constructor(
    readonly actorId: string,
    readonly boardId: string,
    readonly userId: string,
  ) {}
}

/** RevokeBoardPermissionCommand (spec 12): revoked users lose access to subsequent operations. */
@CommandHandler(RevokeBoardPermissionCommand)
export class RevokeBoardPermissionHandler implements ICommandHandler<
  RevokeBoardPermissionCommand,
  void
> {
  constructor(
    private readonly access: BoardAccess,
    private readonly uow: BoardUnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: RevokeBoardPermissionCommand): Promise<void> {
    const { board } = await this.access.require(command.boardId, command.actorId, 'canManage');
    board.revokePermission(command.userId, command.actorId as UserId, this.clock.now());
    await this.uow.commit(board);
  }
}
