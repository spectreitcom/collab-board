import { AggregateRoot } from '../../../../shared/domain';
import { UserPasswordChanged, UserProfileUpdated, UserRegistered } from '../events/identity.events';
import type { DisplayName, Email, PasswordHash, UserId } from '../value-objects';

export interface UserProps {
  id: UserId;
  email: Email;
  displayName: DisplayName;
  passwordHash: PasswordHash;
  createdAt: Date;
  updatedAt: Date;
}

export class User extends AggregateRoot<UserId> {
  private constructor(private props: UserProps) {
    super(props.id);
  }

  static register(input: {
    id: UserId;
    email: Email;
    displayName: DisplayName;
    passwordHash: PasswordHash;
    now: Date;
  }): User {
    const user = new User({ ...input, createdAt: input.now, updatedAt: input.now });
    user.raise(new UserRegistered(input.id, input.now));
    return user;
  }

  /** Rehydrates a persisted user without raising events. */
  static restore(props: UserProps): User {
    return new User({ ...props });
  }

  get email(): Email {
    return this.props.email;
  }

  get displayName(): DisplayName {
    return this.props.displayName;
  }

  get passwordHash(): PasswordHash {
    return this.props.passwordHash;
  }

  get createdAt(): Date {
    return this.props.createdAt;
  }

  get updatedAt(): Date {
    return this.props.updatedAt;
  }

  updateProfile(displayName: DisplayName, now: Date): void {
    if (displayName.equals(this.props.displayName)) return;
    this.props = { ...this.props, displayName, updatedAt: now };
    this.raise(new UserProfileUpdated(this.id, now));
  }

  changePassword(passwordHash: PasswordHash, now: Date): void {
    this.props = { ...this.props, passwordHash, updatedAt: now };
    this.raise(new UserPasswordChanged(this.id, now));
  }
}
