import { Injectable } from '@nestjs/common';

import { Prisma } from '../../../../generated/prisma/client';
import { PrismaTransactionManager } from '../../../../shared/infrastructure/prisma/prisma-transaction-manager';
import {
  type Email,
  EmailAlreadyTakenException,
  type User,
  type UserId,
  type UserRepository,
} from '../../domain';
import { UserMapper } from './identity.mappers';

@Injectable()
export class PrismaUserRepository implements UserRepository {
  constructor(private readonly tx: PrismaTransactionManager) {}

  async findById(id: UserId): Promise<User | null> {
    const row = await this.tx.executor.user.findUnique({ where: { id } });
    return row ? UserMapper.toDomain(row) : null;
  }

  async findByEmail(email: Email): Promise<User | null> {
    const row = await this.tx.executor.user.findUnique({ where: { email: email.value } });
    return row ? UserMapper.toDomain(row) : null;
  }

  async save(user: User): Promise<void> {
    const { id, ...data } = UserMapper.toRow(user);
    try {
      await this.tx.executor.user.upsert({ where: { id }, create: { id, ...data }, update: data });
    } catch (error) {
      // Two concurrent registrations can both pass the pre-check; the unique index decides.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new EmailAlreadyTakenException();
      }
      throw error;
    }
  }
}
