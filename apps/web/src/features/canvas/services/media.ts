import { normalizeUserUrl, parseVideoEmbed, VIDEO_PROVIDER_NAME } from '@board/contracts';
import { type Point, screenToWorld } from '@board/canvas-engine';

import { uploadErrorMessage, uploadImageAsset } from '~/lib/assets/asset-upload';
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

/**
 * Uploads one image (presigned POST to object storage, then server-side verification) and places it on the board.
 * The asset is stored right away; the element itself is saved with the board content from Phase 5.
 */
async function uploadImage(file: File, centre: Point): Promise<void> {
  const media = useMediaStore.getState();
  const task = media.start(`Uploading ${file.name || 'image'}…`);
  try {
    const boardId = useCanvasStore.getState().session?.boardId;
    if (!boardId) throw new Error('The board is not ready yet.');
    const { asset, width, height } = await uploadImageAsset(boardId, file);
    addImage(centre, {
      assetId: asset.id,
      width,
      height,
      alt: file.name.replace(/\.[a-z0-9]+$/i, ''),
    });
    useMediaStore.getState().finish(task);
  } catch (error) {
    useMediaStore.getState().fail(task, uploadErrorMessage(error));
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
