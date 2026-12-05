import type { UmlClassElement } from '@board/contracts';

import type { UmlClassEditTarget } from '../stores';
import { findUmlMember, umlMembersInOrder } from './uml-class-layout';

export type UmlClassEditKey = 'Tab' | 'ShiftTab';

/**
 * Where Tab / Shift+Tab go from `target` (spec "Typing on the board"): through the name, then the attributes, then
 * the methods. Null closes the editor (Tab after the last member, Shift+Tab on the name, or a missing member).
 */
export function nextUmlClassTarget(
  element: UmlClassElement,
  target: 'name' | { memberId: string },
  key: UmlClassEditKey,
): UmlClassEditTarget | null {
  const order = umlMembersInOrder(element);
  if (target === 'name') {
    if (key === 'ShiftTab') return null;
    const first = order[0];
    return first ? { memberId: first.id } : null;
  }
  const index = order.findIndex((m) => m.id === target.memberId);
  if (index < 0) return null;
  if (key === 'Tab') {
    const next = order[index + 1];
    return next ? { memberId: next.id } : null;
  }
  const previous = order[index - 1];
  return previous ? { memberId: previous.id } : 'name';
}

/** Where Backspace in an empty member goes after deleting it: the previous member of its compartment, or the name. */
export function targetAfterDeleting(
  element: UmlClassElement,
  memberId: string,
): UmlClassEditTarget {
  const found = findUmlMember(element, memberId);
  if (!found) return 'name';
  const previous = element.properties[found.section][found.index - 1];
  return previous ? { memberId: previous.id } : 'name';
}
