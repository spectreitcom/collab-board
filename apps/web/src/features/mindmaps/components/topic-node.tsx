import { type BoxDirection, DEFAULT_LAYOUT_OPTIONS } from '@board/mindmap-engine';
import type { KonvaEventObject } from 'konva/lib/Node';
import { memo, useState } from 'react';
import { Circle, Group, Rect, Text } from 'react-konva';

import { layoutTopicTitle } from '../model/measure-topic';
import { MAP_COLORS, TOPIC_FONT_FAMILY, type TopicLevel, TOPIC_STYLES } from '../model/topic-theme';

/** Radius of the fold badge and the "+" handle (world units). */
const CONTROL_RADIUS = 10;

export interface TopicNodeProps {
  id: string;
  /** Box geometry as primitives, so the memo survives relayouts that recreate the box objects. */
  x: number;
  y: number;
  width: number;
  height: number;
  side: BoxDirection;
  title: string;
  level: TopicLevel;
  selected: boolean;
  /** Being dragged: the original stays dimmed in place. */
  dimmed: boolean;
  /** Descendants hidden by folding (0 = not folded). */
  hiddenCount: number;
  canEdit: boolean;
  onExpand: (id: string) => void;
  onAddChild: (id: string) => void;
}

/** Centre of a control on the edge the topic's children grow from. */
function controlCentre(
  side: BoxDirection,
  box: { width: number; height: number },
): { x: number; y: number } {
  switch (side) {
    case 'LEFT':
      return { x: 0, y: box.height / 2 };
    case 'DOWN':
      return { x: box.width / 2, y: box.height };
    case 'RIGHT':
      return { x: box.width, y: box.height / 2 };
    case 'INDENT':
      // Where the children's connectors leave the bottom edge: the middle of the indent.
      return { x: DEFAULT_LAYOUT_OPTIONS.levelGap.TREE / 2, y: box.height };
  }
}

/** Keeps a click on a control from starting a stage gesture (select, drag, pan). */
const stopGesture = (event: KonvaEventObject<PointerEvent>) => {
  event.cancelBubble = true;
};

/**
 * One topic box on the map: background, title (wrapped exactly as measured), selection outline, the badge with the
 * number of folded descendants (click to unfold) and, on hover, a "+" handle that adds a child.
 */
export const TopicNode = memo(function TopicNode({
  id,
  x,
  y,
  width,
  height,
  side,
  title,
  level,
  selected,
  dimmed,
  hiddenCount,
  canEdit,
  onExpand,
  onAddChild,
}: TopicNodeProps) {
  const [hovered, setHovered] = useState(false);
  const style = TOPIC_STYLES[level];
  const { lines } = layoutTopicTitle(title, level);
  const box = { width, height };
  const control = controlCentre(side, box);

  return (
    <Group
      id={id}
      name="topic"
      x={x}
      y={y}
      opacity={dimmed ? 0.4 : 1}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <Rect
        width={box.width}
        height={box.height}
        fill={style.fill}
        stroke={style.stroke}
        strokeWidth={style.strokeWidth}
        cornerRadius={style.cornerRadius}
      />
      {selected ? (
        <Rect
          x={-3}
          y={-3}
          width={box.width + 6}
          height={box.height + 6}
          stroke={MAP_COLORS.selection}
          strokeWidth={2}
          cornerRadius={style.cornerRadius + 3}
          listening={false}
        />
      ) : null}
      <Text
        x={style.paddingX}
        y={style.paddingY}
        width={box.width - style.paddingX * 2}
        text={lines.join('\n')}
        wrap="none"
        align="center"
        fontFamily={TOPIC_FONT_FAMILY}
        fontSize={style.fontSize}
        fontStyle={style.fontWeight}
        lineHeight={style.lineHeight / style.fontSize}
        fill={title === '' ? MAP_COLORS.placeholder : style.textColor}
        listening={false}
      />
      {hiddenCount > 0 ? (
        <Group
          name="fold-badge"
          x={control.x}
          y={control.y}
          onPointerDown={stopGesture}
          onClick={() => onExpand(id)}
          onTap={() => onExpand(id)}
        >
          <Circle
            radius={CONTROL_RADIUS}
            fill="#ffffff"
            stroke={MAP_COLORS.badge}
            strokeWidth={1.5}
          />
          <Text
            x={-CONTROL_RADIUS}
            y={-CONTROL_RADIUS}
            width={CONTROL_RADIUS * 2}
            height={CONTROL_RADIUS * 2}
            text={hiddenCount > 99 ? '99+' : String(hiddenCount)}
            align="center"
            verticalAlign="middle"
            fontSize={hiddenCount > 99 ? 8 : 10}
            fontFamily={TOPIC_FONT_FAMILY}
            fill={MAP_COLORS.badge}
            listening={false}
          />
        </Group>
      ) : canEdit && hovered ? (
        <Group
          name="add-handle"
          x={control.x}
          y={control.y}
          onPointerDown={stopGesture}
          onClick={() => onAddChild(id)}
          onTap={() => onAddChild(id)}
        >
          <Circle radius={CONTROL_RADIUS} fill={MAP_COLORS.selection} />
          <Text
            x={-CONTROL_RADIUS}
            y={-CONTROL_RADIUS}
            width={CONTROL_RADIUS * 2}
            height={CONTROL_RADIUS * 2}
            text="+"
            align="center"
            verticalAlign="middle"
            fontSize={16}
            fontStyle="bold"
            fill="#ffffff"
            listening={false}
          />
        </Group>
      ) : null}
    </Group>
  );
});
