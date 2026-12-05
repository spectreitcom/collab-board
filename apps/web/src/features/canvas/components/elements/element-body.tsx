import type {
  CanvasElement,
  FrameElement,
  FreehandElement,
  ImageElement,
  LinkElement,
  ShapeElement,
} from '@board/contracts';
import { laneBands, POOL_HEADER_WIDTH, polygonPoints, subprocessInset } from '@board/canvas-engine';
import { Fragment, memo, useContext } from 'react';
import { Circle, Ellipse, Group, Image as KonvaImage, Line, Rect, Text } from 'react-konva';

import { useAssetImage } from '~/lib/assets/asset-image';

import {
  FONT_STACKS,
  FRAME_TITLE_FONT_SIZE,
  konvaFontStyle,
  textInsets,
} from '../../model/element-model';
import { startTextEditing } from '../../model/editor-commands';
import { useCanvasStore, useToolStore, useViewportStore } from '../../stores';
import { EntityBody } from './entity-body';
import { UmlClassBody } from './uml-class-body';
import { LifelineBody } from './lifeline-body';
import { FRAME_TITLE_OFFSET, RenderZoomContext } from './render-zoom';

function useRenderZoom(): number {
  const fixed = useContext(RenderZoomContext);
  const live = useViewportStore((s) => s.viewport.zoom);
  return fixed ?? live;
}

/** Transparent fills still take part in hit detection, so the whole shape stays clickable. */
const HIT_FILL = 'rgba(0,0,0,0)';

const fillOf = (color: string) => (color === 'transparent' ? HIT_FILL : color);

function dashOf(style: ShapeElement['properties']['borderStyle'], width: number) {
  const w = Math.max(width, 1);
  if (style === 'dashed') return [w * 4, w * 2];
  if (style === 'dotted') return [w, w * 2];
  return undefined;
}

interface BodyProps {
  element: CanvasElement;
  /** Hidden while the HTML text editor is open on top of the element. */
  hideText: boolean;
}

/** Element geometry in local coordinates (the parent group carries position, rotation and opacity). */
export const ElementBody = memo(function ElementBody({ element, hideText }: BodyProps) {
  const { width, height } = element;

  switch (element.type) {
    case 'STICKY_NOTE': {
      const inset = textInsets(element.type, width, height);
      const p = element.properties;
      return (
        <>
          <Rect
            width={width}
            height={height}
            fill={fillOf(p.backgroundColor)}
            cornerRadius={6}
            stroke="rgba(15, 23, 42, 0.12)"
            strokeWidth={1}
            perfectDrawEnabled={false}
          />
          {hideText ? null : (
            <Text
              x={inset.x}
              y={inset.y}
              width={Math.max(0, width - inset.x * 2)}
              height={Math.max(0, height - inset.y * 2)}
              padding={0}
              text={p.text}
              fill={p.textColor}
              fontSize={p.fontSize}
              fontFamily={FONT_STACKS[p.fontFamily]}
              align={p.textAlign}
              verticalAlign={p.verticalAlign}
              wrap="word"
              ellipsis
              listening={false}
              perfectDrawEnabled={false}
            />
          )}
        </>
      );
    }
    case 'TEXT': {
      const inset = textInsets(element.type, width, height);
      const p = element.properties;
      return (
        <>
          <Rect width={width} height={height} fill={HIT_FILL} perfectDrawEnabled={false} />
          {hideText ? null : (
            <Text
              x={inset.x}
              y={inset.y}
              width={Math.max(0, width - inset.x * 2)}
              height={Math.max(0, height - inset.y * 2)}
              padding={0}
              text={p.text}
              fill={p.color}
              fontSize={p.fontSize}
              fontFamily={FONT_STACKS[p.fontFamily]}
              fontStyle={konvaFontStyle(p.fontWeight ?? 'normal', p.fontStyle ?? 'normal')}
              align={p.textAlign}
              wrap="word"
              listening={false}
              perfectDrawEnabled={false}
            />
          )}
        </>
      );
    }
    case 'RECTANGLE':
    case 'ELLIPSE':
    case 'DIAMOND':
    case 'TRIANGLE':
    case 'TERMINATOR':
    case 'PARALLELOGRAM':
    case 'SUBPROCESS':
    case 'PREPARATION':
    case 'FINAL_STATE':
    case 'INTERMEDIATE_EVENT':
    case 'GATEWAY_EXCLUSIVE':
    case 'GATEWAY_PARALLEL':
    case 'GATEWAY_INCLUSIVE':
      return <ShapeBody element={element} hideText={hideText} />;
    case 'IMAGE':
      return <ImageBody element={element} />;
    case 'LINK':
      return <LinkBody element={element} />;
    case 'ENTITY':
      return <EntityBody element={element} hideText={hideText} />;
    case 'UML_CLASS':
      return <UmlClassBody element={element} hideText={hideText} />;
    case 'LIFELINE':
      return <LifelineBody element={element} hideText={hideText} />;
    case 'FREEHAND':
      return <FreehandBody element={element} />;
    case 'CONNECTOR':
      // Rendered by ConnectorNode (no group: its geometry follows the connected elements).
      return null;
    case 'FRAME':
      return <FrameBody element={element} />;
    case 'GROUP':
      // Not drawn: members are hit and drawn themselves. The box gives the transformer its bounds.
      return <Rect width={width} height={height} listening={false} perfectDrawEnabled={false} />;
  }
});

/** Frame area. Its title is a separate node (`FrameTitle`), so it does not change the transformer's box. */
function FrameBody({ element }: { element: FrameElement }) {
  const zoom = useRenderZoom();
  if (element.properties.lanes) return <PoolBody element={element} />;
  return (
    <Rect
      width={element.width}
      height={element.height}
      fill={fillOf(element.properties.backgroundColor)}
      stroke="rgba(15, 23, 42, 0.18)"
      strokeWidth={1 / zoom}
      shadowColor="rgba(15, 23, 42, 0.08)"
      shadowBlur={6 / zoom}
      shadowForStrokeEnabled={false}
      perfectDrawEnabled={false}
    />
  );
}

const POOL_STROKE = '#475569';

/**
 * BPMN pool (a frame with lanes, spec 8b.5): lanes stacked top to bottom with a header band on the left holding each
 * lane's name written upwards.
 */
function PoolBody({ element }: { element: FrameElement }) {
  const { width, height } = element;
  const bands = laneBands(height, element.properties.lanes ?? []);
  const names = new Map((element.properties.lanes ?? []).map((lane) => [lane.id, lane.name]));
  const line = {
    stroke: POOL_STROKE,
    strokeWidth: 1.5,
    listening: false,
    perfectDrawEnabled: false,
  };
  const header = Math.min(POOL_HEADER_WIDTH, width);
  return (
    <>
      <Rect
        width={width}
        height={height}
        fill={fillOf(element.properties.backgroundColor)}
        stroke={POOL_STROKE}
        strokeWidth={1.5}
        perfectDrawEnabled={false}
      />
      <Rect width={header} height={height} fill="rgba(15, 23, 42, 0.05)" listening={false} />
      <Line points={[header, 0, header, height]} {...line} />
      {bands.map((band, index) => (
        <Fragment key={band.id}>
          {index > 0 ? <Line points={[0, band.top, width, band.top]} {...line} /> : null}
          <Text
            x={0}
            y={band.top + band.height}
            rotation={-90}
            width={band.height}
            height={header}
            padding={4}
            align="center"
            verticalAlign="middle"
            text={names.get(band.id) ?? ''}
            fill="#1e293b"
            fontSize={14}
            fontFamily={FONT_STACKS.SANS}
            fontStyle="500"
            wrap="none"
            ellipsis
            listening={false}
            perfectDrawEnabled={false}
          />
        </Fragment>
      ))}
    </>
  );
}

/**
 * Frame title above the frame's top-left corner, at a constant size on screen (spec 23 "Frame titles"). Clicking it
 * selects the frame; the node id is `title-<frame id>` so drags can move it with the frame.
 */
export const FrameTitle = memo(function FrameTitle({ id }: { id: string }) {
  const element = useCanvasStore((s) => s.elements[id]);
  const editing = useToolStore(
    (s) => s.interaction.mode === 'EDITING_TEXT' && s.interaction.elementId === id,
  );
  const zoom = useRenderZoom();
  if (element?.type !== 'FRAME' || editing) return null;
  const title = element.properties.title;
  return (
    <Text
      id={`title-${id}`}
      name="frame-title"
      frameId={id}
      x={element.x}
      y={element.y}
      offsetY={FRAME_TITLE_OFFSET / zoom}
      width={element.width}
      height={(FRAME_TITLE_FONT_SIZE * 1.4) / zoom}
      text={title || 'Frame'}
      fill={title ? '#334155' : '#94a3b8'}
      fontSize={FRAME_TITLE_FONT_SIZE / zoom}
      fontFamily={FONT_STACKS.SANS}
      fontStyle="500"
      wrap="none"
      ellipsis
      visible={element.visible}
      onDblClick={() => startTextEditing(id)}
      onDblTap={() => startTextEditing(id)}
      perfectDrawEnabled={false}
    />
  );
});

function Placeholder({
  width,
  height,
  label,
  tone,
}: {
  width: number;
  height: number;
  label: string;
  tone: 'muted' | 'error';
}) {
  return (
    <>
      <Rect
        width={width}
        height={height}
        fill={tone === 'error' ? '#fee2e2' : '#f1f5f9'}
        stroke={tone === 'error' ? '#fca5a5' : '#cbd5e1'}
        dash={[6, 4]}
        perfectDrawEnabled={false}
      />
      <Text
        width={width}
        height={height}
        text={label}
        align="center"
        verticalAlign="middle"
        fontSize={14}
        fill={tone === 'error' ? '#b91c1c' : '#64748b'}
        listening={false}
      />
    </>
  );
}

function ImageBody({ element }: { element: ImageElement }) {
  const { width, height } = element;
  const loaded = useAssetImage(element.properties.assetId);
  if (loaded.status === 'ready') {
    return (
      <KonvaImage image={loaded.image} width={width} height={height} perfectDrawEnabled={false} />
    );
  }
  return (
    <Placeholder
      width={width}
      height={height}
      label={loaded.status === 'error' ? 'Image unavailable' : 'Loading image…'}
      tone={loaded.status === 'error' ? 'error' : 'muted'}
    />
  );
}

/** Crop that fills `width × height` with the image, centred (CSS `object-fit: cover`). */
function coverCrop(image: HTMLImageElement, width: number, height: number) {
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const cropWidth = width / scale;
  const cropHeight = height / scale;
  return {
    x: (image.naturalWidth - cropWidth) / 2,
    y: (image.naturalHeight - cropHeight) / 2,
    width: cropWidth,
    height: cropHeight,
  };
}

function LinkBody({ element }: { element: LinkElement }) {
  const { width, height } = element;
  const p = element.properties;
  const thumbnail = useAssetImage(p.imageAssetId);
  const hasMedia = Boolean(p.imageAssetId || p.embed);
  const mediaHeight = hasMedia ? Math.max(0, Math.min((width * 9) / 16, height - 72)) : 0;
  const textTop = mediaHeight + 10;
  const host = (() => {
    try {
      return new URL(p.url).hostname.replace(/^www\./, '');
    } catch {
      return p.url;
    }
  })();

  return (
    <>
      <Rect
        width={width}
        height={height}
        fill="#ffffff"
        stroke="#e2e8f0"
        strokeWidth={1}
        cornerRadius={10}
        perfectDrawEnabled={false}
      />
      {hasMedia ? (
        <Group
          clipFunc={(ctx) => {
            ctx.beginPath();
            ctx.roundRect(0, 0, width, mediaHeight, [10, 10, 0, 0]);
            ctx.closePath();
          }}
          listening={false}
        >
          {thumbnail.status === 'ready' ? (
            <KonvaImage
              image={thumbnail.image}
              width={width}
              height={mediaHeight}
              crop={coverCrop(thumbnail.image, width, mediaHeight)}
              perfectDrawEnabled={false}
            />
          ) : (
            <Rect width={width} height={mediaHeight} fill={p.embed ? '#0f172a' : '#f1f5f9'} />
          )}
          {p.embed ? (
            <>
              <Circle
                x={width / 2}
                y={mediaHeight / 2}
                radius={26}
                fill="rgba(15, 23, 42, 0.78)"
                perfectDrawEnabled={false}
              />
              <Line
                points={[
                  width / 2 - 8,
                  mediaHeight / 2 - 12,
                  width / 2 + 13,
                  mediaHeight / 2,
                  width / 2 - 8,
                  mediaHeight / 2 + 12,
                ]}
                closed
                fill="#ffffff"
                perfectDrawEnabled={false}
              />
            </>
          ) : null}
        </Group>
      ) : null}
      <Text
        x={12}
        y={textTop}
        width={width - 24}
        text={(p.siteName || host).toUpperCase()}
        fontSize={11}
        letterSpacing={0.4}
        fill="#64748b"
        wrap="none"
        ellipsis
        listening={false}
      />
      <Text
        x={12}
        y={textTop + 18}
        width={width - 24}
        height={hasMedia ? 38 : Math.max(18, height - textTop - 30)}
        text={p.title || p.url}
        fontSize={15}
        fontStyle="bold"
        lineHeight={1.25}
        fill="#0f172a"
        wrap="word"
        ellipsis
        listening={false}
      />
      {p.description && hasMedia ? (
        <Text
          x={12}
          y={textTop + 58}
          width={width - 24}
          height={Math.max(0, height - textTop - 66)}
          text={p.description}
          fontSize={13}
          lineHeight={1.3}
          fill="#475569"
          wrap="word"
          ellipsis
          listening={false}
        />
      ) : null}
    </>
  );
}

function FreehandBody({ element }: { element: FreehandElement }) {
  const p = element.properties;
  return (
    <Line
      points={p.points}
      stroke={p.strokeColor}
      strokeWidth={p.strokeWidth}
      tension={p.tension}
      lineCap="round"
      lineJoin="round"
      hitStrokeWidth={Math.max(p.strokeWidth, 14)}
      globalCompositeOperation={p.tool === 'highlighter' ? 'multiply' : 'source-over'}
      perfectDrawEnabled={false}
      shadowForStrokeEnabled={false}
    />
  );
}

function ShapeBody({ element, hideText }: { element: ShapeElement; hideText: boolean }) {
  const { width, height } = element;
  const p = element.properties;
  const common = {
    fill: fillOf(p.fillColor),
    stroke: p.strokeColor === 'transparent' ? undefined : p.strokeColor,
    strokeWidth: p.strokeWidth,
    dash: dashOf(p.borderStyle, p.strokeWidth),
    lineCap: p.borderStyle === 'dotted' ? ('round' as const) : undefined,
    perfectDrawEnabled: false,
    shadowForStrokeEnabled: false,
  };
  const inset = textInsets(element.type, width, height);
  let outline;
  switch (element.type) {
    case 'RECTANGLE':
      outline = (
        <Rect
          width={width}
          height={height}
          cornerRadius={
            element.type === 'RECTANGLE' ? Math.min(p.borderRadius, width / 2, height / 2) : 0
          }
          {...common}
        />
      );
      break;
    case 'ELLIPSE':
      outline = (
        <Ellipse
          x={width / 2}
          y={height / 2}
          radiusX={width / 2}
          radiusY={height / 2}
          {...common}
        />
      );
      break;
    case 'DIAMOND':
      outline = (
        <Line
          points={[width / 2, 0, width, height / 2, width / 2, height, 0, height / 2]}
          closed
          {...common}
        />
      );
      break;
    case 'TRIANGLE':
      outline = <Line points={[width / 2, 0, width, height, 0, height]} closed {...common} />;
      break;
    case 'TERMINATOR':
      outline = (
        <Rect
          width={width}
          height={height}
          cornerRadius={Math.min(width, height) / 2}
          {...common}
        />
      );
      break;
    case 'PARALLELOGRAM':
    case 'PREPARATION':
      outline = (
        <Line
          points={polygonPoints(
            element.type === 'PARALLELOGRAM' ? 'parallelogram' : 'preparation',
            width,
            height,
          )}
          closed
          {...common}
        />
      );
      break;
    case 'FINAL_STATE':
      // Bullseye: the ring takes the fill and stroke, the dot inside the stroke colour.
      outline = (
        <>
          <Ellipse
            x={width / 2}
            y={height / 2}
            radiusX={width / 2}
            radiusY={height / 2}
            {...common}
          />
          <Ellipse
            x={width / 2}
            y={height / 2}
            radiusX={width * 0.275}
            radiusY={height * 0.275}
            fill={p.strokeColor === 'transparent' ? '#111827' : p.strokeColor}
            listening={false}
            perfectDrawEnabled={false}
          />
        </>
      );
      break;
    case 'INTERMEDIATE_EVENT':
      // BPMN intermediate event: a double ring.
      outline = (
        <>
          <Ellipse
            x={width / 2}
            y={height / 2}
            radiusX={width / 2}
            radiusY={height / 2}
            {...common}
          />
          <Ellipse
            x={width / 2}
            y={height / 2}
            radiusX={width * 0.4}
            radiusY={height * 0.4}
            stroke={common.stroke}
            strokeWidth={common.strokeWidth}
            dash={common.dash}
            listening={false}
            perfectDrawEnabled={false}
          />
        </>
      );
      break;
    case 'GATEWAY_EXCLUSIVE':
    case 'GATEWAY_PARALLEL':
    case 'GATEWAY_INCLUSIVE': {
      // BPMN gateway: a diamond with its marker (×, + or ○) in the stroke colour.
      const marker = {
        stroke: p.strokeColor === 'transparent' ? '#111827' : p.strokeColor,
        strokeWidth: Math.max(2, Math.min(width, height) * 0.07),
        lineCap: 'round' as const,
        listening: false,
        perfectDrawEnabled: false,
      };
      const cx = width / 2;
      const cy = height / 2;
      const r = Math.min(width, height) * 0.2;
      const d = r * 0.8;
      outline = (
        <>
          <Line points={[cx, 0, width, cy, cx, height, 0, cy]} closed {...common} />
          {element.type === 'GATEWAY_EXCLUSIVE' ? (
            <>
              <Line points={[cx - d, cy - d, cx + d, cy + d]} {...marker} />
              <Line points={[cx + d, cy - d, cx - d, cy + d]} {...marker} />
            </>
          ) : element.type === 'GATEWAY_PARALLEL' ? (
            <>
              <Line points={[cx, cy - r, cx, cy + r]} {...marker} />
              <Line points={[cx - r, cy, cx + r, cy]} {...marker} />
            </>
          ) : (
            <Ellipse x={cx} y={cy} radiusX={r} radiusY={r} {...marker} />
          )}
        </>
      );
      break;
    }
    case 'SUBPROCESS': {
      const inner = subprocessInset(width);
      const line = {
        stroke: common.stroke,
        strokeWidth: common.strokeWidth,
        dash: common.dash,
        lineCap: common.lineCap,
        perfectDrawEnabled: false,
        listening: false,
      };
      outline = (
        <>
          <Rect width={width} height={height} {...common} />
          <Line points={[inner, 0, inner, height]} {...line} />
          <Line points={[width - inner, 0, width - inner, height]} {...line} />
        </>
      );
      break;
    }
  }
  return (
    <>
      {outline}
      {hideText || !p.text ? null : (
        <Text
          x={inset.x}
          y={inset.y}
          width={Math.max(0, width - inset.x * 2)}
          height={Math.max(0, height - inset.y * 2)}
          padding={0}
          text={p.text}
          fill={p.textColor}
          fontSize={p.fontSize}
          fontFamily={FONT_STACKS.SANS}
          align={p.textAlign}
          verticalAlign="middle"
          wrap="word"
          ellipsis
          listening={false}
          perfectDrawEnabled={false}
        />
      )}
    </>
  );
}
