import type { UmlClassElement, UmlClassMember, UmlClassSection } from '@board/contracts';
import {
  type Point,
  type Rect,
  umlClassHitAt,
  umlClassLayout,
  umlClassRowRect,
  type UmlClassShape,
} from '@board/canvas-engine';

import type { UmlClassEditTarget } from '../stores';

/** What the class geometry is derived from. */
export function umlClassShape(element: UmlClassElement): UmlClassShape {
  const p = element.properties;
  return {
    fontSize: p.fontSize,
    stereotype: p.stereotype !== '',
    attributes: p.attributes.length,
    methods: p.methods.length,
  };
}

/** A member with its compartment and index, or null when the class has no member with that id. */
export function findUmlMember(
  element: UmlClassElement,
  memberId: string,
): { section: UmlClassSection; index: number; member: UmlClassMember } | null {
  for (const section of ['attributes', 'methods'] as const) {
    const index = element.properties[section].findIndex((m) => m.id === memberId);
    if (index >= 0) return { section, index, member: element.properties[section][index]! };
  }
  return null;
}

/** Members in drawing order: attributes, then methods. */
export function umlMembersInOrder(element: UmlClassElement): UmlClassMember[] {
  return [...element.properties.attributes, ...element.properties.methods];
}

/** The header, a member (by id), an empty spot in a compartment, or null outside the class. */
export type UmlClassPointHit = 'name' | { memberId: string } | { section: UmlClassSection } | null;

export function umlClassPartAt(element: UmlClassElement, point: Point): UmlClassPointHit {
  const hit = umlClassHitAt(element, umlClassShape(element), point);
  if (hit === null) return null;
  if (hit === 'header') return 'name';
  const member = element.properties[hit.section][hit.index];
  return member ? { memberId: member.id } : { section: hit.section };
}

/** World rectangle where the edited text sits: the name line, or a member line inside the padding (null otherwise). */
export function umlClassTargetRect(
  element: UmlClassElement,
  target: UmlClassEditTarget,
): Rect | null {
  const shape = umlClassShape(element);
  const layout = umlClassLayout(shape);
  if (target !== 'name' && !('memberId' in target)) return null;
  if (target === 'name') {
    return {
      x: element.x + layout.padding,
      y: element.y + layout.stereotypeHeight,
      width: Math.max(0, element.width - layout.padding * 2),
      height: layout.nameHeight,
    };
  }
  const found = findUmlMember(element, target.memberId);
  if (!found) return null;
  const row = umlClassRowRect(element, shape, found.section, found.index);
  return {
    x: row.x + layout.padding,
    y: row.y,
    width: Math.max(0, row.width - layout.padding * 2),
    height: row.height,
  };
}
