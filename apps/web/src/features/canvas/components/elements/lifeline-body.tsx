import type { LifelineElement } from '@board/contracts';
import { ACTIVATION_WIDTH } from '@board/canvas-engine';
import { Circle, Line, Rect, Text } from 'react-konva';

import { FONT_STACKS } from '../../model/element-model';
import { layoutOf } from '../../model/lifeline-layout';

/** Half width of the band around the line that catches clicks (the rest of the box lets clicks through). */
const HIT_BAND = 8;

/**
 * Sequence diagram lifeline: a head (a box with the name, or an actor stick figure with the name below) and a dashed
 * line down to the bottom, with white activation bars on it. Only the head and a narrow band around the line catch
 * the pointer, so clicks beside the line reach the canvas.
 */
export function LifelineBody({
  element,
  hideText,
}: {
  element: LifelineElement;
  hideText: boolean;
}) {
  const { width, height } = element;
  const p = element.properties;
  const layout = layoutOf(element);
  const cx = width / 2;
  const nameTop = layout.figureHeight;
  const nameHeight = layout.headHeight - layout.figureHeight;
  const actor = p.kind === 'actor';
  const figure = layout.figureHeight;
  const headRadius = figure * 0.16;
  const stroke = {
    stroke: p.strokeColor,
    strokeWidth: 1.5,
    listening: false,
    perfectDrawEnabled: false,
  };

  return (
    <>
      <Rect
        x={cx - HIT_BAND}
        y={layout.headHeight}
        width={HIT_BAND * 2}
        height={Math.max(0, height - layout.headHeight)}
        fill="transparent"
        perfectDrawEnabled={false}
      />
      <Line
        points={[cx, layout.headHeight, cx, height]}
        dash={[6, 4]}
        {...stroke}
        strokeWidth={1}
      />
      {p.activations.map((bar) => (
        <Rect
          key={bar.id}
          x={cx - ACTIVATION_WIDTH / 2}
          y={bar.top}
          width={ACTIVATION_WIDTH}
          height={bar.height}
          fill="#ffffff"
          stroke={p.strokeColor}
          strokeWidth={1}
          perfectDrawEnabled={false}
        />
      ))}
      {actor ? (
        <>
          <Rect
            width={width}
            height={layout.headHeight}
            fill="transparent"
            perfectDrawEnabled={false}
          />
          <Circle x={cx} y={headRadius + 1} radius={headRadius} fill={p.headerColor} {...stroke} />
          <Line points={[cx, headRadius * 2 + 1, cx, figure * 0.62]} {...stroke} />
          <Line
            points={[cx - figure * 0.28, figure * 0.4, cx + figure * 0.28, figure * 0.4]}
            {...stroke}
          />
          <Line
            points={[
              cx - figure * 0.24,
              figure - 2,
              cx,
              figure * 0.62,
              cx + figure * 0.24,
              figure - 2,
            ]}
            {...stroke}
          />
        </>
      ) : (
        <Rect
          width={width}
          height={layout.headHeight}
          fill={p.headerColor}
          stroke={p.strokeColor}
          strokeWidth={1}
          perfectDrawEnabled={false}
        />
      )}
      {hideText ? null : (
        <Text
          x={4}
          y={nameTop}
          width={Math.max(0, width - 8)}
          height={nameHeight}
          align="center"
          verticalAlign="middle"
          text={p.name}
          fill={p.textColor}
          fontSize={p.fontSize}
          fontFamily={FONT_STACKS.SANS}
          fontStyle={actor ? 'normal' : 'bold'}
          wrap="none"
          ellipsis
          listening={false}
          perfectDrawEnabled={false}
        />
      )}
    </>
  );
}
