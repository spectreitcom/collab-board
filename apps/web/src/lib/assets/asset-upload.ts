import {
  type Asset,
  ASSET_MAX_BYTES,
  ASSET_MIME_TYPES,
  type AssetMimeType,
} from '@board/contracts';
import { ApiError } from '@board/api-client';

import { apiErrorMessage } from '~/lib/api-errors';
import { assetsApi } from '~/services/api-client';

/*
 * Image uploads through the assets module (spec 26), shared by the canvas image tool and mind map topic images: a
 * presigned POST to object storage, then server-side verification. Browser only.
 */

export function isSupportedImage(file: File): file is File & { type: AssetMimeType } {
  return (ASSET_MIME_TYPES as readonly string[]).includes(file.type);
}

export function readImageSize(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
      URL.revokeObjectURL(url);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('This file is not a readable image.'));
    };
    image.src = url;
  });
}

export interface UploadedImage {
  asset: Asset;
  /** Natural size of the image (from the server's verification, else read locally). */
  width: number;
  height: number;
}

/**
 * Uploads an image file as an asset of `boardId` and waits for it to be verified (READY). Rejects with an `Error`
 * whose message is meant for the user (see `uploadErrorMessage`).
 */
export async function uploadImageAsset(boardId: string, file: File): Promise<UploadedImage> {
  if (!isSupportedImage(file)) throw new Error('Only PNG, JPEG, WebP and GIF images can be added.');
  if (file.size > ASSET_MAX_BYTES) throw new Error('Images can be at most 10 MB.');
  const size = await readImageSize(file);
  const ticket = await assetsApi.requestUpload({
    boardId,
    fileName: file.name || 'image',
    mimeType: file.type,
    size: file.size,
  });
  const form = new FormData();
  for (const [key, value] of Object.entries(ticket.upload.fields)) form.append(key, value);
  form.append('file', file);
  const stored = await fetch(ticket.upload.url, {
    method: 'POST',
    body: form,
    credentials: 'omit',
  });
  if (!stored.ok) throw new Error('The upload was rejected by the storage server.');
  const asset = await assetsApi.complete(ticket.assetId);
  return { asset, width: asset.width || size.width, height: asset.height || size.height };
}

/** The message shown for a failed upload. */
export function uploadErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return apiErrorMessage(error);
  return error instanceof Error ? error.message : 'The upload failed.';
}
