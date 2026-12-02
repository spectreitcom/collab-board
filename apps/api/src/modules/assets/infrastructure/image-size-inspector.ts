import { Injectable } from '@nestjs/common';
import { imageSize } from 'image-size';

import type { ImageInspector } from '../application/ports';

const MIME_BY_TYPE: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

/** Detects type and dimensions from the file signature and headers (`image-size`). */
@Injectable()
export class ImageSizeInspector implements ImageInspector {
  inspect(content: Buffer): { mimeType: string; width: number; height: number } | null {
    try {
      const result = imageSize(new Uint8Array(content));
      const mimeType = result.type ? MIME_BY_TYPE[result.type] : undefined;
      if (!mimeType || !result.width || !result.height) return null;
      // EXIF orientations 5–8 swap the displayed width and height.
      const rotated = result.orientation !== undefined && result.orientation >= 5;
      return rotated
        ? { mimeType, width: result.height, height: result.width }
        : { mimeType, width: result.width, height: result.height };
    } catch {
      return null;
    }
  }
}
