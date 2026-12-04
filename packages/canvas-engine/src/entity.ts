import type { Point, Rect } from './types.js';

/** Layout metrics of an ER entity, all derived from the font size (spec: "Geometry (canvas engine)"). */
export interface EntityLayout {
  headerHeight: number;
  rowHeight: number;
  /** Horizontal padding inside the entity. */
  padding: number;
  /** Width of the PK/FK marker column. */
  markerWidth: number;
}

export function entityLayout(fontSize: number): EntityLayout {
  return {
    headerHeight: fontSize * 2.2,
    rowHeight: fontSize * 2,
    padding: 10,
    markerWidth: fontSize * 1.6,
  };
}

/** Entity height: header plus the rows (at least one row's height when there are no columns). */
export function entityHeight(fontSize: number, rowCount: number): number {
  const layout = entityLayout(fontSize);
  return layout.headerHeight + Math.max(rowCount, 1) * layout.rowHeight;
}

/** World rectangle of a column row (entities are never rotated). */
export function entityRowRect(box: Rect, fontSize: number, index: number): Rect {
  const layout = entityLayout(fontSize);
  return {
    x: box.x,
    y: box.y + layout.headerHeight + index * layout.rowHeight,
    width: box.width,
    height: layout.rowHeight,
  };
}

/** Row index, `'header'`, or null (outside the entity or on the empty-state row) for a world point. */
export function entityRowAt(
  box: Rect,
  fontSize: number,
  rowCount: number,
  point: Point,
): number | 'header' | null {
  if (point.x < box.x || point.x > box.x + box.width) return null;
  const layout = entityLayout(fontSize);
  const local = point.y - box.y;
  if (local < 0) return null;
  if (local < layout.headerHeight) return 'header';
  const index = Math.floor((local - layout.headerHeight) / layout.rowHeight);
  return index >= 0 && index < rowCount ? index : null;
}
