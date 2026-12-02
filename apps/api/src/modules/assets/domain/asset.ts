import { AggregateRoot, type Brand, idType, type UserId } from '../../../shared/domain';
import {
  FileTooLargeException,
  ImageTooLargeException,
  InvalidFileContentException,
  UnsupportedFileTypeException,
} from './asset.exceptions';

/**
 * Upload rules (spec section 14). Mirrors the limits published in `@board/contracts` (assets) — an integration test
 * checks that both stay equal.
 */
export const ASSET_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
export type AssetMimeType = (typeof ASSET_MIME_TYPES)[number];
export const ASSET_MAX_BYTES = 10 * 1024 * 1024;
export const ASSET_MAX_DIMENSION = 10_000;
export const ASSET_MAX_PIXELS = 50_000_000;

export type AssetId = Brand<string, 'AssetId'>;
export const AssetId = idType<'AssetId'>();

export type AssetStatus = 'PENDING' | 'READY';

/** Result of inspecting stored bytes (type detected from the content, not from the client). */
export interface ImageInspection {
  mimeType: string;
  width: number;
  height: number;
  size: number;
  checksum: string;
}

export interface AssetProps {
  id: AssetId;
  workspaceId: string;
  boardId: string;
  uploadedBy: UserId;
  storageKey: string;
  originalFileName: string;
  mimeType: AssetMimeType;
  size: number;
  width: number | null;
  height: number | null;
  checksum: string | null;
  status: AssetStatus;
  createdAt: Date;
  completedAt: Date | null;
}

/** Uploads left PENDING longer than this are abandoned and removed. */
export const ABANDONED_UPLOAD_TTL_MS = 60 * 60 * 1000;

function isSupportedMime(value: string): value is AssetMimeType {
  return (ASSET_MIME_TYPES as readonly string[]).includes(value);
}

/** Keeps only the base name, without control characters, at most 255 characters. */
export function sanitizeFileName(name: string): string {
  // Control characters (U+0000–U+001F, U+007F) and quotes are removed.
  // eslint-disable-next-line no-control-regex
  const unsafe = /[\u0000-\u001f\u007f"]/g;
  const base = name.split(/[\\/]/).pop()!.replace(unsafe, '').trim();
  return (base || 'image').slice(0, 255);
}

/**
 * A file in object storage (spec section 14). Invariants: only supported image types and sizes; READY only after
 * the stored content has been verified (detected type equals the declared type, dimensions within limits).
 */
export class Asset extends AggregateRoot<AssetId> {
  private constructor(private props: AssetProps) {
    super(props.id);
  }

  /** Starts an upload; the client then sends the file straight to object storage. */
  static request(input: {
    id: AssetId;
    workspaceId: string;
    boardId: string;
    uploadedBy: UserId;
    fileName: string;
    mimeType: string;
    size: number;
    now: Date;
  }): Asset {
    if (!isSupportedMime(input.mimeType)) throw new UnsupportedFileTypeException();
    if (input.size <= 0 || input.size > ASSET_MAX_BYTES)
      throw new FileTooLargeException(ASSET_MAX_BYTES);
    return new Asset({
      id: input.id,
      workspaceId: input.workspaceId,
      boardId: input.boardId,
      uploadedBy: input.uploadedBy,
      storageKey: Asset.keyFor(input.workspaceId, input.boardId, input.id),
      originalFileName: sanitizeFileName(input.fileName),
      mimeType: input.mimeType,
      size: input.size,
      width: null,
      height: null,
      checksum: null,
      status: 'PENDING',
      createdAt: input.now,
      completedAt: null,
    });
  }

  /** An asset created by the server from verified bytes (e.g. a link preview image). */
  static createVerified(input: {
    id: AssetId;
    workspaceId: string;
    boardId: string;
    uploadedBy: UserId;
    fileName: string;
    inspection: ImageInspection;
    now: Date;
  }): Asset {
    const asset = Asset.request({
      ...input,
      mimeType: input.inspection.mimeType,
      size: input.inspection.size,
    });
    asset.complete(input.inspection, input.now);
    return asset;
  }

  static restore(props: AssetProps): Asset {
    return new Asset({ ...props });
  }

  static keyFor(workspaceId: string, boardId: string, id: string): string {
    return `workspaces/${workspaceId}/boards/${boardId}/${id}`;
  }

  get workspaceId(): string {
    return this.props.workspaceId;
  }

  get boardId(): string {
    return this.props.boardId;
  }

  get storageKey(): string {
    return this.props.storageKey;
  }

  get mimeType(): AssetMimeType {
    return this.props.mimeType;
  }

  get status(): AssetStatus {
    return this.props.status;
  }

  get isReady(): boolean {
    return this.props.status === 'READY';
  }

  toSnapshot(): Readonly<AssetProps> {
    return { ...this.props };
  }

  /** Verifies the stored content. Idempotent once READY. */
  complete(inspection: ImageInspection, now: Date): void {
    if (this.isReady) return;
    if (inspection.size <= 0 || inspection.size > ASSET_MAX_BYTES) {
      throw new FileTooLargeException(ASSET_MAX_BYTES);
    }
    if (inspection.mimeType !== this.props.mimeType) throw new InvalidFileContentException();
    const { width, height } = inspection;
    if (
      width < 1 ||
      height < 1 ||
      width > ASSET_MAX_DIMENSION ||
      height > ASSET_MAX_DIMENSION ||
      width * height > ASSET_MAX_PIXELS
    ) {
      throw new ImageTooLargeException();
    }
    this.props = {
      ...this.props,
      size: inspection.size,
      width,
      height,
      checksum: inspection.checksum,
      status: 'READY',
      completedAt: now,
    };
  }

  isAbandoned(now: Date): boolean {
    return (
      this.props.status === 'PENDING' &&
      now.getTime() - this.props.createdAt.getTime() > ABANDONED_UPLOAD_TTL_MS
    );
  }
}
