import {
  UML_CLASS_MAX_MEMBERS,
  type UmlClassElement,
  type UmlClassMember,
  type UmlClassProperties,
  type UmlClassSection,
} from '@board/contracts';

import { breakUndoMerge } from '../history/history-store';
import { useCanvasStore } from '../stores';
import { canEdit, updateElements } from './editor-commands';
import { derivedHeightOf, newUmlMemberId } from './element-model';
import { findUmlMember } from './uml-class-layout';

/** One undo step of its own: never merged with the edits before or after it (as for entity columns). */
function commit(element: UmlClassElement, patch: Partial<UmlClassProperties>): void {
  const properties = { ...element.properties, ...patch };
  breakUndoMerge();
  updateElements({
    [element.id]: { properties: patch, height: derivedHeightOf('UML_CLASS', properties)! },
  });
  breakUndoMerge();
}

function classOf(id: string): UmlClassElement | null {
  if (!canEdit()) return null;
  const element = useCanvasStore.getState().elements[id];
  return element?.type === 'UML_CLASS' ? element : null;
}

export function renameUmlClass(id: string, name: string): void {
  const element = classOf(id);
  if (!element || element.properties.name === name) return;
  commit(element, { name });
}

export function setUmlClassStereotype(id: string, stereotype: string): void {
  const element = classOf(id);
  const next = stereotype.trim();
  if (!element || element.properties.stereotype === next) return;
  commit(element, { stereotype: next });
}

export function setUmlClassAbstract(id: string, abstract: boolean): void {
  const element = classOf(id);
  if (!element || element.properties.abstract === abstract) return;
  commit(element, { abstract });
}

export function setUmlClassFontSize(id: string, fontSize: number): void {
  const element = classOf(id);
  if (!element || element.properties.fontSize === fontSize) return;
  commit(element, { fontSize });
}

export function updateUmlMember(
  id: string,
  memberId: string,
  patch: Partial<Pick<UmlClassMember, 'text' | 'static'>>,
): void {
  const element = classOf(id);
  const found = element ? findUmlMember(element, memberId) : null;
  if (!element || !found) return;
  const { section } = found;
  const next = { ...found.member, ...patch };
  if (next.text === found.member.text && next.static === found.member.static) return;
  commit(element, {
    [section]: element.properties[section].map((m) => (m.id === memberId ? next : m)),
  });
}

/**
 * Inserts an empty member into `section`, after `afterMemberId` (null: at the end), and returns its id; '' when
 * nothing was added (missing class or member, or the compartment is full).
 */
export function addUmlMember(
  id: string,
  section: UmlClassSection,
  afterMemberId: string | null,
): string {
  const element = classOf(id);
  if (!element) return '';
  const members = element.properties[section];
  if (members.length >= UML_CLASS_MAX_MEMBERS) return '';
  const after =
    afterMemberId === null ? members.length - 1 : members.findIndex((m) => m.id === afterMemberId);
  if (afterMemberId !== null && after < 0) return '';
  const member: UmlClassMember = { id: newUmlMemberId(), text: '', static: false };
  const next = [...members];
  next.splice(after + 1, 0, member);
  commit(element, { [section]: next });
  return member.id;
}

export function deleteUmlMember(id: string, memberId: string): void {
  const element = classOf(id);
  const found = element ? findUmlMember(element, memberId) : null;
  if (!element || !found) return;
  commit(element, {
    [found.section]: element.properties[found.section].filter((m) => m.id !== memberId),
  });
}

/** Moves a member up or down within its compartment. */
export function moveUmlMember(id: string, memberId: string, direction: -1 | 1): void {
  const element = classOf(id);
  const found = element ? findUmlMember(element, memberId) : null;
  if (!element || !found) return;
  const next = [...element.properties[found.section]];
  const to = found.index + direction;
  if (to < 0 || to >= next.length) return;
  [next[found.index], next[to]] = [next[to]!, next[found.index]!];
  commit(element, { [found.section]: next });
}
