import type {
  BoardInvitation as BoardInvitationView,
  BoardInvitationList,
  CreatedBoardInvitation,
  CreatedShareLink,
  JoinedBoard,
  ShareLink as ShareLinkView,
  ShareLinkList,
  ShareLinkPreview,
} from '@board/contracts';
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
  SECURE_TOKENS,
  type SecureTokens,
  TRANSACTION_MANAGER,
  type TransactionManager,
  USER_DIRECTORY,
  type UserDirectory,
  WORKSPACE_DIRECTORY,
  WORKSPACE_ENROLLMENT,
  type WorkspaceDirectory,
  type WorkspaceEnrollment,
} from '../../../shared/application';
import { Email, UserId } from '../../../shared/domain';
import {
  assertGrantableRole,
  type Board,
  BoardAccessPolicy,
  BoardInvitation,
  BoardInvitationId,
  BoardInvitationNotFoundException,
  type BoardInvitationRepository,
  BOARD_INVITATION_REPOSITORY,
  BoardNotFoundException,
  BOARD_REPOSITORY,
  type BoardRepository,
  type BoardRole,
  type GrantableBoardRole,
  OwnerPermissionImmutableException,
  ShareLink,
  ShareLinkId,
  ShareLinkNotFoundException,
  type ShareLinkRepository,
  SHARE_LINK_REPOSITORY,
  strongerRole,
} from '../domain';
import { BoardAccess } from './board-access';
import { BoardUnitOfWork } from './commands';

function toInvitationView(invitation: BoardInvitation): BoardInvitationView {
  const s = invitation.toSnapshot();
  return {
    id: s.id,
    boardId: s.boardId,
    email: s.email.value,
    role: s.role,
    invitedBy: s.invitedBy,
    createdAt: s.createdAt.toISOString(),
    expiresAt: s.expiresAt.toISOString(),
  };
}

function toShareLinkView(link: ShareLink): ShareLinkView {
  const s = link.toSnapshot();
  return {
    id: s.id,
    boardId: s.boardId,
    role: s.role,
    createdBy: s.createdBy,
    createdAt: s.createdAt.toISOString(),
    expiresAt: s.expiresAt?.toISOString() ?? null,
  };
}

function asUserId(raw: string): UserId {
  const id = UserId.parse(raw);
  if (!id) throw new BoardNotFoundException();
  return id;
}

/**
 * Brings a user onto a board with at least `role` (accepted invitation, share link): joins the workspace as a guest
 * if needed and grants an explicit permission unless their current access is already as strong. One transaction.
 */
@Injectable()
export class BoardJoiner {
  constructor(
    @Inject(WORKSPACE_DIRECTORY) private readonly workspaces: WorkspaceDirectory,
    @Inject(WORKSPACE_ENROLLMENT) private readonly enrollment: WorkspaceEnrollment,
    private readonly uow: BoardUnitOfWork,
    @Inject(TRANSACTION_MANAGER) private readonly tx: TransactionManager,
  ) {}

  async currentRole(board: Board, userId: string): Promise<BoardRole | null> {
    const membership = await this.workspaces.membership(board.workspaceId, userId);
    return BoardAccessPolicy.resolveRole(board, {
      userId,
      workspaceRole: membership?.role ?? null,
      explicitRole: board.explicitRole(userId),
    });
  }

  async join(input: {
    board: Board;
    userId: UserId;
    role: GrantableBoardRole;
    grantedBy: UserId;
    now: Date;
    source: 'INVITATION' | 'SHARE_LINK';
    /** Saved in the same transaction (e.g. the accepted invitation). */
    invitations?: BoardInvitation[];
  }): Promise<void> {
    const { board, userId, role } = input;
    const current = await this.currentRole(board, userId);
    const alreadyEnough = current !== null && strongerRole(current, role) === current;
    await this.tx.run(async () => {
      if (!alreadyEnough) {
        await this.enrollment.ensureMember(board.workspaceId, userId, input.grantedBy);
        board.grantAtLeast(userId, role, input.grantedBy, input.now, input.source);
      }
      await this.uow.commitAll({ boards: [board], invitations: input.invitations });
    });
  }
}

// ---------------------------------------------------------------------------------------------
// Invitations

export class CreateBoardInvitationCommand {
  constructor(
    readonly actorId: string,
    readonly boardId: string,
    readonly email: string,
    readonly role: string,
  ) {}
}

/**
 * CreateBoardInvitationCommand (spec 12): board managers invite an e-mail address with a role. Earlier pending
 * invitations of the same address are revoked. The token is returned once; registered addressees are also notified
 * in the app (Notifications, through the outbox).
 */
@CommandHandler(CreateBoardInvitationCommand)
export class CreateBoardInvitationHandler implements ICommandHandler<
  CreateBoardInvitationCommand,
  CreatedBoardInvitation
> {
  constructor(
    private readonly access: BoardAccess,
    @Inject(BOARD_INVITATION_REPOSITORY) private readonly invitations: BoardInvitationRepository,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(SECURE_TOKENS) private readonly tokens: SecureTokens,
    private readonly uow: BoardUnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: CreateBoardInvitationCommand): Promise<CreatedBoardInvitation> {
    const { board } = await this.access.require(command.boardId, command.actorId, 'canManage');
    board.assertShareable();
    const role = assertGrantableRole(command.role);
    const email = Email.create(command.email);
    const existing = await this.users.findByEmail(email.value);
    if (existing?.id === board.ownerId) throw new OwnerPermissionImmutableException();

    const now = this.clock.now();
    const previous = await this.invitations.findPending(board.id, now, email);
    previous.forEach((invitation) => invitation.revoke(now));
    const { token, hash } = this.tokens.generate();
    const invitation = BoardInvitation.create({
      id: BoardInvitationId.generate(),
      boardId: board.id,
      email,
      role,
      tokenHash: hash,
      invitedBy: asUserId(command.actorId),
      now,
    });
    await this.uow.commitAll({ invitations: [...previous, invitation] });
    return { invitation: toInvitationView(invitation), token };
  }
}

export class RevokeBoardInvitationCommand {
  constructor(
    readonly actorId: string,
    readonly boardId: string,
    readonly invitationId: string,
  ) {}
}

@CommandHandler(RevokeBoardInvitationCommand)
export class RevokeBoardInvitationHandler implements ICommandHandler<
  RevokeBoardInvitationCommand,
  void
> {
  constructor(
    private readonly access: BoardAccess,
    @Inject(BOARD_INVITATION_REPOSITORY) private readonly invitations: BoardInvitationRepository,
    private readonly uow: BoardUnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: RevokeBoardInvitationCommand): Promise<void> {
    const { board } = await this.access.require(command.boardId, command.actorId, 'canManage');
    const id = BoardInvitationId.parse(command.invitationId);
    const invitation = id ? await this.invitations.findById(id) : null;
    if (!invitation || invitation.boardId !== board.id)
      throw new BoardInvitationNotFoundException();
    invitation.revoke(this.clock.now());
    await this.uow.commitAll({ invitations: [invitation] });
  }
}

export class GetBoardInvitationsQuery {
  constructor(
    readonly userId: string,
    readonly boardId: string,
  ) {}
}

@QueryHandler(GetBoardInvitationsQuery)
export class GetBoardInvitationsHandler implements IQueryHandler<
  GetBoardInvitationsQuery,
  BoardInvitationList
> {
  constructor(
    private readonly access: BoardAccess,
    @Inject(BOARD_INVITATION_REPOSITORY) private readonly invitations: BoardInvitationRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(query: GetBoardInvitationsQuery): Promise<BoardInvitationList> {
    const { board } = await this.access.require(query.boardId, query.userId, 'canManage');
    const pending = await this.invitations.findPending(board.id, this.clock.now());
    return { items: pending.map(toInvitationView) };
  }
}

export class AcceptBoardInvitationCommand {
  constructor(
    readonly actorId: string,
    /** The secret token from the invitation link, or the invitation id (in-app notification). */
    readonly ref: { token: string } | { invitationId: string },
  ) {}
}

/**
 * AcceptBoardInvitationCommand (spec 12): the addressee (matching e-mail) gets the invited role; people outside the
 * board's workspace join it as guests. Accepting never lowers a stronger existing role.
 */
@CommandHandler(AcceptBoardInvitationCommand)
export class AcceptBoardInvitationHandler implements ICommandHandler<
  AcceptBoardInvitationCommand,
  JoinedBoard
> {
  constructor(
    @Inject(BOARD_INVITATION_REPOSITORY) private readonly invitations: BoardInvitationRepository,
    @Inject(BOARD_REPOSITORY) private readonly boards: BoardRepository,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(SECURE_TOKENS) private readonly tokens: SecureTokens,
    private readonly joiner: BoardJoiner,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: AcceptBoardInvitationCommand): Promise<JoinedBoard> {
    const actorId = asUserId(command.actorId);
    const invitation = await this.find(command.ref);
    const [user] = await this.users.findByIds([actorId]);
    const board = invitation ? await this.boards.findById(invitation.boardId) : null;
    if (!invitation || !user || !board || board.status === 'DELETED')
      throw new BoardInvitationNotFoundException();

    const now = this.clock.now();
    invitation.accept(actorId, Email.create(user.email), now);
    await this.joiner.join({
      board,
      userId: actorId,
      role: invitation.role,
      grantedBy: invitation.invitedBy,
      now,
      source: 'INVITATION',
      invitations: [invitation],
    });
    return { boardId: board.id };
  }

  private find(ref: AcceptBoardInvitationCommand['ref']): Promise<BoardInvitation | null> {
    if ('token' in ref) return this.invitations.findByTokenHash(this.tokens.hash(ref.token));
    const id = BoardInvitationId.parse(ref.invitationId);
    return id ? this.invitations.findById(id) : Promise.resolve(null);
  }
}

// ---------------------------------------------------------------------------------------------
// Share links

export class CreateShareLinkCommand {
  constructor(
    readonly actorId: string,
    readonly boardId: string,
    readonly role: string,
    readonly expiresInDays: number | null,
  ) {}
}

/** CreateShareLinkCommand (spec 12): board managers create a link with a role (never ownership) and optional expiry. */
@CommandHandler(CreateShareLinkCommand)
export class CreateShareLinkHandler implements ICommandHandler<
  CreateShareLinkCommand,
  CreatedShareLink
> {
  constructor(
    private readonly access: BoardAccess,
    @Inject(SECURE_TOKENS) private readonly tokens: SecureTokens,
    private readonly uow: BoardUnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: CreateShareLinkCommand): Promise<CreatedShareLink> {
    const { board } = await this.access.require(command.boardId, command.actorId, 'canManage');
    board.assertShareable();
    const { token, hash } = this.tokens.generate();
    const link = ShareLink.create({
      id: ShareLinkId.generate(),
      boardId: board.id,
      role: command.role,
      tokenHash: hash,
      createdBy: asUserId(command.actorId),
      expiresInDays: command.expiresInDays,
      now: this.clock.now(),
    });
    await this.uow.commitAll({ links: [link] });
    return { link: toShareLinkView(link), token };
  }
}

export class RevokeShareLinkCommand {
  constructor(
    readonly actorId: string,
    readonly boardId: string,
    readonly linkId: string,
  ) {}
}

/**
 * RevokeShareLinkCommand (spec 12): the link stops working. People who already joined through it keep their explicit
 * permission until a manager removes it (ADR-018).
 */
@CommandHandler(RevokeShareLinkCommand)
export class RevokeShareLinkHandler implements ICommandHandler<RevokeShareLinkCommand, void> {
  constructor(
    private readonly access: BoardAccess,
    @Inject(SHARE_LINK_REPOSITORY) private readonly links: ShareLinkRepository,
    private readonly uow: BoardUnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: RevokeShareLinkCommand): Promise<void> {
    const { board } = await this.access.require(command.boardId, command.actorId, 'canManage');
    const id = ShareLinkId.parse(command.linkId);
    const link = id ? await this.links.findById(id) : null;
    if (!link || link.boardId !== board.id) throw new ShareLinkNotFoundException();
    link.revoke(asUserId(command.actorId), this.clock.now());
    await this.uow.commitAll({ links: [link] });
  }
}

export class GetBoardShareLinksQuery {
  constructor(
    readonly userId: string,
    readonly boardId: string,
  ) {}
}

@QueryHandler(GetBoardShareLinksQuery)
export class GetBoardShareLinksHandler implements IQueryHandler<
  GetBoardShareLinksQuery,
  ShareLinkList
> {
  constructor(
    private readonly access: BoardAccess,
    @Inject(SHARE_LINK_REPOSITORY) private readonly links: ShareLinkRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(query: GetBoardShareLinksQuery): Promise<ShareLinkList> {
    const { board } = await this.access.require(query.boardId, query.userId, 'canManage');
    const active = await this.links.findActive(board.id, this.clock.now());
    return { items: active.map(toShareLinkView) };
  }
}

/** Resolves an active link on a board with link sharing turned on; anything else is "not found". */
async function activeLink(
  rawToken: string,
  links: ShareLinkRepository,
  boards: BoardRepository,
  tokens: SecureTokens,
  now: Date,
): Promise<{ link: ShareLink; board: Board }> {
  const link = await links.findByTokenHash(tokens.hash(rawToken));
  if (!link) throw new ShareLinkNotFoundException();
  link.assertActive(now);
  const board = await boards.findById(link.boardId);
  if (!board || board.status === 'DELETED') throw new ShareLinkNotFoundException();
  board.assertLinkSharingEnabled();
  return { link, board };
}

export class GetShareLinkPreviewQuery {
  constructor(
    readonly userId: string,
    readonly token: string,
  ) {}
}

/** What the link gives, shown before joining (authenticated users only — spec 12). */
@QueryHandler(GetShareLinkPreviewQuery)
export class GetShareLinkPreviewHandler implements IQueryHandler<
  GetShareLinkPreviewQuery,
  ShareLinkPreview
> {
  constructor(
    @Inject(SHARE_LINK_REPOSITORY) private readonly links: ShareLinkRepository,
    @Inject(BOARD_REPOSITORY) private readonly boards: BoardRepository,
    @Inject(SECURE_TOKENS) private readonly tokens: SecureTokens,
    private readonly joiner: BoardJoiner,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(query: GetShareLinkPreviewQuery): Promise<ShareLinkPreview> {
    const { link, board } = await activeLink(
      query.token,
      this.links,
      this.boards,
      this.tokens,
      this.clock.now(),
    );
    const s = link.toSnapshot();
    return {
      boardId: board.id,
      boardName: board.name.value,
      role: s.role,
      expiresAt: s.expiresAt?.toISOString() ?? null,
      currentRole: await this.joiner.currentRole(board, query.userId),
    };
  }
}

export class JoinBoardViaShareLinkCommand {
  constructor(
    readonly actorId: string,
    readonly token: string,
  ) {}
}

/** Redeems a share link: the caller gets the link's role (at least), joining the workspace as a guest if needed. */
@CommandHandler(JoinBoardViaShareLinkCommand)
export class JoinBoardViaShareLinkHandler implements ICommandHandler<
  JoinBoardViaShareLinkCommand,
  JoinedBoard
> {
  constructor(
    @Inject(SHARE_LINK_REPOSITORY) private readonly links: ShareLinkRepository,
    @Inject(BOARD_REPOSITORY) private readonly boards: BoardRepository,
    @Inject(SECURE_TOKENS) private readonly tokens: SecureTokens,
    private readonly joiner: BoardJoiner,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: JoinBoardViaShareLinkCommand): Promise<JoinedBoard> {
    const now = this.clock.now();
    const { link, board } = await activeLink(
      command.token,
      this.links,
      this.boards,
      this.tokens,
      now,
    );
    await this.joiner.join({
      board,
      userId: asUserId(command.actorId),
      role: link.role,
      grantedBy: link.createdBy,
      now,
      source: 'SHARE_LINK',
    });
    return { boardId: board.id };
  }
}
