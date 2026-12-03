import type { Rect } from '@board/canvas-engine';

import { layoutTitleText, topicFontOf, type TopicFont } from './measure-topic';

/** Font size of relationship labels and boundary titles (world units). */
const STRUCTURE_TEXT_SIZE = 12;
/** Wrap width of relationship labels and boundary titles. */
export const STRUCTURE_TEXT_MAX_WIDTH = 200;
/** Margin of the text on its chip (world units). */
export const STRUCTURE_TEXT_PADDING = { x: 6, y: 3 };

/** The font of relationship labels and boundary titles in the map font `fontStack`. */
export function structureTextFont(fontStack: string): TopicFont {
  return topicFontOf({ fontSize: STRUCTURE_TEXT_SIZE, bold: false, italic: false }, fontStack);
}

/** Wrapped lines and chip size of a relationship label or boundary title (what `StructureText` draws). */
export function structureTextLayout(
  text: string,
  fontStack: string,
): { font: TopicFont; lines: readonly string[]; textWidth: number; width: number; height: number } {
  const font = structureTextFont(fontStack);
  const layout = layoutTitleText(text, font, STRUCTURE_TEXT_MAX_WIDTH);
  return {
    font,
    lines: layout.lines,
    textWidth: layout.width,
    width: layout.width + STRUCTURE_TEXT_PADDING.x * 2,
    height: layout.height + STRUCTURE_TEXT_PADDING.y * 2,
  };
}

/** World rect of the chip of a label or title centred on `at`; null for an empty text (nothing is drawn). */
export function structureTextRect(
  text: string,
  at: { x: number; y: number },
  fontStack: string,
): Rect | null {
  if (text === '') return null;
  const { width, height } = structureTextLayout(text, fontStack);
  return { x: at.x - width / 2, y: at.y - height / 2, width, height };
}
