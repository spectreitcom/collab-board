import type { EntityElement } from '@board/contracts';
import {
  entityHeight,
  entityLayout,
  entityRowAt,
  entityRowRect,
  type Point,
  type Rect,
} from '@board/canvas-engine';

import { type EntityEditTarget, useCanvasStore } from '../stores';

import { measureText } from '../utils/text-measure';
import { textInsets } from './element-model';

/** Width of `text` drawn at `fontSize` (world units). */
export type MeasureText = (text: string, fontSize: number) => number;

const measureCache = new Map<string, number>();

/** Width of a column name as the canvas draws it (bold, so PK rows fit too); cached per text and size. */
const measureColumnName: MeasureText = (text, fontSize) => {
  const key = `${fontSize}\u0000${text}`;
  const cached = measureCache.get(key);
  if (cached !== undefined) return cached;
  const padding = textInsets('TEXT', 0, 0).x;
  const width = Math.max(
    0,
    measureText({ text, fontFamily: 'SANS', fontSize, fontWeight: 'bold' }).width - padding * 2,
  );
  if (measureCache.size > 2_000) measureCache.clear();
  measureCache.set(key, width);
  return width;
};

/** Gap between the widest name and the type column. */
export function entityColumnGap(fontSize: number): number {
  return fontSize;
}

/** Local x where the name column starts (after the padding and the PK/FK marker column). */
export function entityNameColumnX(fontSize: number): number {
  const layout = entityLayout(fontSize);
  return layout.padding + layout.markerWidth;
}

/**
 * Local x of the type column: after the widest measured column name plus a gap, so all types are left-aligned. It
 * never leaves the type column less than a third of the entity, and the name column at least two em wide.
 */
export function entityTypeColumnX(
  element: EntityElement,
  measure: MeasureText = measureColumnName,
): number {
  const { fontSize, columns } = element.properties;
  const start = entityNameColumnX(fontSize);
  const widest = columns.reduce((max, column) => Math.max(max, measure(column.name, fontSize)), 0);
  const natural = start + widest + entityColumnGap(fontSize);
  const minimum = start + fontSize * 2;
  const maximum = (element.width * 2) / 3;
  return Math.max(minimum, Math.min(natural, maximum));
}

/** The header, a row's name or type cell, or null (outside the entity or on the empty-state row). */
export function entityCellAt(
  element: EntityElement,
  point: Point,
  measure: MeasureText = measureColumnName,
): { row: number; cell: 'name' | 'type' } | 'header' | null {
  const { fontSize, columns } = element.properties;
  const hit = entityRowAt(element, fontSize, columns.length, point);
  if (hit === null || hit === 'header') return hit;
  const local = point.x - element.x;
  return { row: hit, cell: local < entityTypeColumnX(element, measure) ? 'name' : 'type' };
}

/** Id of the column whose row is under `point`; null on the header, the empty-state row or outside. */
export function entityColumnAt(element: EntityElement, point: Point): string | null {
  const { fontSize, columns } = element.properties;
  const hit = entityRowAt(element, fontSize, columns.length, point);
  return typeof hit === 'number' ? (columns[hit]?.id ?? null) : null;
}

/** Column under `point` on the canvas element `elementId`; null when it is not an entity row. */
export function columnAt(elementId: string, point: Point): string | null {
  const element = useCanvasStore.getState().elements[elementId];
  return element?.type === 'ENTITY' ? entityColumnAt(element, point) : null;
}

/**
 * World rectangle of an editable cell, matching where the canvas draws its text: the header inside the padding, a
 * row's name cell up to half the gap before the type column, or its type cell. Null for a missing column.
 */
export function entityCellRect(
  element: EntityElement,
  target: EntityEditTarget,
  measure: MeasureText = measureColumnName,
): Rect | null {
  const { fontSize, columns } = element.properties;
  const layout = entityLayout(fontSize);
  if (target === 'name') {
    return {
      x: element.x + layout.padding,
      y: element.y,
      width: Math.max(0, element.width - layout.padding * 2),
      height: layout.headerHeight,
    };
  }
  const index = columns.findIndex((c) => c.id === target.columnId);
  if (index < 0) return null;
  const row = entityRowRect(element, fontSize, index);
  const nameX = entityNameColumnX(fontSize);
  const typeX = entityTypeColumnX(element, measure);
  return target.cell === 'name'
    ? {
        x: element.x + nameX,
        y: row.y,
        width: Math.max(0, typeX - nameX - entityColumnGap(fontSize) / 2),
        height: row.height,
      }
    : {
        x: element.x + typeX,
        y: row.y,
        width: Math.max(0, element.width - layout.padding - typeX),
        height: row.height,
      };
}

/** The entity with its height derived from the font size and the column count. */
export function withEntityHeight(element: EntityElement): EntityElement {
  const height = entityHeight(element.properties.fontSize, element.properties.columns.length);
  return height === element.height ? element : { ...element, height };
}
