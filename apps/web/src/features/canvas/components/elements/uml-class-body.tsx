import type { UmlClassElement } from '@board/contracts';
import { umlClassLayout } from '@board/canvas-engine';
import { Line, Rect, Text } from 'react-konva';

import { FONT_STACKS } from '../../model/element-model';
import { umlClassShape } from '../../model/uml-class-layout';

const FONT = FONT_STACKS.SANS;

/**
 * UML class: a header (optional «stereotype», the name bold and centred, italic when abstract), then the attributes
 * and methods compartments with one left-aligned line per member (static members underlined). Empty compartments
 * stay as short strips. Clipped text ends with an ellipsis.
 */
export function UmlClassBody({
  element,
  hideText,
}: {
  element: UmlClassElement;
  hideText: boolean;
}) {
  const { width, height } = element;
  const p = element.properties;
  const layout = umlClassLayout(umlClassShape(element));
  const textWidth = Math.max(0, width - layout.padding * 2);
  const text = { fontFamily: FONT, wrap: 'none', ellipsis: true, listening: false } as const;
  const separator = (y: number) => (
    <Line
      points={[0, y, width, y]}
      stroke={p.strokeColor}
      strokeWidth={1}
      listening={false}
      perfectDrawEnabled={false}
    />
  );

  return (
    <>
      <Rect width={width} height={height} fill={p.fillColor} perfectDrawEnabled={false} />
      <Rect
        width={width}
        height={layout.headerHeight}
        fill={p.headerColor}
        listening={false}
        perfectDrawEnabled={false}
      />
      {p.stereotype ? (
        <Text
          {...text}
          x={layout.padding}
          y={layout.stereotypeHeight * 0.25}
          width={textWidth}
          height={layout.stereotypeHeight}
          align="center"
          verticalAlign="bottom"
          text={`«${p.stereotype}»`}
          fill={p.textColor}
          fontSize={p.fontSize * 0.85}
          perfectDrawEnabled={false}
        />
      ) : null}
      {hideText ? null : (
        <Text
          {...text}
          x={layout.padding}
          y={layout.stereotypeHeight}
          width={textWidth}
          height={layout.nameHeight}
          align="center"
          verticalAlign="middle"
          text={p.name}
          fill={p.textColor}
          fontSize={p.fontSize}
          fontStyle={p.abstract ? 'italic bold' : 'bold'}
          perfectDrawEnabled={false}
        />
      )}
      {separator(layout.sections.attributes.top)}
      {separator(layout.sections.methods.top)}
      {(['attributes', 'methods'] as const).flatMap((section) =>
        p[section].map((member, index) => (
          <Text
            {...text}
            key={member.id}
            x={layout.padding}
            y={layout.sections[section].top + layout.sectionPadding + index * layout.rowHeight}
            width={textWidth}
            height={layout.rowHeight}
            verticalAlign="middle"
            text={member.text}
            fill={p.textColor}
            fontSize={p.fontSize}
            textDecoration={member.static ? 'underline' : ''}
            perfectDrawEnabled={false}
          />
        )),
      )}
      <Rect
        width={width}
        height={height}
        stroke={p.strokeColor}
        strokeWidth={1}
        listening={false}
        perfectDrawEnabled={false}
      />
    </>
  );
}
