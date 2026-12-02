import { z } from 'zod';

import { IdSchema } from '../common/ids.js';
import { VideoEmbedSchema, WebUrlSchema } from '../canvas/embeds.js';

/* Assets (spec section 14): images uploaded with presigned POSTs to private object storage. */

export const ASSET_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
export const AssetMimeTypeSchema = z.enum(ASSET_MIME_TYPES);
export type AssetMimeType = z.infer<typeof AssetMimeTypeSchema>;

export const ASSET_MAX_BYTES = 10 * 1024 * 1024;
/** Longest side, and total pixels (decompression-bomb guard). */
export const ASSET_MAX_DIMENSION = 10_000;
export const ASSET_MAX_PIXELS = 50_000_000;

export const AssetStatusSchema = z.enum(['PENDING', 'READY']);
export type AssetStatus = z.infer<typeof AssetStatusSchema>;

export const RequestAssetUploadRequestSchema = z.object({
  boardId: IdSchema,
  fileName: z.string().trim().min(1).max(255),
  mimeType: AssetMimeTypeSchema,
  size: z.number().int().positive().max(ASSET_MAX_BYTES),
});
export type RequestAssetUploadRequest = z.infer<typeof RequestAssetUploadRequestSchema>;

/** Presigned POST: send `fields` plus the file (last) as multipart form data to `url`. */
export const AssetUploadTicketSchema = z.object({
  assetId: IdSchema,
  upload: z.object({ url: z.string(), fields: z.record(z.string(), z.string()) }),
  expiresAt: z.iso.datetime(),
});
export type AssetUploadTicket = z.infer<typeof AssetUploadTicketSchema>;

export const AssetSchema = z.object({
  id: IdSchema,
  boardId: IdSchema,
  workspaceId: IdSchema,
  originalFileName: z.string(),
  mimeType: AssetMimeTypeSchema,
  size: z.number().int().positive(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  status: AssetStatusSchema,
  /** Same-origin URL that redirects to a short-lived presigned download URL. */
  contentUrl: z.string(),
  createdAt: z.iso.datetime(),
});
export type Asset = z.infer<typeof AssetSchema>;

export function assetContentUrl(assetId: string): string {
  return `/api/v1/assets/${assetId}/content`;
}

export const LinkPreviewRequestSchema = z.object({ url: WebUrlSchema });
export type LinkPreviewRequest = z.infer<typeof LinkPreviewRequestSchema>;

/** Metadata for a link card. Fields are empty strings when the page does not provide them. */
export const LinkPreviewSchema = z.object({
  url: z.string(),
  title: z.string(),
  description: z.string(),
  siteName: z.string(),
  imageAssetId: IdSchema.nullable(),
  embed: VideoEmbedSchema.nullable(),
});
export type LinkPreview = z.infer<typeof LinkPreviewSchema>;
