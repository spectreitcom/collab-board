import { TOPIC_IMAGE_WIDTH_MAX, TOPIC_IMAGE_WIDTH_MIN } from '@board/contracts';

import { uploadErrorMessage, uploadImageAsset } from '~/lib/assets/asset-upload';

import { useMindMapStore } from '../stores/mindmap-store';
import { canEditMap } from './mindmap-commands';

/** Display width of a newly added image (px), unless the image is narrower. */
export const DEFAULT_TOPIC_IMAGE_WIDTH = 240;

export const clampImageWidth = (width: number): number =>
  Math.min(TOPIC_IMAGE_WIDTH_MAX, Math.max(TOPIC_IMAGE_WIDTH_MIN, Math.round(width)));

/**
 * Uploads an image file as an asset of the map's board (the API accepts only READY assets of the same board) and
 * puts it on the topic, replacing its image. Resolves with an error message for the user, or null on success.
 */
export async function uploadTopicImage(topicId: string, file: File): Promise<string | null> {
  const boardId = useMindMapStore.getState().session?.boardId;
  if (!boardId || !canEditMap()) return 'This map cannot be edited.';
  try {
    const { asset, width } = await uploadImageAsset(boardId, file);
    if (!useMindMapStore.getState().topics[topicId]) return 'The topic was deleted meanwhile.';
    useMindMapStore.getState().updateTopics([topicId], {
      image: {
        assetId: asset.id,
        width: clampImageWidth(Math.min(width, DEFAULT_TOPIC_IMAGE_WIDTH)),
      },
    });
    return null;
  } catch (error) {
    return uploadErrorMessage(error);
  }
}

/** Changes the display width of a topic's image (height follows the aspect ratio). */
export function setTopicImageWidth(topicId: string, width: number): void {
  const image = useMindMapStore.getState().topics[topicId]?.image;
  if (!image || !canEditMap()) return;
  useMindMapStore.getState().updateTopics([topicId], {
    image: { ...image, width: clampImageWidth(width) },
  });
}

export function removeTopicImage(topicId: string): void {
  if (canEditMap()) useMindMapStore.getState().updateTopics([topicId], { image: null });
}
