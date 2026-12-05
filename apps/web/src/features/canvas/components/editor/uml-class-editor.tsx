import {
  UML_CLASS_NAME_MAX_LENGTH,
  UML_MEMBER_TEXT_MAX_LENGTH,
  type UmlClassElement,
} from '@board/contracts';
import { type Viewport, worldToScreen } from '@board/canvas-engine';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';

import { FONT_STACKS } from '../../model/element-model';
import {
  addUmlMember,
  deleteUmlMember,
  renameUmlClass,
  updateUmlMember,
} from '../../model/uml-class-commands';
import { nextUmlClassTarget, targetAfterDeleting } from '../../model/uml-class-keyboard';
import { findUmlMember, umlClassTargetRect } from '../../model/uml-class-layout';
import {
  editingUmlClass,
  IDLE,
  type UmlClassEditTarget,
  useCanvasStore,
  useToolStore,
  useViewportStore,
} from '../../stores';

type LineTarget = 'name' | { memberId: string };

function isLineTarget(target: UmlClassEditTarget): target is LineTarget {
  return target === 'name' || 'memberId' in target;
}

function storedValue(element: UmlClassElement, target: LineTarget): string | null {
  if (target === 'name') return element.properties.name;
  return findUmlMember(element, target.memberId)?.member.text ?? null;
}

function latestClass(id: string): UmlClassElement | null {
  const element = useCanvasStore.getState().elements[id];
  return element?.type === 'UML_CLASS' ? element : null;
}

/** Edits `next` in the class `id`, or closes the editor when it is null (unless another editor took over). */
function goTo(id: string, next: UmlClassEditTarget | null): void {
  const tools = useToolStore.getState();
  const editing = editingUmlClass(tools.interaction);
  if (!editing || editing.elementId !== id) return;
  tools.setInteraction(next ? { mode: 'EDITING_UML_CLASS', elementId: id, target: next } : IDLE);
}

/**
 * In-place editor for a UML class's name or one member line (spec "Typing on the board"): Enter on a non-empty member
 * adds the next member below it, Enter on an empty member deletes it and closes; Tab / Shift+Tab move through the
 * name and all members; Backspace in an empty member deletes it; Escape and clicking outside commit and close.
 */
export function UmlClassEditor() {
  const editing = useToolStore((s) => editingUmlClass(s.interaction));
  const element = useCanvasStore((s) => (editing ? s.elements[editing.elementId] : undefined));
  const viewport = useViewportStore((s) => s.viewport);
  const umlClass = element?.type === 'UML_CLASS' ? element : null;
  const target = editing?.target ?? null;
  const inserting = target !== null && !isLineTarget(target) ? target : null;
  const valid =
    editing !== null &&
    umlClass !== null &&
    (inserting !== null ||
      (target !== null && isLineTarget(target) && storedValue(umlClass, target) !== null));

  // A new member to insert: create it (its own undo step), then edit it; at the limit just close.
  useEffect(() => {
    if (!editing || !inserting) return;
    // Only once per insert request (StrictMode runs effects twice before the interaction changes).
    if (useToolStore.getState().interaction !== editing) return;
    const added = addUmlMember(editing.elementId, inserting.insertInto, inserting.after);
    goTo(editing.elementId, added ? { memberId: added } : null);
  }, [editing, inserting]);

  // The class or the edited member was removed (by a collaborator, or undo): stop editing.
  useEffect(() => {
    if (editing && !valid) {
      const tools = useToolStore.getState();
      if (tools.interaction === editing) tools.setInteraction(IDLE);
    }
  }, [editing, valid]);

  if (!editing || !umlClass || !valid || !target || !isLineTarget(target)) return null;
  return (
    <LineInput
      key={target === 'name' ? `${umlClass.id}:name` : `${umlClass.id}:${target.memberId}`}
      element={umlClass}
      target={target}
      viewport={viewport}
    />
  );
}

function LineInput({
  element,
  target,
  viewport,
}: {
  element: UmlClassElement;
  target: LineTarget;
  viewport: Viewport;
}) {
  const [value, setValue] = useState(storedValue(element, target) ?? '');
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);

  useEffect(() => {
    // preventScroll: the container is overflow-hidden, and a scrolled-away canvas would show blank space.
    ref.current?.focus({ preventScroll: true });
    ref.current?.select();
  }, []);

  /** Commits the line (only when it changed: one undo step) and never again for this input. */
  const commit = (): UmlClassElement | null => {
    if (done.current) return latestClass(element.id);
    done.current = true;
    if (target === 'name') renameUmlClass(element.id, value);
    else updateUmlMember(element.id, target.memberId, { text: value });
    return latestClass(element.id);
  };

  /** Deletes the (empty) member being edited and continues at `next`. */
  const deleteMember = (memberId: string, next: UmlClassEditTarget | null) => {
    done.current = true;
    deleteUmlMember(element.id, memberId);
    goTo(element.id, next);
  };

  /** Escape or clicking outside: commits and closes; an empty member is removed instead (it would be a blank line). */
  const close = () => {
    if (target !== 'name' && value.trim() === '') deleteMember(target.memberId, null);
    else {
      commit();
      goTo(element.id, null);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Tab') {
      event.preventDefault();
      const latest = commit();
      goTo(
        element.id,
        latest ? nextUmlClassTarget(latest, target, event.shiftKey ? 'ShiftTab' : 'Tab') : null,
      );
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (target === 'name') {
        commit();
        goTo(element.id, null);
        return;
      }
      if (value.trim() === '') {
        deleteMember(target.memberId, null);
        return;
      }
      const latest = commit();
      const found = latest ? findUmlMember(latest, target.memberId) : null;
      goTo(element.id, found ? { insertInto: found.section, after: target.memberId } : null);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Backspace' && value === '' && target !== 'name') {
      event.preventDefault();
      const latest = latestClass(element.id);
      deleteMember(target.memberId, latest ? targetAfterDeleting(latest, target.memberId) : null);
    }
  };

  const rect = umlClassTargetRect(element, target);
  if (!rect) return null;
  const zoom = viewport.zoom;
  const origin = worldToScreen({ x: rect.x, y: rect.y }, viewport);
  const p = element.properties;
  const member = target === 'name' ? null : findUmlMember(element, target.memberId)?.member;
  const label = target === 'name' ? 'Class name' : 'Class member';

  return (
    <input
      ref={ref}
      aria-label={label}
      value={value}
      maxLength={target === 'name' ? UML_CLASS_NAME_MAX_LENGTH : UML_MEMBER_TEXT_MAX_LENGTH}
      spellCheck={false}
      autoComplete="off"
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => {
        // Already committed by a key that moved or closed the editor.
        if (!done.current) close();
      }}
      onKeyDown={onKeyDown}
      className="absolute m-0 rounded-[1px] border-0 p-0 outline-2 outline-blue-600"
      style={{
        left: origin.x,
        top: origin.y,
        width: rect.width * zoom,
        height: rect.height * zoom,
        fontSize: p.fontSize * zoom,
        fontFamily: FONT_STACKS.SANS,
        fontWeight: target === 'name' ? 'bold' : 'normal',
        fontStyle: target === 'name' && p.abstract ? 'italic' : 'normal',
        textAlign: target === 'name' ? 'center' : 'left',
        textDecoration: member?.static ? 'underline' : 'none',
        color: p.textColor,
        background: target === 'name' ? p.headerColor : p.fillColor,
      }}
    />
  );
}
