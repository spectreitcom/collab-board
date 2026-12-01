import type { CanvasElement, ShapeElement } from '@board/contracts';
import { memo } from 'react';
import { Ellipse, Line, Rect, Text } from 'react-konva';

import { FONT_STACKS, TEXT_PADDING } from '../../model/element-model';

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
  const padding = TEXT_PADDING[element.type];

  switch (element.type) {
    case 'STICKY_NOTE': {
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
              width={width}
              height={height}
              padding={padding}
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
      const p = element.properties;
      return (
        <>
          <Rect width={width} height={height} fill={HIT_FILL} perfectDrawEnabled={false} />
          {hideText ? null : (
            <Text
              width={width}
              height={height}
              padding={padding}
              text={p.text}
              fill={p.color}
              fontSize={p.fontSize}
              fontFamily={FONT_STACKS[p.fontFamily]}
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
      return <ShapeBody element={element} hideText={hideText} />;
  }
});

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
  let outline;
  switch (element.type) {
    case 'RECTANGLE':
      outline = (
        <Rect
          width={width}
          height={height}
          cornerRadius={Math.min(p.borderRadius, width / 2, height / 2)}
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
  }
  return (
    <>
      {outline}
      {hideText || !p.text ? null : (
        <Text
          width={width}
          height={height}
          padding={TEXT_PADDING[element.type]}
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
