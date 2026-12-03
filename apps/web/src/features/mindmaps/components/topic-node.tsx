import type { MarkerId, MindMapTopic } from '@board/contracts';
import {
  type BoxDirection,
  DEFAULT_LAYOUT_OPTIONS,
  type ResolvedStyle,
} from '@board/mindmap-engine';
import { markerImage } from '@board/ui/lib/marker-image';
import type { KonvaEventObject } from 'konva/lib/Node';
import { memo, useEffect, useState } from 'react';
import { Circle, Ellipse, Group, Image as KonvaImage, Line, Path, Rect, Text } from 'react-konva';

import { useAssetImage } from '~/lib/assets/asset-image';

import {
  type Box,
  INDICATOR_SIZE,
  konvaFontStyle,
  LABEL_CHIP,
  MARKER_SIZE,
  type TopicContentLayout,
} from '../model/measure-topic';
import { cornerRadiusOf, MAP_COLORS, TOPIC_FONT_FAMILY } from '../model/topic-theme';

/** Radius of the fold badge and the "+" handle (world units). */
const CONTROL_RADIUS = 10;

/** Lucide icon paths (24 × 24, stroked) for the indicators and the missing image. */
const ICON_PATHS = {
  note: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z M14 2v4a2 2 0 0 0 2 2h4 M10 9H8 M16 13H8 M16 17H8',
  link: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71 M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
  brokenImage:
    'M2 2l20 20 M10.41 10.41a2 2 0 1 1-2.83-2.83 M13.5 13.5 6 21 M18 12l3 3 M3.59 3.59A1.99 1.99 0 0 0 3 5v14a2 2 0 0 0 2 2h14c.55 0 1.05-.22 1.41-.59 M21 15V5a2 2 0 0 0-2-2H9',
} as const;

export interface TopicNodeProps {
  id: string;
  /** Box geometry as primitives, so the memo survives relayouts that recreate the box objects. */
  x: number;
  y: number;
  width: number;
  height: number;
  side: BoxDirection;
  topic: MindMapTopic;
  style: ResolvedStyle;
  content: TopicContentLayout;
  selected: boolean;
  /** Being dragged: the original stays dimmed in place. */
  dimmed: boolean;
  /** Descendants hidden by folding (0 = not folded). */
  hiddenCount: number;
  canEdit: boolean;
  onExpand: (id: string) => void;
  onAddChild: (id: string) => void;
  onOpenNote: (id: string) => void;
  onOpenLink: (url: string) => void;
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

/** The box background for the style's shape (transparent shapes still take pointer events). */
function TopicShape({
  style,
  width,
  height,
}: {
  style: ResolvedStyle;
  width: number;
  height: number;
}) {
  switch (style.shape) {
    case 'ELLIPSE':
      return (
        <Ellipse
          x={width / 2}
          y={height / 2}
          radiusX={width / 2}
          radiusY={height / 2}
          fill={style.fill}
          stroke={style.borderColor}
          strokeWidth={1.5}
        />
      );
    case 'UNDERLINE':
      return (
        <>
          <Rect width={width} height={height} fill="transparent" />
          <Line
            points={[0, height, width, height]}
            stroke={style.borderColor}
            strokeWidth={2}
            listening={false}
          />
        </>
      );
    case 'NONE':
      return <Rect width={width} height={height} fill="transparent" />;
    // Placeholder until the MM2b shapes are drawn: they show as a rectangle for now.
    case 'RECT':
    case 'ROUNDED':
    case 'DIAMOND':
    case 'HEXAGON':
    case 'CAPSULE':
    case 'PARALLELOGRAM':
    case 'CLOUD':
      return (
        <Rect
          width={width}
          height={height}
          fill={style.fill}
          stroke={style.borderColor}
          strokeWidth={1.5}
          cornerRadius={cornerRadiusOf(style, height)}
        />
      );
  }
}

/** A marker icon; Konva does not redraw a loading image by itself, so it re-renders once the image loaded. */
function MarkerGlyph({ id, x, y }: { id: MarkerId; x: number; y: number }) {
  const image = markerImage(id, MARKER_SIZE);
  const [, setLoaded] = useState(image.complete);
  useEffect(() => {
    if (image.complete) return;
    const done = () => setLoaded(true);
    image.addEventListener('load', done);
    return () => image.removeEventListener('load', done);
  }, [image]);
  return (
    <KonvaImage
      name={`marker marker-${id}`}
      image={image}
      x={x}
      y={y}
      width={MARKER_SIZE}
      height={MARKER_SIZE}
      listening={false}
    />
  );
}

/** The topic image at its stored width; a grey box (with a broken-image icon when missing) until it loads. */
function TopicImage({ assetId, box }: { assetId: string; box: Box }) {
  const asset = useAssetImage(assetId);
  if (asset.status === 'ready') {
    return <KonvaImage name="topic-image" image={asset.image} {...box} listening={false} />;
  }
  const icon = Math.min(24, box.width, box.height);
  return (
    <Group x={box.x} y={box.y} listening={false}>
      <Rect width={box.width} height={box.height} fill="#e2e8f0" cornerRadius={4} />
      {asset.status === 'error' ? (
        <Path
          name="broken-image"
          data={ICON_PATHS.brokenImage}
          x={(box.width - icon) / 2}
          y={(box.height - icon) / 2}
          scaleX={icon / 24}
          scaleY={icon / 24}
          stroke="#64748b"
          strokeWidth={2}
          lineCap="round"
          lineJoin="round"
        />
      ) : null}
    </Group>
  );
}

/**
 * One topic box on the map, drawn from its content layout: background in the style's shape, image, markers, title
 * (wrapped exactly as measured), note / link indicators (click: open the note, open the link in a new tab), label
 * chips, the selection outline, the badge with the number of folded descendants (click to unfold) and, on hover, a
 * "+" handle that adds a child.
 */
export const TopicNode = memo(function TopicNode({
  id,
  x,
  y,
  width,
  height,
  side,
  topic,
  style,
  content,
  selected,
  dimmed,
  hiddenCount,
  canEdit,
  onExpand,
  onAddChild,
  onOpenNote,
  onOpenLink,
}: TopicNodeProps) {
  const [hovered, setHovered] = useState(false);
  const box = { width, height };
  const control = controlCentre(side, box);
  const font = content.font;
  const radius = cornerRadiusOf(style, height);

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
      <TopicShape style={style} width={width} height={height} />
      {selected ? (
        <Rect
          x={-3}
          y={-3}
          width={box.width + 6}
          height={box.height + 6}
          stroke={MAP_COLORS.selection}
          strokeWidth={2}
          cornerRadius={style.shape === 'ELLIPSE' ? (box.height + 6) / 2 : radius + 3}
          listening={false}
        />
      ) : null}
      {topic.image && content.image ? (
        <TopicImage assetId={topic.image.assetId} box={content.image} />
      ) : null}
      {content.markers.map((marker) => (
        <MarkerGlyph key={marker.id} id={marker.id} x={marker.x} y={marker.y} />
      ))}
      <Text
        x={content.title.x}
        y={content.title.y}
        // One extra pixel: Konva would otherwise wrap a line measured exactly at the width.
        width={content.title.width + 1}
        text={content.lines.join('\n')}
        wrap="none"
        align="center"
        fontFamily={TOPIC_FONT_FAMILY}
        fontSize={font.size}
        fontStyle={konvaFontStyle(font)}
        lineHeight={font.lineHeight / font.size}
        fill={style.textColor}
        opacity={topic.title === '' ? 0.5 : 1}
        listening={false}
      />
      {content.indicators.map((indicator) => (
        <Group
          key={indicator.kind}
          name={`${indicator.kind}-indicator`}
          x={indicator.x}
          y={indicator.y}
          onPointerDown={stopGesture}
          onClick={() =>
            indicator.kind === 'note'
              ? onOpenNote(id)
              : topic.hyperlink && onOpenLink(topic.hyperlink)
          }
          onTap={() =>
            indicator.kind === 'note'
              ? onOpenNote(id)
              : topic.hyperlink && onOpenLink(topic.hyperlink)
          }
        >
          <Rect width={INDICATOR_SIZE} height={INDICATOR_SIZE} fill="transparent" />
          <Path
            data={ICON_PATHS[indicator.kind]}
            scaleX={INDICATOR_SIZE / 24}
            scaleY={INDICATOR_SIZE / 24}
            stroke={style.textColor}
            strokeWidth={2}
            lineCap="round"
            lineJoin="round"
            listening={false}
          />
        </Group>
      ))}
      {content.labels.map((label, i) => (
        <Group key={i} x={label.x} y={label.y} listening={false}>
          <Rect
            width={label.width}
            height={LABEL_CHIP.height}
            fill={style.borderColor}
            opacity={0.18}
            cornerRadius={LABEL_CHIP.height / 2}
          />
          <Text
            x={LABEL_CHIP.paddingX}
            width={label.width - LABEL_CHIP.paddingX * 2}
            height={LABEL_CHIP.height}
            text={label.text}
            verticalAlign="middle"
            wrap="none"
            ellipsis
            fontFamily={TOPIC_FONT_FAMILY}
            fontSize={LABEL_CHIP.fontSize}
            fill={style.textColor}
          />
        </Group>
      ))}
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
