import type { EntityColumn, EntityElement } from '@board/contracts';
import { entityLayout } from '@board/canvas-engine';
import { Fragment } from 'react';
import { Line, Rect, Text } from 'react-konva';

import { FONT_STACKS } from '../../model/element-model';
import { entityColumnGap, entityNameColumnX, entityTypeColumnX } from '../../model/entity-layout';

const FONT = FONT_STACKS.SANS;

function markerText(column: EntityColumn): string {
  if (column.pk && column.fk) return 'PK\nFK';
  if (column.pk) return 'PK';
  if (column.fk) return 'FK';
  return '';
}

/**
 * ER entity: a header with the (bold) table name, then one row per column with a PK/FK marker, the column name (bold
 * for primary keys) and its type, left-aligned in a second column. Clipped text ends with an ellipsis.
 */
export function EntityBody({ element, hideText }: { element: EntityElement; hideText: boolean }) {
  const { width, height } = element;
  const p = element.properties;
  const layout = entityLayout(p.fontSize);
  const nameX = entityNameColumnX(p.fontSize);
  const typeX = entityTypeColumnX(element);
  const nameWidth = Math.max(0, typeX - nameX - entityColumnGap(p.fontSize) / 2);
  const typeWidth = Math.max(0, width - layout.padding - typeX);
  const text = { fontFamily: FONT, wrap: 'none', ellipsis: true, listening: false } as const;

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
      {hideText ? null : (
        <Text
          {...text}
          x={layout.padding}
          width={Math.max(0, width - layout.padding * 2)}
          height={layout.headerHeight}
          verticalAlign="middle"
          text={p.name}
          fill={p.textColor}
          fontSize={p.fontSize}
          fontStyle="bold"
          perfectDrawEnabled={false}
        />
      )}
      <Line
        points={[0, layout.headerHeight, width, layout.headerHeight]}
        stroke={p.strokeColor}
        strokeWidth={1}
        listening={false}
        perfectDrawEnabled={false}
      />
      {p.columns.length === 0 ? (
        <Text
          {...text}
          x={layout.padding}
          y={layout.headerHeight}
          width={Math.max(0, width - layout.padding * 2)}
          height={layout.rowHeight}
          verticalAlign="middle"
          text="No columns"
          fill={p.textColor}
          opacity={0.5}
          fontSize={p.fontSize}
          fontStyle="italic"
          perfectDrawEnabled={false}
        />
      ) : null}
      {p.columns.map((column, index) => {
        const top = layout.headerHeight + index * layout.rowHeight;
        const marker = markerText(column);
        const both = column.pk && column.fk;
        return (
          <Fragment key={column.id}>
            {index > 0 ? (
              <Line
                points={[0, top, width, top]}
                stroke={p.strokeColor}
                strokeWidth={1}
                opacity={0.25}
                listening={false}
                perfectDrawEnabled={false}
              />
            ) : null}
            {marker ? (
              <Text
                {...text}
                x={layout.padding}
                y={top}
                width={layout.markerWidth}
                height={layout.rowHeight}
                align="left"
                verticalAlign="middle"
                ellipsis={false}
                text={marker}
                fill={p.textColor}
                opacity={0.7}
                fontSize={p.fontSize * (both ? 0.55 : 0.7)}
                fontStyle="bold"
                lineHeight={1}
                perfectDrawEnabled={false}
              />
            ) : null}
            <Text
              {...text}
              x={nameX}
              y={top}
              width={nameWidth}
              height={layout.rowHeight}
              verticalAlign="middle"
              text={column.name}
              fill={p.textColor}
              fontSize={p.fontSize}
              fontStyle={column.pk ? 'bold' : 'normal'}
              perfectDrawEnabled={false}
            />
            <Text
              {...text}
              x={typeX}
              y={top}
              width={typeWidth}
              height={layout.rowHeight}
              verticalAlign="middle"
              text={column.type}
              fill={p.textColor}
              opacity={0.7}
              fontSize={p.fontSize}
              perfectDrawEnabled={false}
            />
          </Fragment>
        );
      })}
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
