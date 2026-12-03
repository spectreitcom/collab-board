import { topicFontOf, type TopicFont } from './measure-topic';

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
