import { Group, Rect, Text } from 'react-konva';

import { konvaFontStyle, layoutTitleText, topicFontOf } from '../model/measure-topic';

/** Font size of relationship labels and boundary titles (world units). */
const STRUCTURE_TEXT_SIZE = 12;
/** Wrap width of relationship labels and boundary titles. */
const STRUCTURE_TEXT_MAX_WIDTH = 200;
const PADDING = { x: 6, y: 3 };

export interface StructureTextColors {
  readonly text: string;
  readonly background: string;
  readonly border: string;
}

/**
 * A relationship label or boundary title: wrapped text on a rounded chip centred on `at` (the chip takes pointer
 * events, so it selects its object). Nothing is drawn for an empty text.
 */
export function StructureText({
  name,
  text,
  at,
  fontStack,
  colors,
}: {
  name: string;
  text: string;
  at: { x: number; y: number };
  fontStack: string;
  colors: StructureTextColors;
}) {
  if (text === '') return null;
  const font = topicFontOf(
    { fontSize: STRUCTURE_TEXT_SIZE, bold: false, italic: false },
    fontStack,
  );
  const layout = layoutTitleText(text, font, STRUCTURE_TEXT_MAX_WIDTH);
  const width = layout.width + PADDING.x * 2;
  const height = layout.height + PADDING.y * 2;
  return (
    <Group x={at.x - width / 2} y={at.y - height / 2}>
      <Rect
        width={width}
        height={height}
        fill={colors.background}
        stroke={colors.border}
        strokeWidth={1}
        cornerRadius={4}
      />
      <Text
        name={name}
        // One extra pixel (half on each side): Konva would otherwise wrap a line measured exactly at the width.
        x={PADDING.x - 0.5}
        y={PADDING.y}
        width={layout.width + 1}
        text={layout.lines.join('\n')}
        wrap="none"
        align="center"
        fontFamily={font.family}
        fontSize={font.size}
        fontStyle={konvaFontStyle(font)}
        lineHeight={font.lineHeight / font.size}
        fill={colors.text}
        listening={false}
      />
    </Group>
  );
}
