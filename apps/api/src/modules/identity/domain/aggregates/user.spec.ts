import { UserPasswordChanged, UserProfileUpdated, UserRegistered } from '../events/identity.events';
import { DisplayName, Email, PasswordHash, UserId } from '../value-objects';
import { User } from './user';

const now = new Date('2026-12-01T10:00:00Z');
const later = new Date('2026-12-01T11:00:00Z');

function registerUser(): User {
  return User.register({
    id: UserId.generate(),
    email: Email.create('ada@example.com'),
    displayName: DisplayName.create('Ada'),
    passwordHash: PasswordHash.fromHashed('hash-1'),
    now,
  });
}

describe('User', () => {
  it('raises UserRegistered on registration', () => {
    const user = registerUser();
    const events = user.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(UserRegistered);
    expect(user.createdAt).toEqual(now);
  });

  it('updates the profile only when the name changes', () => {
    const user = registerUser();
    user.pullDomainEvents();

    user.updateProfile(DisplayName.create('Ada'), later);
    expect(user.pullDomainEvents()).toEqual([]);

    user.updateProfile(DisplayName.create('Ada L.'), later);
    expect(user.displayName.value).toBe('Ada L.');
    expect(user.updatedAt).toEqual(later);
    expect(user.pullDomainEvents()[0]).toBeInstanceOf(UserProfileUpdated);
  });

  it('changes the password hash', () => {
    const user = registerUser();
    user.pullDomainEvents();
    user.changePassword(PasswordHash.fromHashed('hash-2'), later);
    expect(user.passwordHash.value).toBe('hash-2');
    expect(user.pullDomainEvents()[0]).toBeInstanceOf(UserPasswordChanged);
  });

  it('does not raise events when restored from persistence', () => {
    const user = User.restore({
      id: UserId.generate(),
      email: Email.create('ada@example.com'),
      displayName: DisplayName.create('Ada'),
      passwordHash: PasswordHash.fromHashed('hash'),
      createdAt: now,
      updatedAt: now,
    });
    expect(user.pullDomainEvents()).toEqual([]);
  });
});
