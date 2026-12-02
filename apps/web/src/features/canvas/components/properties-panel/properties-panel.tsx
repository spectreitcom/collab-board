import type {
  CanvasElement,
  ConnectorElement,
  FreehandElement,
  ImageElement,
  LinkElement,
} from '@board/contracts';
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
  ExternalLink,
  Lock,
  LockOpen,
  Play,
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
import { colorPropertyOf, currentColor, paletteFor, toBox } from '../../model/element-model';
import { useCanvasStore, useMediaStore, useSelectionStore } from '../../stores';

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
      className="grid w-60 gap-4 rounded-xl border bg-background p-3 text-sm shadow-sm [&>*]:min-w-0"
    >
      <p className="font-medium">
        {single ? 'Selected element' : `${selected.length} elements selected`}
      </p>
      {allLocked ? (
        <p className="text-muted-foreground">Locked elements cannot be edited.</p>
      ) : (
        <>
          <ColorSection elements={selected} />
          {single ? <TypeSection element={single} /> : null}
          <OpacitySection elements={selected} />
          {single && single.type !== 'CONNECTOR' ? (
            <GeometrySection key={single.id} element={single} />
          ) : null}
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
    <section className="grid min-w-0 gap-2">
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

const COLOR_TITLE: Record<NonNullable<ReturnType<typeof colorPropertyOf>>, string> = {
  backgroundColor: 'Background',
  color: 'Text colour',
  fillColor: 'Fill',
  strokeColor: 'Colour',
};

function ColorSection({ elements }: { elements: CanvasElement[] }) {
  const first = elements[0]!;
  const property = colorPropertyOf(first);
  const palette = paletteFor(first);
  if (!property || palette.length === 0) return null;
  const current = currentColor(first);
  const title = COLOR_TITLE[property];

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
              updateSelection((element) => {
                const key = colorPropertyOf(element);
                return key ? { properties: { [key]: color } } : {};
              })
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

function ChoiceGroup<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            'h-8 flex-1 rounded-md border px-2 text-xs outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50',
            value === option.value && 'border-primary bg-primary/10 text-primary',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function ConnectorSection({ element }: { element: ConnectorElement }) {
  const p = element.properties;
  const set = (properties: Partial<ConnectorElement['properties']>) =>
    updateElements({ [element.id]: { properties } });
  return (
    <Section title="Line">
      <ChoiceGroup
        label="Line style"
        value={p.strokeStyle}
        options={[
          { value: 'solid', label: 'Solid' },
          { value: 'dashed', label: 'Dashed' },
          { value: 'dotted', label: 'Dotted' },
        ]}
        onChange={(strokeStyle) => set({ strokeStyle })}
      />
      <ChoiceGroup
        label="Line width"
        value={p.strokeWidth}
        options={[
          { value: 1, label: 'Thin' },
          { value: 2, label: 'Medium' },
          { value: 4, label: 'Thick' },
        ]}
        onChange={(strokeWidth) => set({ strokeWidth })}
      />
      <div className="flex gap-3 text-xs">
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            className="accent-primary"
            checked={p.startArrowhead === 'arrow'}
            onChange={(event) => set({ startArrowhead: event.target.checked ? 'arrow' : 'none' })}
          />
          Start arrow
        </label>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            className="accent-primary"
            checked={p.endArrowhead === 'arrow'}
            onChange={(event) => set({ endArrowhead: event.target.checked ? 'arrow' : 'none' })}
          />
          End arrow
        </label>
      </div>
    </Section>
  );
}

function StrokeSection({ element }: { element: FreehandElement }) {
  const options =
    element.properties.tool === 'highlighter'
      ? [
          { value: 12, label: 'Thin' },
          { value: 20, label: 'Medium' },
          { value: 32, label: 'Thick' },
        ]
      : [
          { value: 2, label: 'Thin' },
          { value: 3, label: 'Medium' },
          { value: 6, label: 'Thick' },
        ];
  return (
    <Section title="Stroke">
      <ChoiceGroup
        label="Stroke width"
        value={element.properties.strokeWidth}
        options={options}
        onChange={(strokeWidth) =>
          updateElements({ [element.id]: { properties: { strokeWidth } } })
        }
      />
    </Section>
  );
}

function ImageSection({ element }: { element: ImageElement }) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    updateElements({ [element.id]: { properties: { alt: draft.slice(0, 500) } } });
    setDraft(null);
  };
  return (
    <Section title="Image">
      <label htmlFor={id} className="grid gap-1 text-xs text-muted-foreground">
        Alternative text
        <input
          id={id}
          value={draft ?? element.properties.alt}
          maxLength={500}
          placeholder="Describe the image"
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commit();
          }}
          className="h-8 w-full rounded-md border bg-transparent px-2 text-sm text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        />
      </label>
    </Section>
  );
}

function LinkSection({ element }: { element: LinkElement }) {
  const p = element.properties;
  return (
    <Section title={p.embed ? 'Video' : 'Link'}>
      <p className="truncate text-xs text-muted-foreground" title={p.url}>
        {p.url}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {p.embed ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => useMediaStore.getState().play(element.id)}
          >
            <Play aria-hidden />
            Play video
          </Button>
        ) : null}
        <Button size="sm" variant="outline" asChild>
          <a href={p.url} target="_blank" rel="noopener noreferrer">
            <ExternalLink aria-hidden />
            Open link
          </a>
        </Button>
      </div>
    </Section>
  );
}

function TypeSection({ element }: { element: CanvasElement }) {
  switch (element.type) {
    case 'CONNECTOR':
      return <ConnectorSection element={element} />;
    case 'FREEHAND':
      return <StrokeSection element={element} />;
    case 'IMAGE':
      return <ImageSection key={element.id} element={element} />;
    case 'LINK':
      return <LinkSection element={element} />;
    case 'STICKY_NOTE':
    case 'TEXT':
    case 'RECTANGLE':
    case 'ELLIPSE':
    case 'DIAMOND':
    case 'TRIANGLE':
      return null;
  }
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
