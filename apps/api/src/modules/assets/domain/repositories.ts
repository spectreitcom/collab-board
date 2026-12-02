import type { Asset, AssetId } from './asset';

export const ASSET_REPOSITORY = Symbol('AssetRepository');

export interface AssetRepository {
  findById(id: AssetId): Promise<Asset | null>;
  save(asset: Asset): Promise<void>;
  delete(id: AssetId): Promise<void>;
  /** Bytes used by READY and PENDING assets of a workspace (quota). */
  usedBytes(workspaceId: string): Promise<number>;
  /** PENDING assets created before `before`, oldest first. */
  findPendingCreatedBefore(before: Date, limit: number): Promise<Asset[]>;
}
