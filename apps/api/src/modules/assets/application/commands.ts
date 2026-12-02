import { createHash } from 'node:crypto';

import { Inject, Logger } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';

import { AppConfig } from '../../../config/app-config';
import { CLOCK, type Clock } from '../../../shared/application';
import { UserId } from '../../../shared/domain';
import {
  ABANDONED_UPLOAD_TTL_MS,
  Asset,
  ASSET_MAX_BYTES,
  AssetId,
  ASSET_REPOSITORY,
  type AssetRepository,
  type ImageInspection,
  InvalidFileContentException,
  StorageQuotaExceededException,
  UploadNotFoundException,
} from '../domain';
import { AssetAccess, toAssetView } from './asset-access';
import {
  IMAGE_INSPECTOR,
  type ImageInspector,
  OBJECT_STORAGE,
  type ObjectStorage,
  type AssetView,
} from './ports';

const UPLOAD_URL_TTL_SECONDS = 10 * 60;

export function inspectImage(inspector: ImageInspector, content: Buffer): ImageInspection | null {
  const detected = inspector.inspect(content);
  if (!detected) return null;
  return {
    ...detected,
    size: content.length,
    checksum: createHash('sha256').update(content).digest('hex'),
  };
}

export class RequestAssetUploadCommand {
  constructor(
    readonly userId: string,
    readonly boardId: string,
    readonly fileName: string,
    readonly mimeType: string,
    readonly size: number,
  ) {}
}

export interface AssetUploadTicketView {
  assetId: string;
  upload: { url: string; fields: Record<string, string> };
  expiresAt: string;
}

/** RequestAssetUploadCommand: checks board permissions and quota, returns a presigned POST. */
@CommandHandler(RequestAssetUploadCommand)
export class RequestAssetUploadHandler implements ICommandHandler<
  RequestAssetUploadCommand,
  AssetUploadTicketView
> {
  constructor(
    private readonly access: AssetAccess,
    @Inject(ASSET_REPOSITORY) private readonly assets: AssetRepository,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly config: AppConfig,
  ) {}

  async execute(command: RequestAssetUploadCommand): Promise<AssetUploadTicketView> {
    const board = await this.access.requireEditableBoard(command.boardId, command.userId);
    const now = this.clock.now();
    const asset = Asset.request({
      id: AssetId.generate(),
      workspaceId: board.workspaceId,
      boardId: board.boardId,
      uploadedBy: command.userId as UserId,
      fileName: command.fileName,
      mimeType: command.mimeType,
      size: command.size,
      now,
    });
    const used = await this.assets.usedBytes(board.workspaceId);
    if (used + command.size > this.config.assetWorkspaceQuotaBytes)
      throw new StorageQuotaExceededException();
    await this.assets.save(asset);
    const upload = await this.storage.presignedPost(
      asset.storageKey,
      asset.mimeType,
      ASSET_MAX_BYTES,
      UPLOAD_URL_TTL_SECONDS,
    );
    return {
      assetId: asset.id,
      upload,
      expiresAt: new Date(now.getTime() + UPLOAD_URL_TTL_SECONDS * 1000).toISOString(),
    };
  }
}

export class CompleteAssetUploadCommand {
  constructor(
    readonly userId: string,
    readonly assetId: string,
  ) {}
}

/**
 * CompleteAssetUploadCommand: validates the stored bytes (spec 14: file content, type and dimensions). Invalid files
 * are deleted from storage and the asset is removed.
 */
@CommandHandler(CompleteAssetUploadCommand)
export class CompleteAssetUploadHandler implements ICommandHandler<
  CompleteAssetUploadCommand,
  AssetView
> {
  constructor(
    private readonly access: AssetAccess,
    @Inject(ASSET_REPOSITORY) private readonly assets: AssetRepository,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(IMAGE_INSPECTOR) private readonly inspector: ImageInspector,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: CompleteAssetUploadCommand): Promise<AssetView> {
    const asset = await this.access.require(command.assetId, command.userId, 'edit');
    if (asset.isReady) return toAssetView(asset);
    const stat = await this.storage.stat(asset.storageKey);
    if (!stat) throw new UploadNotFoundException();
    try {
      if (stat.size > ASSET_MAX_BYTES) throw new InvalidFileContentException();
      const content = await this.storage.read(asset.storageKey, ASSET_MAX_BYTES);
      const inspection = inspectImage(this.inspector, content);
      if (!inspection) throw new InvalidFileContentException();
      asset.complete(inspection, this.clock.now());
    } catch (error) {
      await this.storage.remove(asset.storageKey);
      await this.assets.delete(asset.id);
      throw error;
    }
    await this.assets.save(asset);
    return toAssetView(asset);
  }
}

export class DeleteAssetCommand {
  constructor(
    readonly userId: string,
    readonly assetId: string,
  ) {}
}

@CommandHandler(DeleteAssetCommand)
export class DeleteAssetHandler implements ICommandHandler<DeleteAssetCommand, void> {
  constructor(
    private readonly access: AssetAccess,
    @Inject(ASSET_REPOSITORY) private readonly assets: AssetRepository,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  async execute(command: DeleteAssetCommand): Promise<void> {
    const asset = await this.access.require(command.assetId, command.userId, 'edit');
    await this.storage.remove(asset.storageKey);
    await this.assets.delete(asset.id);
  }
}

export class CleanupAbandonedUploadsCommand {
  constructor(readonly batchSize = 100) {}
}

/** Spec 14: "Cleanup of abandoned uploads". Removes uploads left PENDING for over an hour. */
@CommandHandler(CleanupAbandonedUploadsCommand)
export class CleanupAbandonedUploadsHandler implements ICommandHandler<
  CleanupAbandonedUploadsCommand,
  number
> {
  private readonly logger = new Logger(CleanupAbandonedUploadsHandler.name);

  constructor(
    @Inject(ASSET_REPOSITORY) private readonly assets: AssetRepository,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: CleanupAbandonedUploadsCommand): Promise<number> {
    const now = this.clock.now();
    const stale = await this.assets.findPendingCreatedBefore(
      new Date(now.getTime() - ABANDONED_UPLOAD_TTL_MS),
      command.batchSize,
    );
    for (const asset of stale) {
      await this.storage.remove(asset.storageKey);
      await this.assets.delete(asset.id);
    }
    if (stale.length > 0) this.logger.log({ removed: stale.length }, 'Removed abandoned uploads');
    return stale.length;
  }
}
