import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';

import { AssetNotFoundException } from '../domain';
import { AssetAccess, toAssetView } from './asset-access';
import { OBJECT_STORAGE, type ObjectStorage, type AssetView } from './ports';

export class GetAssetQuery {
  constructor(
    readonly userId: string,
    readonly assetId: string,
  ) {}
}

@QueryHandler(GetAssetQuery)
export class GetAssetHandler implements IQueryHandler<GetAssetQuery, AssetView> {
  constructor(private readonly access: AssetAccess) {}

  async execute(query: GetAssetQuery): Promise<AssetView> {
    return toAssetView(await this.access.require(query.assetId, query.userId, 'view'));
  }
}

export class GetAssetDownloadUrlQuery {
  constructor(
    readonly userId: string,
    readonly assetId: string,
  ) {}
}

/** Presigned download URL for READY assets the caller can view (spec 14). */
@QueryHandler(GetAssetDownloadUrlQuery)
export class GetAssetDownloadUrlHandler implements IQueryHandler<GetAssetDownloadUrlQuery, string> {
  constructor(
    private readonly access: AssetAccess,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  async execute(query: GetAssetDownloadUrlQuery): Promise<string> {
    const asset = await this.access.require(query.assetId, query.userId, 'view');
    if (!asset.isReady) throw new AssetNotFoundException();
    const { originalFileName } = asset.toSnapshot();
    return this.storage.presignedGetUrl(asset.storageKey, {
      mimeType: asset.mimeType,
      fileName: originalFileName,
    });
  }
}
