import type { TextProperties } from '@board/contracts';
import Konva from 'konva';

import { FONT_STACKS, konvaFontStyle, textInsets } from '../model/element-model';

type TextLayout = Pick<TextProperties, 'text' | 'fontFamily' | 'fontSize'> &
  Partial<Pick<TextProperties, 'fontWeight' | 'fontStyle'>>;

/** Rough metrics for environments without a canvas (tests): average glyph width ≈ 0.6 em, line height 1 em. */
function estimate(layout: TextLayout, width?: number): { width: number; height: number } {
  const padding = textInsets('TEXT', 0, 0).x;
  const glyph = layout.fontSize * 0.6;
  const lines = layout.text.split('\n');
  const natural = Math.max(...lines.map((line) => line.length), 1) * glyph + padding * 2;
  const boxWidth = width ?? natural;
  const perLine = Math.max(1, Math.floor((boxWidth - padding * 2) / glyph));
  const count = lines.reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / perLine)), 0);
  return { width: boxWidth, height: count * layout.fontSize + padding * 2 };
}

/**
 * Size of a text box's content laid out exactly as the canvas draws it (Konva text, word wrap, line height 1). With
 * `width` the text wraps inside it; without, the width is the longest line.
 */
export function measureText(layout: TextLayout, width?: number): { width: number; height: number } {
  try {
    const node = new Konva.Text({
      text: layout.text || ' ',
      fontSize: layout.fontSize,
      fontFamily: FONT_STACKS[layout.fontFamily],
      fontStyle: konvaFontStyle(layout.fontWeight ?? 'normal', layout.fontStyle ?? 'normal'),
      padding: textInsets('TEXT', 0, 0).x,
      wrap: 'word',
      ...(width === undefined ? {} : { width }),
    });
    const size = { width: node.width(), height: node.height() };
    node.destroy();
    if (!Number.isFinite(size.width) || !Number.isFinite(size.height) || size.height <= 0) {
      return estimate(layout, width);
    }
    return size;
  } catch {
    return estimate(layout, width);
  }
}
