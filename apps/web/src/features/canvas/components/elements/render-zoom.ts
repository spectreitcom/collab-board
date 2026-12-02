import { createContext } from 'react';

import { FRAME_TITLE_FONT_SIZE } from '../../model/element-model';

/**
 * Zoom used for screen-constant decorations (frame titles). The editor follows the viewport; off-screen renders
 * (export) provide a fixed value.
 */
export const RenderZoomContext = createContext<number | null>(null);

/** Height of the title strip above a frame, in screen pixels. */
export const FRAME_TITLE_OFFSET = FRAME_TITLE_FONT_SIZE * 1.6;
