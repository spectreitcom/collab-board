import type { Point, Rect } from './types.js';

/** What a UML class's geometry depends on (plain numbers: the engine knows no contract types). */
export interface UmlClassShape {
  fontSize: number;
  /** Whether a stereotype line is drawn above the name. */
  stereotype: boolean;
  attributes: number;
  methods: number;
}

export type UmlClassSectionId = 'attributes' | 'methods';

/** Layout of a UML class, local to its box (top = 0); all derived from the font size and the member counts. */
export interface UmlClassLayout {
  /** Horizontal padding inside the class. */
  padding: number;
  /** Height of the stereotype line (0 without a stereotype). */
  stereotypeHeight: number;
  nameHeight: number;
  /** Stereotype + name. */
  headerHeight: number;
  rowHeight: number;
  /** Space above and below the rows of a non-empty compartment. */
  sectionPadding: number;
  sections: Record<UmlClassSectionId, { top: number; height: number; rows: number }>;
  height: number;
}

export function umlClassLayout(shape: UmlClassShape): UmlClassLayout {
  const { fontSize } = shape;
  const stereotypeHeight = shape.stereotype ? fontSize * 1.2 : 0;
  const nameHeight = fontSize * 2.2;
  const headerHeight = stereotypeHeight + nameHeight;
  const rowHeight = fontSize * 1.6;
  const sectionPadding = fontSize * 0.3;
  const emptyHeight = fontSize * 0.8;
  const sectionHeight = (rows: number) =>
    rows > 0 ? rows * rowHeight + sectionPadding * 2 : emptyHeight;
  const attributesHeight = sectionHeight(shape.attributes);
  const methodsTop = headerHeight + attributesHeight;
  const methodsHeight = sectionHeight(shape.methods);
  return {
    padding: 10,
    stereotypeHeight,
    nameHeight,
    headerHeight,
    rowHeight,
    sectionPadding,
    sections: {
      attributes: { top: headerHeight, height: attributesHeight, rows: shape.attributes },
      methods: { top: methodsTop, height: methodsHeight, rows: shape.methods },
    },
    height: methodsTop + methodsHeight,
  };
}

export function umlClassHeight(shape: UmlClassShape): number {
  return umlClassLayout(shape).height;
}

/** The header, a member row (`index` ≥ 0), or a compartment outside its rows (`index` = -1). */
export type UmlClassHit = 'header' | { section: UmlClassSectionId; index: number };

/** What is under a world point of a class (classes are never rotated); null outside. */
export function umlClassHitAt(box: Rect, shape: UmlClassShape, point: Point): UmlClassHit | null {
  if (point.x < box.x || point.x > box.x + box.width) return null;
  const layout = umlClassLayout(shape);
  const local = point.y - box.y;
  if (local < 0 || local > layout.height) return null;
  if (local < layout.headerHeight) return 'header';
  const section: UmlClassSectionId = local < layout.sections.methods.top ? 'attributes' : 'methods';
  const { top, rows } = layout.sections[section];
  const index = Math.floor((local - top - layout.sectionPadding) / layout.rowHeight);
  return { section, index: rows > 0 && index >= 0 && index < rows ? index : -1 };
}

/** World rectangle of a member row. */
export function umlClassRowRect(
  box: Rect,
  shape: UmlClassShape,
  section: UmlClassSectionId,
  index: number,
): Rect {
  const layout = umlClassLayout(shape);
  return {
    x: box.x,
    y: box.y + layout.sections[section].top + layout.sectionPadding + index * layout.rowHeight,
    width: box.width,
    height: layout.rowHeight,
  };
}
