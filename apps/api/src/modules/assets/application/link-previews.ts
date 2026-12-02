import { type LinkPreview, parseVideoEmbed, type VideoEmbed, videoPageUrl } from '@board/contracts';
import { Inject, Logger } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';

import { AppConfig } from '../../../config/app-config';
import { CLOCK, type Clock } from '../../../shared/application';
import type { UserId } from '../../../shared/domain';
import {
  Asset,
  ASSET_MAX_BYTES,
  AssetId,
  ASSET_REPOSITORY,
  type AssetRepository,
  UrlNotAllowedException,
} from '../domain';
import { AssetAccess } from './asset-access';
import { inspectImage } from './commands';
import {
  IMAGE_INSPECTOR,
  type ImageInspector,
  LINK_PREVIEW_CACHE,
  LINK_PREVIEW_SOURCE,
  type LinkPreviewCache,
  type LinkPreviewSource,
  OBJECT_STORAGE,
  type ObjectStorage,
  type PageMetadata,
} from './ports';

const PREVIEW_IMAGE_MAX_BYTES = Math.min(5 * 1024 * 1024, ASSET_MAX_BYTES);

function oEmbedUrl(embed: VideoEmbed): string {
  const page = encodeURIComponent(videoPageUrl(embed));
  switch (embed.provider) {
    case 'youtube':
      return `https://www.youtube.com/oembed?format=json&url=${page}`;
    case 'vimeo':
      return `https://vimeo.com/api/oembed.json?url=${page}`;
    case 'loom':
      return `https://www.loom.com/v1/oembed?url=${page}`;
  }
}

export class CreateLinkPreviewCommand {
  constructor(
    readonly userId: string,
    readonly boardId: string,
    readonly url: string,
  ) {}
}

/**
 * Link card metadata. Supported video links use the provider's oEmbed, other pages their Open Graph tags. The
 * preview image is fetched by the server and stored as a verified asset of the board, so the canvas loads it from
 * our own origin. Failures degrade to a card with just the address; private network addresses are refused.
 */
@CommandHandler(CreateLinkPreviewCommand)
export class CreateLinkPreviewHandler implements ICommandHandler<
  CreateLinkPreviewCommand,
  LinkPreview
> {
  private readonly logger = new Logger(CreateLinkPreviewHandler.name);

  constructor(
    private readonly access: AssetAccess,
    @Inject(LINK_PREVIEW_SOURCE) private readonly source: LinkPreviewSource,
    @Inject(LINK_PREVIEW_CACHE) private readonly cache: LinkPreviewCache,
    @Inject(ASSET_REPOSITORY) private readonly assets: AssetRepository,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(IMAGE_INSPECTOR) private readonly inspector: ImageInspector,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly config: AppConfig,
  ) {}

  async execute(command: CreateLinkPreviewCommand): Promise<LinkPreview> {
    const board = await this.access.requireEditableBoard(command.boardId, command.userId);
    const embed = parseVideoEmbed(command.url);
    const pageUrl = embed ? videoPageUrl(embed) : command.url;

    let metadata = await this.cache.get(pageUrl);
    if (!metadata) {
      try {
        metadata = await this.source.describe(pageUrl, embed ? oEmbedUrl(embed) : null);
        await this.cache.set(pageUrl, metadata);
      } catch (error) {
        if (error instanceof UrlNotAllowedException) throw error;
        this.logger.warn({ err: error, url: pageUrl }, 'Link preview failed; using a plain card');
        metadata = { url: pageUrl, title: '', description: '', siteName: '', imageUrl: null };
      }
    }

    const imageAssetId = metadata.imageUrl
      ? await this.storeImage(metadata, board.workspaceId, board.boardId, command.userId)
      : null;
    return {
      url: metadata.url,
      title: metadata.title,
      description: metadata.description,
      siteName: metadata.siteName || new URL(metadata.url).hostname.replace(/^www\./, ''),
      imageAssetId,
      embed,
    };
  }

  private async storeImage(
    metadata: PageMetadata,
    workspaceId: string,
    boardId: string,
    userId: string,
  ): Promise<string | null> {
    try {
      const content = await this.source.fetchImage(metadata.imageUrl!, PREVIEW_IMAGE_MAX_BYTES);
      const inspection = content ? inspectImage(this.inspector, content) : null;
      if (!content || !inspection) return null;
      const used = await this.assets.usedBytes(workspaceId);
      if (used + content.length > this.config.assetWorkspaceQuotaBytes) return null;
      const asset = Asset.createVerified({
        id: AssetId.generate(),
        workspaceId,
        boardId,
        uploadedBy: userId as UserId,
        fileName: 'link-preview',
        inspection,
        now: this.clock.now(),
      });
      await this.storage.put(asset.storageKey, content, asset.mimeType);
      await this.assets.save(asset);
      return asset.id;
    } catch (error) {
      // Invalid or unsupported preview images simply leave the card without a picture.
      this.logger.debug({ err: error }, 'Preview image skipped');
      return null;
    }
  }
}
