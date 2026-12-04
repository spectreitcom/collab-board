import type { EntityElement } from '@board/contracts';
import { Button } from '@board/ui/components/button';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';

import {
  addEntityColumn,
  deleteEntityColumn,
  moveEntityColumn,
  updateEntityColumn,
} from '../../model/entity-commands';

const ICON_BUTTON =
  'grid size-6 place-items-center rounded-md border outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-3.5';

/** Columns of the selected entity: PK / FK flags, reorder, add and delete. Names and types are edited on the board. */
export function EntityColumns({
  element,
  disabled = false,
}: {
  element: EntityElement;
  disabled?: boolean;
}) {
  const { columns } = element.properties;
  return (
    <div className="grid gap-1.5">
      {columns.length === 0 ? (
        <p className="text-xs text-muted-foreground">No columns.</p>
      ) : (
        <ul className="grid gap-1">
          {columns.map((column, index) => {
            const label = column.name || `column ${index + 1}`;
            return (
              <li key={column.id} className="grid gap-0.5 rounded-md border p-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-medium" title={label}>
                    {column.name || <span className="text-muted-foreground">unnamed</span>}
                  </span>
                  <span className="truncate text-xs text-muted-foreground" title={column.type}>
                    {column.type}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      aria-label={`Primary key ${label}`}
                      checked={column.pk}
                      disabled={disabled}
                      onChange={(event) =>
                        updateEntityColumn(element.id, column.id, { pk: event.target.checked })
                      }
                    />
                    PK
                  </label>
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      aria-label={`Foreign key ${label}`}
                      checked={column.fk}
                      disabled={disabled}
                      onChange={(event) =>
                        updateEntityColumn(element.id, column.id, { fk: event.target.checked })
                      }
                    />
                    FK
                  </label>
                  <span className="ml-auto flex gap-1">
                    <button
                      type="button"
                      aria-label={`Move up ${label}`}
                      title="Move up"
                      className={ICON_BUTTON}
                      disabled={disabled || index === 0}
                      onClick={() => moveEntityColumn(element.id, column.id, -1)}
                    >
                      <ArrowUp />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move down ${label}`}
                      title="Move down"
                      className={ICON_BUTTON}
                      disabled={disabled || index === columns.length - 1}
                      onClick={() => moveEntityColumn(element.id, column.id, 1)}
                    >
                      <ArrowDown />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete column ${label}`}
                      title="Delete column"
                      className={ICON_BUTTON}
                      disabled={disabled}
                      onClick={() => deleteEntityColumn(element.id, column.id)}
                    >
                      <Trash2 />
                    </button>
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Button
        size="sm"
        variant="outline"
        disabled={disabled}
        onClick={() => addEntityColumn(element.id, null)}
      >
        <Plus aria-hidden />
        Add column
      </Button>
    </div>
  );
}
