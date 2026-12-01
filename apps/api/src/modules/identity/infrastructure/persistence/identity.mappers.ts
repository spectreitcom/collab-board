import type { Session as SessionRow, User as UserRow } from '../../../../generated/prisma/client';
import {
  DisplayName,
  Email,
  PasswordHash,
  Session,
  type SessionId,
  User,
  type UserId,
} from '../../domain';

export const UserMapper = {
  toDomain(row: UserRow): User {
    return User.restore({
      id: row.id as UserId,
      email: Email.create(row.email),
      displayName: DisplayName.create(row.displayName),
      passwordHash: PasswordHash.fromHashed(row.passwordHash),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  },

  toRow(user: User): UserRow {
    return {
      id: user.id,
      email: user.email.value,
      displayName: user.displayName.value,
      passwordHash: user.passwordHash.value,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  },
};

export const SessionMapper = {
  toDomain(row: SessionRow): Session {
    return Session.restore({ ...row, id: row.id as SessionId, userId: row.userId as UserId });
  },

  toRow(session: Session): SessionRow {
    return { ...session.toSnapshot() };
  },
};
