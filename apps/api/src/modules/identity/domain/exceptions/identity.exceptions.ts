import { DomainException } from '../../../../shared/domain';

export class InvalidEmailException extends DomainException {
  readonly reason = 'INVALID_EMAIL';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super('Email address is invalid');
  }
}

export class WeakPasswordException extends DomainException {
  readonly reason = 'WEAK_PASSWORD';
  readonly category = 'RULE_VIOLATION' as const;
}

export class InvalidDisplayNameException extends DomainException {
  readonly reason = 'INVALID_DISPLAY_NAME';
  readonly category = 'RULE_VIOLATION' as const;
}

export class EmailAlreadyTakenException extends DomainException {
  readonly reason = 'EMAIL_ALREADY_TAKEN';
  readonly category = 'CONFLICT' as const;
  constructor() {
    super('An account with this email already exists');
  }
}

/** Deliberately vague: never reveal whether the email or the password was wrong. */
export class InvalidCredentialsException extends DomainException {
  readonly reason = 'INVALID_CREDENTIALS';
  readonly category = 'UNAUTHENTICATED' as const;
  constructor() {
    super('Invalid email or password');
  }
}

export class InvalidRefreshTokenException extends DomainException {
  readonly reason = 'INVALID_REFRESH_TOKEN';
  readonly category = 'UNAUTHENTICATED' as const;
  constructor() {
    super('Session is invalid or has expired');
  }
}

/** The token was rotated moments ago by a concurrent request; the caller should retry with the new cookie. */
export class RefreshTokenAlreadyRotatedException extends DomainException {
  readonly reason = 'REFRESH_TOKEN_ROTATED';
  readonly category = 'UNAUTHENTICATED' as const;
  constructor() {
    super('Session was refreshed by another request');
  }
}

export class UserNotFoundException extends DomainException {
  readonly reason = 'USER_NOT_FOUND';
  readonly category = 'NOT_FOUND' as const;
  constructor() {
    super('User not found');
  }
}

export class SessionNotFoundException extends DomainException {
  readonly reason = 'SESSION_NOT_FOUND';
  readonly category = 'NOT_FOUND' as const;
  constructor() {
    super('Session not found');
  }
}
