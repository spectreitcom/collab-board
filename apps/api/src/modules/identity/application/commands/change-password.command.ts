import { Inject } from '@nestjs/common';
import { CommandHandler, EventBus, type ICommandHandler } from '@nestjs/cqrs';

import {
  CLOCK,
  type Clock,
  TRANSACTION_MANAGER,
  type TransactionManager,
} from '../../../../shared/application';
import {
  InvalidCredentialsException,
  Password,
  SESSION_REPOSITORY,
  type SessionId,
  type SessionRepository,
  USER_REPOSITORY,
  type UserId,
  UserNotFoundException,
  type UserRepository,
} from '../../domain';
import {
  PASSWORD_HASHER,
  type PasswordHasher,
  SESSION_REVOCATION_LIST,
  type SessionRevocationList,
} from '../ports';

export class ChangePasswordCommand {
  constructor(
    readonly userId: UserId,
    readonly currentSessionId: SessionId,
    readonly currentPassword: string,
    readonly newPassword: string,
  ) {}
}

/** Changes the password and signs out every other session of the user. */
@CommandHandler(ChangePasswordCommand)
export class ChangePasswordHandler implements ICommandHandler<ChangePasswordCommand, void> {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(SESSION_REPOSITORY) private readonly sessions: SessionRepository,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(SESSION_REVOCATION_LIST) private readonly revocations: SessionRevocationList,
    @Inject(TRANSACTION_MANAGER) private readonly tx: TransactionManager,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly events: EventBus,
  ) {}

  async execute(command: ChangePasswordCommand): Promise<void> {
    const user = await this.users.findById(command.userId);
    if (!user) throw new UserNotFoundException();
    if (!(await this.hasher.verify(user.passwordHash, command.currentPassword))) {
      throw new InvalidCredentialsException();
    }

    const newHash = await this.hasher.hash(Password.create(command.newPassword));
    const now = this.clock.now();
    user.changePassword(newHash, now);

    const revoked = await this.tx.run(async () => {
      await this.users.save(user);
      const others = (await this.sessions.findActiveByUserId(user.id, now)).filter(
        (session) => session.id !== command.currentSessionId,
      );
      for (const session of others) {
        session.revoke('PASSWORD_CHANGED', now);
        await this.sessions.save(session);
      }
      return others;
    });

    await Promise.all(revoked.map((session) => this.revocations.add(session.id)));
    this.events.publishAll([
      ...user.pullDomainEvents(),
      ...revoked.flatMap((s) => s.pullDomainEvents()),
    ]);
  }
}
