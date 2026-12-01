import { Inject } from '@nestjs/common';
import { CommandHandler, EventBus, type ICommandHandler } from '@nestjs/cqrs';

import {
  CLOCK,
  type Clock,
  TRANSACTION_MANAGER,
  type TransactionManager,
} from '../../../../shared/application';
import {
  DisplayName,
  Email,
  EmailAlreadyTakenException,
  Password,
  User,
  USER_REPOSITORY,
  UserId,
  type UserRepository,
} from '../../domain';
import type { AuthResult } from '../dto/identity.views';
import { PASSWORD_HASHER, type PasswordHasher } from '../ports';
import { type ClientInfo, SessionIssuer } from '../services/session-issuer';

export class RegisterUserCommand {
  constructor(
    readonly email: string,
    readonly password: string,
    readonly displayName: string,
    readonly client: ClientInfo,
  ) {}
}

/** Creates the account and signs the user in (first session) in one transaction. */
@CommandHandler(RegisterUserCommand)
export class RegisterUserHandler implements ICommandHandler<RegisterUserCommand, AuthResult> {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(TRANSACTION_MANAGER) private readonly tx: TransactionManager,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly sessions: SessionIssuer,
    private readonly events: EventBus,
  ) {}

  async execute(command: RegisterUserCommand): Promise<AuthResult> {
    const email = Email.create(command.email);
    const displayName = DisplayName.create(command.displayName);
    const password = Password.create(command.password);

    if (await this.users.findByEmail(email)) throw new EmailAlreadyTakenException();

    const passwordHash = await this.hasher.hash(password);
    const now = this.clock.now();
    const user = User.register({ id: UserId.generate(), email, displayName, passwordHash, now });

    const result = await this.tx.run(async () => {
      await this.users.save(user);
      return this.sessions.start(user, command.client, now);
    });

    this.events.publishAll(user.pullDomainEvents());
    return result;
  }
}
