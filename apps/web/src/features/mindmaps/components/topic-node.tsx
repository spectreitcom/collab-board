import type { MarkerId, MindMapTopic } from '@board/contracts';
import { type BoxDirection, type ResolvedStyle } from '@board/mindmap-engine';
import { markerImage } from '@board/ui/lib/marker-image';
import type { KonvaEventObject } from 'konva/lib/Node';
import { memo, useContext, useEffect, useMemo, useState } from 'react';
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
import { shapeOutline } from '../model/topic-shapes';
import { cornerRadiusOf, MAP_COLORS } from '../model/topic-theme';
import { MissingTopicImagesContext } from './missing-topic-images';

/** Radius of the fold badge, the fold control and the "+" handle (world units). */
const CONTROL_RADIUS = 10;

/** Distance between the fold control and the "+" handle next to it (world units). */
const CONTROL_STEP = CONTROL_RADIUS * 2 + 4;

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
  /** Indent of `TREE` children (the layout's `levelGap.TREE`): their connectors leave from its middle. */
  treeIndent: number;
  topic: MindMapTopic;
  style: ResolvedStyle;
  content: TopicContentLayout;
  selected: boolean;
  /** Being dragged: the original stays dimmed in place. */
  dimmed: boolean;
  /** Descendants hidden by folding (0 = not folded). */
  hiddenCount: number;
  /** Has drawn children and may be folded (not the central or focus topic): hover or selection shows "−". */
  foldable: boolean;
  canEdit: boolean;
  /** Folds or unfolds the topic (the badge unfolds, the "−" control folds). */
  onToggleFold: (id: string) => void;
  onAddChild: (id: string) => void;
  onOpenNote: (id: string) => void;
  onOpenLink: (url: string) => void;
}

/** Centre of a control on the edge the topic's children grow from. */
function controlCentre(
  side: BoxDirection,
  box: { width: number; height: number },
  treeIndent: number,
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
      return { x: treeIndent / 2, y: box.height };
  }
}

/**
 * Centre of the "+" handle of a topic whose fold control takes the control centre: beside it along the edge, so it
 * stays off the children's branch lines.
 */
function besideControl(side: BoxDirection, control: { x: number; y: number }) {
  return side === 'LEFT' || side === 'RIGHT'
    ? { x: control.x, y: control.y + CONTROL_STEP }
    : { x: control.x + CONTROL_STEP, y: control.y };
}

/** Keeps a click on a control from starting a stage gesture (select, drag, pan). */
const stopGesture = (event: KonvaEventObject<PointerEvent>) => {
  event.cancelBubble = true;
};

/** The underline of an `UNDERLINE` topic with the theme border width is never thinner than before MM2b (2 px). */
const UNDERLINE_MIN_WIDTH = 2;

/** Width of an `UNDERLINE` topic's line: the 2 px minimum applies only to the theme width, not to a topic's own. */
function underlineWidth(style: ResolvedStyle, ownBorderWidth: number | undefined): number {
  if (ownBorderWidth !== undefined || style.borderWidth <= 0) return style.borderWidth;
  return Math.max(UNDERLINE_MIN_WIDTH, style.borderWidth);
}

/** Stroke props of a border: `borderWidth` 0 draws none; dashes scale with the width. */
function borderStroke(style: ResolvedStyle, width = style.borderWidth) {
  const w = width;
  return {
    stroke: style.borderColor,
    strokeWidth: w,
    strokeEnabled: w > 0,
    ...(style.borderStyle === 'DASHED'
      ? { dash: [3 * w, 2 * w] }
      : style.borderStyle === 'DOTTED'
        ? { dash: [w, 1.5 * w], lineCap: 'round' as const }
        : {}),
  };
}

/** Konva `textDecoration` of a title. */
function textDecorationOf(style: ResolvedStyle): string {
  return [style.underline ? 'underline' : '', style.strikethrough ? 'line-through' : '']
    .filter(Boolean)
    .join(' ');
}

/** The box background for the style's shape (transparent shapes still take pointer events). */
function TopicShape({
  style,
  ownBorderWidth,
  width,
  height,
}: {
  style: ResolvedStyle;
  /** The topic's own border width override (`undefined`: the theme's). */
  ownBorderWidth: number | undefined;
  width: number;
  height: number;
}) {
  const outline = useMemo(
    () => shapeOutline(style.shape, width, height),
    [style.shape, width, height],
  );
  switch (style.shape) {
    case 'ELLIPSE':
      return (
        <Ellipse
          name="topic-shape"
          x={width / 2}
          y={height / 2}
          radiusX={width / 2}
          radiusY={height / 2}
          fill={style.fill}
          {...borderStroke(style)}
        />
      );
    case 'UNDERLINE':
      return (
        <>
          <Rect name="topic-shape" width={width} height={height} fill="transparent" />
          <Line
            name="topic-underline"
            points={[0, height, width, height]}
            {...borderStroke(style, underlineWidth(style, ownBorderWidth))}
            listening={false}
          />
        </>
      );
    case 'NONE':
      return <Rect name="topic-shape" width={width} height={height} fill="transparent" />;
    case 'DIAMOND':
    case 'HEXAGON':
    case 'PARALLELOGRAM':
      return (
        <>
          {/* The whole box takes pointer events, corners included, like the other shapes. */}
          <Rect name="topic-hit-area" width={width} height={height} fill="transparent" />
          <Line
            name="topic-shape"
            points={[...outline.points]}
            closed
            fill={style.fill}
            lineJoin="round"
            {...borderStroke(style)}
          />
        </>
      );
    case 'CLOUD':
      return (
        <>
          {/* The whole box takes pointer events, like the other shapes. */}
          <Rect name="topic-hit-area" width={width} height={height} fill="transparent" />
          <Path
            name="topic-shape"
            data={outline.path ?? ''}
            fill={style.fill}
            lineJoin="round"
            {...borderStroke(style)}
          />
        </>
      );
    case 'RECT':
    case 'ROUNDED':
    case 'CAPSULE':
      return (
        <Rect
          name="topic-shape"
          width={width}
          height={height}
          fill={style.fill}
          cornerRadius={cornerRadiusOf(style, height)}
          {...borderStroke(style)}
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
  const missing = useContext(MissingTopicImagesContext).has(assetId);
  if (asset.status === 'ready' && !missing) {
    return <KonvaImage name="topic-image" image={asset.image} {...box} listening={false} />;
  }
  const icon = Math.min(24, box.width, box.height);
  return (
    <Group x={box.x} y={box.y} listening={false}>
      <Rect width={box.width} height={box.height} fill="#e2e8f0" cornerRadius={4} />
      {asset.status === 'error' || missing ? (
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
 * chips, the selection outline, the badge with the number of folded descendants (click to unfold), on a topic with
 * children a "−" control that folds it (on hover or when selected) and, on hover, a "+" handle that adds a child.
 */
export const TopicNode = memo(function TopicNode({
  id,
  x,
  y,
  width,
  height,
  side,
  treeIndent,
  topic,
  style,
  content,
  selected,
  dimmed,
  hiddenCount,
  foldable,
  canEdit,
  onToggleFold,
  onAddChild,
  onOpenNote,
  onOpenLink,
}: TopicNodeProps) {
  const [hovered, setHovered] = useState(false);
  const box = { width, height };
  const control = controlCentre(side, box, treeIndent);
  const showFold = hiddenCount === 0 && foldable && (hovered || selected);
  const addAt = showFold ? besideControl(side, control) : control;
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
      <TopicShape
        style={style}
        ownBorderWidth={topic.style.borderWidth}
        width={width}
        height={height}
      />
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
        name="topic-title"
        x={content.title.x}
        y={content.title.y}
        // One extra pixel: Konva would otherwise wrap a line measured exactly at the width.
        width={content.title.width + 1}
        text={content.lines.join('\n')}
        wrap="none"
        align={style.textAlign.toLowerCase()}
        textDecoration={textDecorationOf(style)}
        fontFamily={font.family}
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
            fontFamily={font.family}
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
          onClick={() => onToggleFold(id)}
          onTap={() => onToggleFold(id)}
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
            fontFamily={font.family}
            fill={MAP_COLORS.badge}
            listening={false}
          />
        </Group>
      ) : null}
      {showFold ? (
        <Group
          name="fold-control"
          x={control.x}
          y={control.y}
          onPointerDown={stopGesture}
          onClick={() => onToggleFold(id)}
          onTap={() => onToggleFold(id)}
        >
          <Circle
            radius={CONTROL_RADIUS}
            fill="#ffffff"
            stroke={MAP_COLORS.badge}
            strokeWidth={1.5}
          />
          <Line
            points={[-CONTROL_RADIUS / 2, 0, CONTROL_RADIUS / 2, 0]}
            stroke={MAP_COLORS.badge}
            strokeWidth={1.5}
            lineCap="round"
            listening={false}
          />
        </Group>
      ) : null}
      {hiddenCount === 0 && canEdit && hovered ? (
        <Group
          name="add-handle"
          x={addAt.x}
          y={addAt.y}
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
