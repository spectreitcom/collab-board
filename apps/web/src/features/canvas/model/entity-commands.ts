import { ENTITY_MAX_COLUMNS, type EntityColumn, type EntityElement } from '@board/contracts';
import { entityHeight } from '@board/canvas-engine';

import { breakUndoMerge } from '../history/history-store';
import { useCanvasStore } from '../stores';
import { canEdit, updateElements } from './editor-commands';
import { newEntityColumnId } from './element-model';

/** One undo step of its own: never merged with the edits before or after it (spec: undo granularity). */
function commit(patches: Parameters<typeof updateElements>[0]): void {
  breakUndoMerge();
  updateElements(patches);
  breakUndoMerge();
}

type ColumnCellPatch = Partial<Pick<EntityColumn, 'name' | 'type' | 'pk' | 'fk'>>;

function entityOf(id: string): EntityElement | null {
  if (!canEdit()) return null;
  const element = useCanvasStore.getState().elements[id];
  return element?.type === 'ENTITY' ? element : null;
}

/** One change (= one undo step) that sets the columns and the height derived from them. */
function writeColumns(entity: EntityElement, columns: EntityColumn[]): void {
  commit({
    [entity.id]: {
      properties: { columns },
      height: entityHeight(entity.properties.fontSize, columns.length),
    },
  });
}

export function renameEntity(id: string, name: string): void {
  const entity = entityOf(id);
  if (!entity || entity.properties.name === name) return;
  commit({ [id]: { properties: { name } } });
}

export function updateEntityColumn(id: string, columnId: string, patch: ColumnCellPatch): void {
  const entity = entityOf(id);
  if (!entity || !entity.properties.columns.some((c) => c.id === columnId)) return;
  writeColumns(
    entity,
    entity.properties.columns.map((c) => (c.id === columnId ? { ...c, ...patch } : c)),
  );
}

/** Inserts an empty column after `afterColumnId` (or at the end) and returns its id; '' when nothing was added. */
export function addEntityColumn(id: string, afterColumnId: string | null): string {
  const entity = entityOf(id);
  if (!entity) return '';
  const { columns } = entity.properties;
  if (columns.length >= ENTITY_MAX_COLUMNS) return '';
  const after = afterColumnId === null ? -1 : columns.findIndex((c) => c.id === afterColumnId);
  if (afterColumnId !== null && after < 0) return '';
  const column: EntityColumn = {
    id: newEntityColumnId(),
    name: '',
    type: '',
    pk: false,
    fk: false,
  };
  const next = [...columns];
  next.splice(after < 0 ? next.length : after + 1, 0, column);
  writeColumns(entity, next);
  return column.id;
}

export function deleteEntityColumn(id: string, columnId: string): void {
  const entity = entityOf(id);
  if (!entity || !entity.properties.columns.some((c) => c.id === columnId)) return;
  writeColumns(
    entity,
    entity.properties.columns.filter((c) => c.id !== columnId),
  );
}

export function moveEntityColumn(id: string, columnId: string, direction: -1 | 1): void {
  const entity = entityOf(id);
  if (!entity) return;
  const next = [...entity.properties.columns];
  const from = next.findIndex((c) => c.id === columnId);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= next.length) return;
  [next[from], next[to]] = [next[to]!, next[from]!];
  writeColumns(entity, next);
}

export function setEntityFontSize(id: string, size: EntityElement['properties']['fontSize']): void {
  const entity = entityOf(id);
  if (!entity || entity.properties.fontSize === size) return;
  commit({
    [id]: {
      properties: { fontSize: size },
      height: entityHeight(size, entity.properties.columns.length),
    },
  });
}
