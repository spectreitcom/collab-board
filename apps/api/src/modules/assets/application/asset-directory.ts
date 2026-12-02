import { Inject, Injectable } from '@nestjs/common';

import type { AssetDirectory } from '../../../shared/application';
import { AssetId, ASSET_REPOSITORY, type AssetRepository } from '../domain';

/** Publishes asset ownership and status to other modules (e.g. mind map topic images). No access checks. */
@Injectable()
export class AssetLookup implements AssetDirectory {
  constructor(@Inject(ASSET_REPOSITORY) private readonly assets: AssetRepository) {}

  async find(rawAssetId: string): Promise<{ boardId: string; status: 'PENDING' | 'READY' } | null> {
    const id = AssetId.parse(rawAssetId);
    const asset = id ? await this.assets.findById(id) : null;
    return asset ? { boardId: asset.boardId, status: asset.status } : null;
  }
}
