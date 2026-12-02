/** Object storage (MinIO / S3). Keys come from `Asset.keyFor`. */
export const OBJECT_STORAGE = Symbol('ObjectStorage');
export interface ObjectStorage {
  /** Presigned POST that only accepts `mimeType` and at most `maxBytes`. URL is browser-facing. */
  presignedPost(
    key: string,
    mimeType: string,
    maxBytes: number,
    expiresInSeconds: number,
  ): Promise<{ url: string; fields: Record<string, string> }>;
  /** Browser-facing, short-lived download URL (stable within an hour, so browsers can cache it). */
  presignedGetUrl(key: string, options: { mimeType: string; fileName: string }): Promise<string>;
  stat(key: string): Promise<{ size: number } | null>;
  /** Reads at most `maxBytes`; larger objects are rejected. */
  read(key: string, maxBytes: number): Promise<Buffer>;
  put(key: string, body: Buffer, mimeType: string): Promise<void>;
  remove(key: string): Promise<void>;
}

/** Detects the real image type and dimensions from the bytes. Null when the content is not a supported image. */
export const IMAGE_INSPECTOR = Symbol('ImageInspector');
export interface ImageInspector {
  inspect(content: Buffer): { mimeType: string; width: number; height: number } | null;
}

export interface PageMetadata {
  url: string;
  title: string;
  description: string;
  siteName: string;
  imageUrl: string | null;
}

/** Server-side page/oEmbed fetching for link cards. Must refuse private network addresses (SSRF). */
export const LINK_PREVIEW_SOURCE = Symbol('LinkPreviewSource');
export interface LinkPreviewSource {
  /** Throws `UrlNotAllowedException` for blocked addresses; other failures throw ordinary errors. */
  describe(url: string, oEmbedUrl: string | null): Promise<PageMetadata>;
  /** Null when the image cannot be fetched or is too large. */
  fetchImage(url: string, maxBytes: number): Promise<Buffer | null>;
}

export const LINK_PREVIEW_CACHE = Symbol('LinkPreviewCache');
export interface LinkPreviewCache {
  get(url: string): Promise<PageMetadata | null>;
  set(url: string, metadata: PageMetadata): Promise<void>;
}

export interface AssetView {
  id: string;
  boardId: string;
  workspaceId: string;
  originalFileName: string;
  mimeType: string;
  size: number;
  width: number;
  height: number;
  status: 'PENDING' | 'READY';
  contentUrl: string;
  createdAt: string;
}
