import type { User } from '../aggregates/user';
import type { Email, UserId } from '../value-objects';

export const USER_REPOSITORY = Symbol('UserRepository');

export interface UserRepository {
  findById(id: UserId): Promise<User | null>;
  findByEmail(email: Email): Promise<User | null>;
  /** Inserts or updates. Throws EmailAlreadyTakenException on a unique email violation. */
  save(user: User): Promise<void>;
}
