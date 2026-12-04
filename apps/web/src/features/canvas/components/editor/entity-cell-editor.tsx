import { ENTITY_TEXT_MAX_LENGTH, type EntityElement } from '@board/contracts';
import { type Viewport, worldToScreen } from '@board/canvas-engine';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';

import { FONT_STACKS } from '../../model/element-model';
import {
  addEntityColumn,
  deleteEntityColumn,
  renameEntity,
  updateEntityColumn,
} from '../../model/entity-commands';
import {
  type EntityEditKey,
  nextEntityTarget,
  shouldDeleteOnBackspace,
} from '../../model/entity-keyboard';
import { entityCellRect } from '../../model/entity-layout';
import {
  editingEntity,
  type EntityEditTarget,
  IDLE,
  useCanvasStore,
  useToolStore,
  useViewportStore,
} from '../../stores';

function targetKey(elementId: string, target: EntityEditTarget): string {
  return target === 'name' ? `${elementId}:name` : `${elementId}:${target.columnId}:${target.cell}`;
}

function storedValue(element: EntityElement, target: EntityEditTarget): string | null {
  if (target === 'name') return element.properties.name;
  const column = element.properties.columns.find((c) => c.id === target.columnId);
  return column ? column[target.cell] : null;
}

/**
 * In-place editor for an entity's name or one column cell (spec "Editing on the board"): an input over the cell; Tab /
 * Shift+Tab / Enter commit and move, Escape and clicking outside commit and close. Each committed cell is one undo
 * step through the entity commands.
 */
export function EntityCellEditor() {
  const editing = useToolStore((s) => editingEntity(s.interaction));
  const element = useCanvasStore((s) => (editing ? s.elements[editing.elementId] : undefined));
  const viewport = useViewportStore((s) => s.viewport);
  const entity = element?.type === 'ENTITY' ? element : null;
  const valid = editing !== null && entity !== null && storedValue(entity, editing.target) !== null;

  // The entity or the edited column was removed (by a collaborator, or undo): stop editing.
  useEffect(() => {
    if (editing && !valid) {
      const tools = useToolStore.getState();
      if (tools.interaction === editing) tools.setInteraction(IDLE);
    }
  }, [editing, valid]);

  if (!editing || !entity || !valid) return null;
  return (
    <CellInput
      key={targetKey(entity.id, editing.target)}
      element={entity}
      target={editing.target}
      viewport={viewport}
    />
  );
}

function CellInput({
  element,
  target,
  viewport,
}: {
  element: EntityElement;
  target: EntityEditTarget;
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

  /** Commits the cell (only when it changed: one undo step) and never again for this input. */
  const commit = (): EntityElement | null => {
    if (done.current) return null;
    done.current = true;
    if (target === 'name') {
      renameEntity(element.id, value);
    } else {
      const current = useCanvasStore.getState().elements[element.id];
      const column =
        current?.type === 'ENTITY'
          ? current.properties.columns.find((c) => c.id === target.columnId)
          : undefined;
      if (column && column[target.cell] !== value) {
        updateEntityColumn(element.id, target.columnId, { [target.cell]: value });
      }
    }
    const latest = useCanvasStore.getState().elements[element.id];
    return latest?.type === 'ENTITY' ? latest : null;
  };

  /** Edits `next`, or closes the editor when it is null (unless another editor already took over). */
  const goTo = (next: EntityEditTarget | null) => {
    const tools = useToolStore.getState();
    const editing = editingEntity(tools.interaction);
    if (!editing || editing.elementId !== element.id) return;
    tools.setInteraction(
      next ? { mode: 'EDITING_ENTITY', elementId: element.id, target: next } : IDLE,
    );
  };

  const move = (key: EntityEditKey) => {
    const latest = commit();
    const step = latest ? nextEntityTarget(latest, target, key) : null;
    if (!step) return goTo(null);
    if (step.addAfter === undefined) return goTo(step.target);
    // Enter on the last row: the new column is its own undo step; at the column limit just close.
    const added = addEntityColumn(element.id, step.addAfter);
    goTo(added ? { columnId: added, cell: 'name' } : null);
  };

  const deleteColumn = (columnId: string) => {
    done.current = true;
    const index = element.properties.columns.findIndex((c) => c.id === columnId);
    const previous = element.properties.columns[index - 1];
    deleteEntityColumn(element.id, columnId);
    goTo(previous ? { columnId: previous.id, cell: 'name' } : 'name');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Tab') {
      event.preventDefault();
      move(event.shiftKey ? 'ShiftTab' : 'Tab');
    } else if (event.key === 'Enter') {
      event.preventDefault();
      move('Enter');
    } else if (event.key === 'Escape') {
      event.preventDefault();
      commit();
      goTo(null);
    } else if (event.key === 'Backspace' && value === '' && target !== 'name') {
      const column = element.properties.columns.find((c) => c.id === target.columnId);
      if (target.cell === 'name' && column && shouldDeleteOnBackspace({ ...column, name: '' })) {
        event.preventDefault();
        deleteColumn(column.id);
      }
    }
  };

  const rect = entityCellRect(element, target);
  if (!rect) return null;
  const zoom = viewport.zoom;
  const origin = worldToScreen({ x: rect.x, y: rect.y }, viewport);
  const p = element.properties;
  const column = target === 'name' ? null : p.columns.find((c) => c.id === target.columnId);
  const bold = target === 'name' || (target.cell === 'name' && column?.pk === true);
  const label =
    target === 'name' ? 'Entity name' : target.cell === 'name' ? 'Column name' : 'Column type';

  return (
    <input
      ref={ref}
      aria-label={label}
      value={value}
      maxLength={ENTITY_TEXT_MAX_LENGTH}
      spellCheck={false}
      autoComplete="off"
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => {
        // Already committed by a key that moved or closed the editor.
        if (done.current) return;
        commit();
        goTo(null);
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
        fontWeight: bold ? 'bold' : 'normal',
        color: p.textColor,
        background: target === 'name' ? p.headerColor : p.fillColor,
      }}
    />
  );
}
