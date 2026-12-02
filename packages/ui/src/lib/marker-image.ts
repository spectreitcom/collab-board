import type { MarkerId } from '@board/contracts';

import { markerDataUrl } from './marker-svg.js';

const cache = new Map<string, HTMLImageElement>();

/**
 * A cached `HTMLImageElement` of the marker for canvas rendering (Konva). Browser only: never call during SSR
 * (`Image` does not exist there; this throws a clear error instead of failing obscurely).
 */
export function markerImage(id: MarkerId, size: number): HTMLImageElement {
  if (typeof Image === 'undefined') {
    throw new Error('markerImage requires a browser environment');
  }
  const key = `${id}@${size}`;
  let image = cache.get(key);
  if (!image) {
    image = new Image(size, size);
    image.src = markerDataUrl(id, size);
    cache.set(key, image);
  }
  return image;
}
