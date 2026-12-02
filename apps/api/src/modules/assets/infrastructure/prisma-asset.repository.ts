import { Injectable } from '@nestjs/common';

import type { UserId } from '../../../shared/domain';
import { PrismaTransactionManager } from '../../../shared/infrastructure/prisma/prisma-transaction-manager';
import { Asset, type AssetId, type AssetMimeType, type AssetRepository } from '../domain';

type AssetRow = NonNullable<
  Awaited<ReturnType<PrismaTransactionManager['executor']['asset']['findUnique']>>
>;

function toDomain(row: AssetRow): Asset {
  return Asset.restore({
    ...row,
    id: row.id as AssetId,
    uploadedBy: row.uploadedBy as UserId,
    mimeType: row.mimeType as AssetMimeType,
  });
}

@Injectable()
export class PrismaAssetRepository implements AssetRepository {
  constructor(private readonly tx: PrismaTransactionManager) {}

  async findById(id: AssetId): Promise<Asset | null> {
    const row = await this.tx.executor.asset.findUnique({ where: { id } });
    return row ? toDomain(row) : null;
  }

  async save(asset: Asset): Promise<void> {
    const data = asset.toSnapshot();
    await this.tx.executor.asset.upsert({ where: { id: data.id }, create: data, update: data });
  }

  async delete(id: AssetId): Promise<void> {
    await this.tx.executor.asset.deleteMany({ where: { id } });
  }

  async usedBytes(workspaceId: string): Promise<number> {
    const result = await this.tx.executor.asset.aggregate({
      where: { workspaceId },
      _sum: { size: true },
    });
    return result._sum.size ?? 0;
  }

  async findPendingCreatedBefore(before: Date, limit: number): Promise<Asset[]> {
    const rows = await this.tx.executor.asset.findMany({
      where: { status: 'PENDING', createdAt: { lt: before } },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
    return rows.map(toDomain);
  }
}
