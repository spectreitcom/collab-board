import type { CanvasElement } from '@board/contracts';
import { ELEMENT_MIN_SIZE } from '@board/contracts';
import { resizeKeepingRatio, rotateAroundCenter } from '@board/canvas-engine';
import { Button } from '@board/ui/components/button';
import { cn } from '@board/ui/lib/utils';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  Copy,
  Lock,
  LockOpen,
  Trash2,
} from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';

import {
  deleteSelection,
  duplicateSelection,
  reorderSelection,
  setSelectionLocked,
  updateElements,
  updateSelection,
} from '../../model/editor-commands';
import {
  colorPropertyOf,
  currentColor,
  SHAPE_FILLS,
  STICKY_COLORS,
  TEXT_COLORS,
  toBox,
} from '../../model/element-model';
import { useCanvasStore, useSelectionStore } from '../../stores';

/** Contextual properties for the selection (spec section 26). Hidden on read-only boards. */
export function PropertiesPanel() {
  const canEdit = useCanvasStore((s) => s.session?.canEdit ?? false);
  const selectedIds = useSelectionStore((s) => s.selectedIds);
  const selected = useCanvasStore(
    useShallow((s) =>
      selectedIds.map((id) => s.elements[id]).filter((e): e is CanvasElement => e !== undefined),
    ),
  );
  if (!canEdit || selected.length === 0) return null;

  const allLocked = selected.every((e) => e.locked);
  const single = selected.length === 1 ? selected[0]! : null;

  return (
    <aside
      aria-label="Properties"
      className="grid w-60 gap-4 rounded-xl border bg-background p-3 text-sm shadow-sm"
    >
      <p className="font-medium">
        {single ? 'Selected element' : `${selected.length} elements selected`}
      </p>
      {allLocked ? (
        <p className="text-muted-foreground">Locked elements cannot be edited.</p>
      ) : (
        <>
          <ColorSection elements={selected} />
          <OpacitySection elements={selected} />
          {single ? <GeometrySection key={single.id} element={single} /> : null}
          <Section title="Arrange">
            <div className="grid grid-cols-4 gap-1">
              <IconButton label="Bring to front" onClick={() => reorderSelection('front')}>
                <ArrowUpToLine />
              </IconButton>
              <IconButton label="Bring forward" onClick={() => reorderSelection('forward')}>
                <ArrowUp />
              </IconButton>
              <IconButton label="Send backward" onClick={() => reorderSelection('backward')}>
                <ArrowDown />
              </IconButton>
              <IconButton label="Send to back" onClick={() => reorderSelection('back')}>
                <ArrowDownToLine />
              </IconButton>
            </div>
          </Section>
        </>
      )}
      <div className="flex flex-wrap gap-1.5">
        <Button variant="outline" size="sm" onClick={() => setSelectionLocked(!allLocked)}>
          {allLocked ? <LockOpen aria-hidden /> : <Lock aria-hidden />}
          {allLocked ? 'Unlock' : 'Lock'}
        </Button>
        <Button variant="outline" size="sm" onClick={duplicateSelection} title="Duplicate (Ctrl D)">
          <Copy aria-hidden />
          Duplicate
        </Button>
        {allLocked ? null : (
          <Button
            variant="outline"
            size="sm"
            className="text-destructive"
            onClick={deleteSelection}
            title="Delete (Delete)"
          >
            <Trash2 aria-hidden />
            Delete
          </Button>
        )}
      </div>
    </aside>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-2">
      <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
      {children}
    </section>
  );
}

function IconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="grid h-8 place-items-center rounded-md border outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 [&_svg]:size-4"
    >
      {children}
    </button>
  );
}

function ColorSection({ elements }: { elements: CanvasElement[] }) {
  const first = elements[0]!;
  const palette =
    first.type === 'STICKY_NOTE'
      ? STICKY_COLORS
      : first.type === 'TEXT'
        ? TEXT_COLORS
        : SHAPE_FILLS;
  const current = currentColor(first);
  const title =
    first.type === 'STICKY_NOTE' ? 'Background' : first.type === 'TEXT' ? 'Text colour' : 'Fill';

  return (
    <Section title={title}>
      <div role="radiogroup" aria-label={title} className="flex flex-wrap gap-1.5">
        {palette.map((color) => (
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={current === color}
            aria-label={color === 'transparent' ? 'No fill' : color}
            onClick={() =>
              updateSelection((element) => ({
                properties: { [colorPropertyOf(element)]: color },
              }))
            }
            className={cn(
              'size-6 rounded-full border outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
              current === color && 'ring-2 ring-primary ring-offset-1',
              color === 'transparent' &&
                'bg-[linear-gradient(135deg,transparent_45%,#ef4444_45%,#ef4444_55%,transparent_55%)]',
            )}
            style={color === 'transparent' ? undefined : { background: color }}
          />
        ))}
      </div>
    </Section>
  );
}

function OpacitySection({ elements }: { elements: CanvasElement[] }) {
  const id = useId();
  const value = Math.round(elements[0]!.opacity * 100);
  return (
    <Section title="Opacity">
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="range"
          min={0}
          max={100}
          value={value}
          aria-label="Opacity"
          className="flex-1 accent-primary"
          onChange={(event) => updateSelection({ opacity: Number(event.target.value) / 100 })}
        />
        <span className="w-10 text-right tabular-nums text-muted-foreground">{value}%</span>
      </div>
    </Section>
  );
}

function NumberField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: number;
  onCommit: (value: number) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const parsed = Number(draft);
    setDraft(null);
    if (Number.isFinite(parsed)) onCommit(parsed);
  };
  return (
    <label htmlFor={id} className="grid gap-1 text-xs text-muted-foreground">
      {label}
      <input
        id={id}
        type="number"
        inputMode="decimal"
        value={draft ?? String(Math.round(value))}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit();
          if (event.key === 'Escape') setDraft(null);
        }}
        className="h-8 w-full rounded-md border bg-transparent px-2 text-sm text-foreground tabular-nums outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      />
    </label>
  );
}

function GeometrySection({ element }: { element: CanvasElement }) {
  const [keepRatio, setKeepRatio] = useState(false);
  const min = ELEMENT_MIN_SIZE[element.type];
  const resize = (change: { width?: number; height?: number }) => {
    const size = keepRatio
      ? resizeKeepingRatio(element, change, min)
      : { width: change.width ?? element.width, height: change.height ?? element.height };
    updateElements({ [element.id]: size });
  };

  return (
    <Section title="Position and size">
      <div className="grid grid-cols-2 gap-2">
        <NumberField
          label="X"
          value={element.x}
          onCommit={(x) => updateElements({ [element.id]: { x } })}
        />
        <NumberField
          label="Y"
          value={element.y}
          onCommit={(y) => updateElements({ [element.id]: { y } })}
        />
        <NumberField label="Width" value={element.width} onCommit={(width) => resize({ width })} />
        <NumberField
          label="Height"
          value={element.height}
          onCommit={(height) => resize({ height })}
        />
        <NumberField
          label="Rotation"
          value={element.rotation}
          onCommit={(rotation) =>
            updateElements({ [element.id]: rotateAroundCenter(toBox(element), rotation) })
          }
        />
      </div>
      <label className="flex items-center gap-2 text-xs">
        <input
          type="checkbox"
          checked={keepRatio}
          onChange={(event) => setKeepRatio(event.target.checked)}
          className="accent-primary"
        />
        Keep aspect ratio
      </label>
    </Section>
  );
}
