import type { Prisma } from '../../../generated/prisma/client';
import { PrismaTransactionManager } from './prisma-transaction-manager';
import type { PrismaService } from './prisma.service';

type TransactionOptions = { timeout?: number } | undefined;

function managerWithFakePrisma() {
  const options: TransactionOptions[] = [];
  const client = {} as Prisma.TransactionClient;
  const prisma = {
    $transaction: <T>(
      work: (tx: Prisma.TransactionClient) => Promise<T>,
      opts?: TransactionOptions,
    ): Promise<T> => {
      options.push(opts);
      return work(client);
    },
  } as unknown as PrismaService;
  return { manager: new PrismaTransactionManager(prisma), options, client };
}

describe('PrismaTransactionManager', () => {
  it('runs the work in a transaction whose client repositories join', async () => {
    const { manager, client } = managerWithFakePrisma();
    const seen = await manager.run(() => Promise.resolve(manager.executor));
    expect(seen).toBe(client);
  });

  it('passes an explicit timeout to the transaction and none by default', async () => {
    const { manager, options } = managerWithFakePrisma();
    await manager.run(() => Promise.resolve());
    await manager.run(() => Promise.resolve(), { timeoutMs: 30_000 });
    expect(options).toEqual([undefined, { timeout: 30_000 }]);
  });
});
