import type { CanvasElement } from '@board/contracts';
import { type Rect, unionRects, worldToScreen } from '@board/canvas-engine';
import { cn } from '@board/ui/lib/utils';
import { Copy, Group, Lock, LockOpen, Trash2, Ungroup } from 'lucide-react';
import type { PointerEvent, ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';

import {
  canGroupSelection,
  canUngroupSelection,
  groupSelection,
  ungroupSelection,
} from '../../model/arrange-commands';
import {
  deleteSelection,
  duplicateSelection,
  setSelectionLocked,
  updateSelection,
} from '../../model/editor-commands';
import { colorPropertyOf, currentColor, paletteFor } from '../../model/element-model';
import { isEffectivelyLocked, occupiedRect } from '../../model/hierarchy';
import { useCanvasStore, useSelectionStore, useToolStore, useViewportStore } from '../../stores';

/** Gap between the selection and the toolbar, in screen pixels (clear of the transformer's rotation handle). */
const GAP = 66;
/** Gap below the selection: clears the bottom next-step "+" handle (16-36 px below the edge) plus a margin. */
const GAP_BELOW = 44;
const HEIGHT = 40;
const MAX_SWATCHES = 6;

/** Clicks keep focus on the canvas, so keyboard shortcuts keep working. */
const keepFocus = (event: PointerEvent) => event.preventDefault();

function selectionBounds(
  elements: Readonly<Record<string, CanvasElement>>,
  ids: readonly string[],
): Rect | null {
  return unionRects(ids.map((id) => occupiedRect(elements, id)).filter((r) => r !== null));
}

/**
 * Floating contextual toolbar (spec 26): quick actions above the selection — colour, duplicate, delete, lock and
 * group. Hidden while a gesture is in progress or text is edited. ("Add comment" arrives with comments, Phase 8.)
 */
export function FloatingToolbar() {
  const canEdit = useCanvasStore((s) => s.session?.canEdit ?? false);
  const selectedIds = useSelectionStore((s) => s.selectedIds);
  const idle = useToolStore((s) => s.interaction.mode === 'IDLE');
  const selected = useCanvasStore(
    useShallow((s) =>
      selectedIds.map((id) => s.elements[id]).filter((e): e is CanvasElement => e !== undefined),
    ),
  );
  const bounds = useCanvasStore(
    useShallow((s) => {
      const rect = selectionBounds(s.elements, selectedIds);
      return rect ? [rect.x, rect.y, rect.width, rect.height] : null;
    }),
  );
  const allLocked = useCanvasStore((s) =>
    selectedIds.every((id) => isEffectivelyLocked(s.elements, id)),
  );
  const viewport = useViewportStore((s) => s.viewport);
  const screen = useViewportStore((s) => s.screen);
  if (!canEdit || !idle || selected.length === 0 || !bounds) return null;

  const [x, y, width, height] = bounds as [number, number, number, number];
  const topLeft = worldToScreen({ x, y }, viewport);
  const bottom = worldToScreen({ x, y: y + height }, viewport).y;
  const centre = topLeft.x + (width * viewport.zoom) / 2;
  // Above the selection; below it when there is no room at the top.
  const top = topLeft.y - GAP - HEIGHT >= 8 ? topLeft.y - GAP - HEIGHT : bottom + GAP_BELOW;
  if (top > screen.height || centre < -200 || centre > screen.width + 200) return null;

  const first = selected[0]!;
  const property = colorPropertyOf(first);
  const palette = allLocked || !property ? [] : paletteFor(first).slice(0, MAX_SWATCHES);
  const color = currentColor(first);

  return (
    <div
      role="toolbar"
      aria-label="Selection actions"
      className="absolute z-10 flex h-10 -translate-x-1/2 items-center gap-0.5 rounded-xl border bg-background px-1 shadow-md"
      style={{ left: Math.min(Math.max(centre, 160), screen.width - 160), top }}
    >
      {palette.length > 0 ? (
        <>
          <div role="radiogroup" aria-label="Colour" className="flex items-center gap-1 px-1">
            {palette.map((swatch) => (
              <button
                key={swatch}
                type="button"
                role="radio"
                aria-checked={color === swatch}
                aria-label={swatch === 'transparent' ? 'No fill' : swatch}
                onPointerDown={keepFocus}
                onClick={() =>
                  updateSelection((element) => {
                    const key = colorPropertyOf(element);
                    return key ? { properties: { [key]: swatch } } : {};
                  })
                }
                className={cn(
                  'size-5 rounded-full border outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                  color === swatch && 'ring-2 ring-primary ring-offset-1',
                  swatch === 'transparent' &&
                    'bg-[linear-gradient(135deg,transparent_45%,#ef4444_45%,#ef4444_55%,transparent_55%)]',
                )}
                style={swatch === 'transparent' ? undefined : { background: swatch }}
              />
            ))}
          </div>
          <Divider />
        </>
      ) : null}
      {allLocked ? null : (
        <Action label="Duplicate (Ctrl D)" onClick={duplicateSelection}>
          <Copy />
        </Action>
      )}
      {!allLocked && canGroupSelection() ? (
        <Action label="Group (Ctrl G)" onClick={() => groupSelection()}>
          <Group />
        </Action>
      ) : null}
      {!allLocked && canUngroupSelection() ? (
        <Action label="Ungroup (Ctrl Shift G)" onClick={ungroupSelection}>
          <Ungroup />
        </Action>
      ) : null}
      <Action label={allLocked ? 'Unlock' : 'Lock'} onClick={() => setSelectionLocked(!allLocked)}>
        {allLocked ? <LockOpen /> : <Lock />}
      </Action>
      {allLocked ? null : (
        <Action label="Delete (Delete)" onClick={deleteSelection} destructive>
          <Trash2 />
        </Action>
      )}
    </div>
  );
}

function Divider() {
  return <span aria-hidden className="mx-0.5 h-5 w-px bg-border" />;
}

function Action({
  label,
  onClick,
  destructive = false,
  children,
}: {
  label: string;
  onClick: () => void;
  destructive?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label.replace(/ \(.*\)$/, '')}
      title={label}
      onPointerDown={keepFocus}
      onClick={onClick}
      className={cn(
        'grid size-8 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 [&_svg]:size-4',
        destructive && 'hover:text-destructive',
      )}
    >
      {children}
    </button>
  );
}
