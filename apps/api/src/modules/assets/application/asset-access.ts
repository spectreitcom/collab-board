import { Inject, Injectable } from '@nestjs/common';

import {
  BOARD_DIRECTORY,
  type BoardAccessSummary,
  type BoardDirectory,
} from '../../../shared/application';
import {
  type Asset,
  AssetId,
  AssetNotFoundException,
  AssetPermissionDeniedException,
  ASSET_REPOSITORY,
  type AssetRepository,
} from '../domain';
import type { AssetView } from './ports';

/** Asset authorization follows the board it belongs to (BoardAccessPolicy via BoardDirectory). */
@Injectable()
export class AssetAccess {
  constructor(
    @Inject(ASSET_REPOSITORY) private readonly assets: AssetRepository,
    @Inject(BOARD_DIRECTORY) private readonly boards: BoardDirectory,
  ) {}

  /** Board the caller may add files to. Boards the caller cannot see are reported as missing assets' boards. */
  async requireEditableBoard(boardId: string, userId: string): Promise<BoardAccessSummary> {
    const access = await this.boards.access(boardId, userId);
    if (!access?.canView) throw new AssetNotFoundException();
    if (!access.canEdit) throw new AssetPermissionDeniedException();
    return access;
  }

  async require(rawId: string, userId: string, capability: 'view' | 'edit'): Promise<Asset> {
    const id = AssetId.parse(rawId);
    const asset = id ? await this.assets.findById(id) : null;
    if (!asset) throw new AssetNotFoundException();
    const access = await this.boards.access(asset.boardId, userId);
    // Assets moved between workspaces are never served through another workspace's board.
    if (!access?.canView || access.workspaceId !== asset.workspaceId)
      throw new AssetNotFoundException();
    if (capability === 'edit' && !access.canEdit) throw new AssetPermissionDeniedException();
    return asset;
  }
}

export function toAssetView(asset: Asset): AssetView {
  const s = asset.toSnapshot();
  return {
    id: s.id,
    boardId: s.boardId,
    workspaceId: s.workspaceId,
    originalFileName: s.originalFileName,
    mimeType: s.mimeType,
    size: s.size,
    width: s.width ?? 1,
    height: s.height ?? 1,
    status: s.status,
    contentUrl: `/api/v1/assets/${s.id}/content`,
    createdAt: s.createdAt.toISOString(),
  };
}
