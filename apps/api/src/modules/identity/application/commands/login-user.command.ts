import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';

import { CLOCK, type Clock } from '../../../../shared/application';
import {
  Email,
  InvalidCredentialsException,
  InvalidEmailException,
  USER_REPOSITORY,
  type UserRepository,
} from '../../domain';
import type { AuthResult } from '../dto/identity.views';
import { PASSWORD_HASHER, type PasswordHasher } from '../ports';
import { type ClientInfo, SessionIssuer } from '../services/session-issuer';

export class LoginUserCommand {
  constructor(
    readonly email: string,
    readonly password: string,
    readonly client: ClientInfo,
  ) {}
}

@CommandHandler(LoginUserCommand)
export class LoginUserHandler implements ICommandHandler<LoginUserCommand, AuthResult> {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly sessions: SessionIssuer,
  ) {}

  async execute(command: LoginUserCommand): Promise<AuthResult> {
    let email: Email;
    try {
      email = Email.create(command.email);
    } catch (error) {
      if (error instanceof InvalidEmailException) throw new InvalidCredentialsException();
      throw error;
    }

    const user = await this.users.findByEmail(email);
    if (!user) {
      // Same cost as a real verification: response time must not reveal registered emails.
      await this.hasher.verifyAgainstDummy(command.password);
      throw new InvalidCredentialsException();
    }

    if (!(await this.hasher.verify(user.passwordHash, command.password))) {
      throw new InvalidCredentialsException();
    }

    return this.sessions.start(user, command.client, this.clock.now());
  }
}
