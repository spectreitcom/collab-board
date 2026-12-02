import {
  ASSET_MAX_BYTES,
  ASSET_MIME_TYPES,
  type AssetMimeType,
  normalizeUserUrl,
  parseVideoEmbed,
  VIDEO_PROVIDER_NAME,
} from '@board/contracts';
import { ApiError } from '@board/api-client';
import { type Point, screenToWorld } from '@board/canvas-engine';

import { apiErrorMessage } from '~/lib/api-errors';
import { assetsApi } from '~/services/api-client';

import { addImage, addLink, applyLinkPreview, canEdit } from '../model/editor-commands';
import { useCanvasStore, useMediaStore, useViewportStore } from '../stores';

/** Offset between several images inserted at once. */
const CASCADE = 32;

let lastPointer: Point | null = null;

/** The canvas reports the pointer position, so pasted content lands where the user is looking. */
export function rememberPointer(screen: Point | null): void {
  lastPointer = screen;
}

/** The pointer over the canvas in world coordinates, or null when it is elsewhere. */
export function pointerWorld(): Point | null {
  return lastPointer ? screenToWorld(lastPointer, useViewportStore.getState().viewport) : null;
}

/** World point for inserted content: the last pointer position over the canvas, else the centre of the view. */
export function insertionPoint(): Point {
  const { viewport, screen } = useViewportStore.getState();
  return screenToWorld(lastPointer ?? { x: screen.width / 2, y: screen.height / 2 }, viewport);
}

export function isSupportedImage(file: File): file is File & { type: AssetMimeType } {
  return (ASSET_MIME_TYPES as readonly string[]).includes(file.type);
}

function readImageSize(file: File): Promise<{ width: number; height: number }> {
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

/**
 * Uploads one image (presigned POST to object storage, then server-side verification) and places it on the board.
 * The asset is stored right away; the element itself is saved with the board content from Phase 5.
 */
async function uploadImage(file: File, centre: Point): Promise<void> {
  const media = useMediaStore.getState();
  const task = media.start(`Uploading ${file.name || 'image'}…`);
  try {
    if (!isSupportedImage(file))
      throw new Error('Only PNG, JPEG, WebP and GIF images can be added.');
    if (file.size > ASSET_MAX_BYTES) throw new Error('Images can be at most 10 MB.');
    const boardId = useCanvasStore.getState().session?.boardId;
    if (!boardId) throw new Error('The board is not ready yet.');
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
    addImage(centre, {
      assetId: asset.id,
      width: asset.width || size.width,
      height: asset.height || size.height,
      alt: file.name.replace(/\.[a-z0-9]+$/i, ''),
    });
    useMediaStore.getState().finish(task);
  } catch (error) {
    useMediaStore
      .getState()
      .fail(task, error instanceof ApiError ? apiErrorMessage(error) : (error as Error).message);
  }
}

export async function insertImages(
  files: readonly File[],
  at: Point = insertionPoint(),
): Promise<void> {
  if (!canEdit()) return;
  await Promise.all(
    files.map((file, i) => uploadImage(file, { x: at.x + i * CASCADE, y: at.y + i * CASCADE })),
  );
}

/**
 * Adds a link card at once (video links play in place) and fills in the title, description and picture when the
 * server preview arrives. Without a preview the card keeps the address.
 */
export async function insertLink(rawUrl: string, at: Point = insertionPoint()): Promise<boolean> {
  const url = normalizeUserUrl(rawUrl);
  const boardId = useCanvasStore.getState().session?.boardId;
  if (!url || !boardId || !canEdit()) return false;
  const embed = parseVideoEmbed(url);
  const host = new URL(url).hostname.replace(/^www\./, '');
  const card = addLink(at, {
    url,
    title: '',
    description: '',
    siteName: embed ? VIDEO_PROVIDER_NAME[embed.provider] : host,
    imageAssetId: null,
    embed,
  });
  if (!card) return false;
  const task = useMediaStore.getState().start(`Loading preview for ${host}…`);
  try {
    applyLinkPreview(card.id, await assetsApi.linkPreview(boardId, url));
  } catch {
    // The card stays usable with just its address.
  } finally {
    useMediaStore.getState().finish(task);
  }
  return true;
}
