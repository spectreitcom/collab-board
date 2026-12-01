import { Inject } from '@nestjs/common';
import { CommandHandler, EventBus, type ICommandHandler } from '@nestjs/cqrs';

import { CLOCK, type Clock } from '../../../../shared/application';
import {
  SESSION_REPOSITORY,
  SessionId,
  SessionNotFoundException,
  type SessionRepository,
  type UserId,
} from '../../domain';
import { SESSION_REVOCATION_LIST, type SessionRevocationList } from '../ports';

export class RevokeSessionCommand {
  constructor(
    readonly userId: UserId,
    readonly sessionId: string,
  ) {}
}

@CommandHandler(RevokeSessionCommand)
export class RevokeSessionHandler implements ICommandHandler<RevokeSessionCommand, void> {
  constructor(
    @Inject(SESSION_REPOSITORY) private readonly sessions: SessionRepository,
    @Inject(SESSION_REVOCATION_LIST) private readonly revocations: SessionRevocationList,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly events: EventBus,
  ) {}

  async execute(command: RevokeSessionCommand): Promise<void> {
    const id = SessionId.parse(command.sessionId);
    const session = id ? await this.sessions.findById(id) : null;
    // Another user's session is reported as missing (no IDOR, no existence leak).
    if (!session || session.userId !== command.userId) throw new SessionNotFoundException();

    session.revoke('REVOKED_BY_USER', this.clock.now());
    await this.sessions.save(session);
    await this.revocations.add(session.id);
    this.events.publishAll(session.pullDomainEvents());
  }
}
