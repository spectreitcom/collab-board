import { Module } from '@nestjs/common';

import { BoardsModule } from '../boards/boards.module';
import { ASSET_DIRECTORY } from '../../shared/application';
import {
  AssetAccess,
  AssetLookup,
  CleanupAbandonedUploadsHandler,
  CompleteAssetUploadHandler,
  CreateLinkPreviewHandler,
  DeleteAssetHandler,
  GetAssetDownloadUrlHandler,
  GetAssetHandler,
  IMAGE_INSPECTOR,
  LINK_PREVIEW_CACHE,
  LINK_PREVIEW_SOURCE,
  OBJECT_STORAGE,
  RequestAssetUploadHandler,
} from './application';
import { ASSET_REPOSITORY } from './domain';
import { AssetCleanupScheduler } from './infrastructure/asset-cleanup.scheduler';
import { ImageSizeInspector } from './infrastructure/image-size-inspector';
import { HttpLinkPreviewSource } from './infrastructure/link-preview/http-link-preview.source';
import { RedisLinkPreviewCache } from './infrastructure/link-preview/redis-link-preview.cache';
import { PrismaAssetRepository } from './infrastructure/prisma-asset.repository';
import { S3ObjectStorage } from './infrastructure/s3-object-storage';
import { AssetsController } from './presentation/assets.controller';

/** Assets bounded context (spec section 14): uploads, downloads and link previews. Board access via BoardDirectory. */
@Module({
  imports: [BoardsModule],
  controllers: [AssetsController],
  providers: [
    { provide: ASSET_REPOSITORY, useClass: PrismaAssetRepository },
    { provide: OBJECT_STORAGE, useClass: S3ObjectStorage },
    { provide: IMAGE_INSPECTOR, useClass: ImageSizeInspector },
    { provide: LINK_PREVIEW_SOURCE, useClass: HttpLinkPreviewSource },
    { provide: LINK_PREVIEW_CACHE, useClass: RedisLinkPreviewCache },
    AssetAccess,
    { provide: ASSET_DIRECTORY, useClass: AssetLookup },
    RequestAssetUploadHandler,
    CompleteAssetUploadHandler,
    DeleteAssetHandler,
    CleanupAbandonedUploadsHandler,
    GetAssetHandler,
    GetAssetDownloadUrlHandler,
    CreateLinkPreviewHandler,
    AssetCleanupScheduler,
  ],
  exports: [ASSET_DIRECTORY],
})
export class AssetsModule {}
