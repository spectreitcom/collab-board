import type {
  Activation,
  Arrowhead,
  CanvasElement,
  ConnectorElement,
  ConnectorLabelSlot,
  EntityElement,
  FrameElement,
  FreehandElement,
  GroupElement,
  ImageElement,
  LifelineElement,
  LinkElement,
  TextElement,
  UmlClassElement,
} from '@board/contracts';
import {
  ArrowheadSchema,
  CONNECTOR_LABEL_MAX_LENGTH,
  CONNECTOR_LABEL_SLOTS,
  connectorLabel,
  ELEMENT_MIN_SIZE,
  FRAME_TITLE_MAX_LENGTH,
  LIFELINE_MAX_ACTIVATIONS,
  UML_STEREOTYPE_MAX_LENGTH,
} from '@board/contracts';
import { resizeKeepingRatio, rotateAroundCenter } from '@board/canvas-engine';
import { Button } from '@board/ui/components/button';
import { Select } from '@board/ui/components/select';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  Copy,
  Group,
  Ungroup,
  ExternalLink,
  Lock,
  LockOpen,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';

import {
  alignSelection,
  canAlignSelection,
  canDistributeSelection,
  canGroupSelection,
  canUngroupSelection,
  distributeSelection,
  groupSelection,
  ungroupSelection,
} from '../../model/arrange-commands';
import {
  commitConnectorLabel,
  deleteSelection,
  duplicateSelection,
  refreshFrameMembership,
  reorderSelection,
  setSelectionLocked,
  translateElements,
  updateElements,
  updateSelection,
  updateTextAppearance,
} from '../../model/editor-commands';
import {
  colorPropertyOf,
  currentColor,
  ELEMENT_LABEL,
  FONT_SIZES,
  hasDerivedHeight,
  isNeverRotated,
  paletteFor,
  textAppearance,
  toBox,
} from '../../model/element-model';
import { setEntityFontSize } from '../../model/entity-commands';
import {
  addActivation,
  deleteActivation,
  setLifelineFontSize,
  setLifelineKind,
  updateActivation,
} from '../../model/lifeline-commands';
import {
  isOnLifeline,
  MESSAGE_KIND_STYLE,
  type MessageKind,
  messageKindOf,
} from '../../model/lifeline-layout';
import {
  setUmlClassAbstract,
  setUmlClassFontSize,
  setUmlClassStereotype,
} from '../../model/uml-class-commands';
import { useCanvasStore, useMediaStore, useSelectionStore } from '../../stores';
import { EntityColumns } from './entity-columns';
import { PoolLanes } from './pool-lanes';
import { UmlClassMembers } from './uml-class-members';
import {
  ChoiceGroup,
  ColorSwatches,
  Section,
  StrokeWidthChoice,
  TextStyleControls,
} from './style-controls';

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
        {single
          ? `Selected ${ELEMENT_LABEL[single.type].toLowerCase()}`
          : `${selected.length} elements selected`}
      </p>
      {allLocked ? (
        <p className="text-muted-foreground">Locked elements cannot be edited.</p>
      ) : (
        <>
          <ColorSection elements={selected} />
          {single ? <TypeSection element={single} /> : null}
          <OpacitySection elements={selected} />
          {single && single.type !== 'CONNECTOR' && single.type !== 'GROUP' ? (
            <GeometrySection key={single.id} element={single} />
          ) : null}
          <StructureSection count={selected.length} />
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

function IconButton({
  label,
  onClick,
  disabled = false,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="grid h-8 place-items-center rounded-md border outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4"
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
  headerColor: 'Header',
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
      <ColorSwatches
        label={title}
        palette={palette}
        value={current}
        onChange={(color) =>
          updateSelection((element) => {
            const key = colorPropertyOf(element);
            return key ? { properties: { [key]: color } } : {};
          })
        }
      />
    </Section>
  );
}

const MESSAGE_KIND_OPTIONS: ReadonlyArray<{ value: MessageKind | 'other'; label: string }> = [
  { value: 'synchronous', label: 'Synchronous' },
  { value: 'asynchronous', label: 'Asynchronous' },
  { value: 'reply', label: 'Reply' },
];

function ConnectorSection({ element }: { element: ConnectorElement }) {
  const p = element.properties;
  const set = (properties: Partial<ConnectorElement['properties']>) =>
    updateElements({ [element.id]: { properties } });
  const message = useCanvasStore(
    (s) => isOnLifeline(p.source, s.elements) || isOnLifeline(p.target, s.elements),
  );
  return (
    <Section title="Line">
      {message ? (
        <ChoiceGroup
          label="Message kind"
          value={messageKindOf(p) ?? 'other'}
          options={MESSAGE_KIND_OPTIONS}
          onChange={(kind) => {
            if (kind !== 'other') set(MESSAGE_KIND_STYLE[kind]);
          }}
        />
      ) : null}
      <ChoiceGroup
        label="Line shape"
        value={p.routing}
        options={[
          { value: 'straight', label: 'Straight' },
          { value: 'orthogonal', label: 'Elbow' },
          { value: 'curved', label: 'Curved' },
        ]}
        onChange={(routing) => set({ routing })}
      />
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
      <div className="grid grid-cols-2 gap-2">
        <ArrowheadSelect
          label="Start"
          value={p.startArrowhead}
          onChange={(startArrowhead) => set({ startArrowhead })}
        />
        <ArrowheadSelect
          label="End"
          value={p.endArrowhead}
          onChange={(endArrowhead) => set({ endArrowhead })}
        />
      </div>
      {CONNECTOR_LABEL_SLOTS.map((slot) => (
        <ConnectorLabelInput key={slot} element={element} slot={slot} />
      ))}
    </Section>
  );
}

const ARROWHEAD_GROUPS: ReadonlyArray<{
  label: string;
  options: ReadonlyArray<{ value: Arrowhead; label: string }>;
}> = [
  {
    label: 'General',
    options: [
      { value: 'none', label: 'None' },
      { value: 'arrow', label: 'Arrow' },
      { value: 'open-arrow', label: 'Open arrow' },
      { value: 'circle', label: 'Circle' },
    ],
  },
  {
    label: 'UML',
    options: [
      { value: 'triangle', label: 'Inheritance' },
      { value: 'diamond', label: 'Aggregation' },
      { value: 'diamond-filled', label: 'Composition' },
    ],
  },
  {
    label: 'ER',
    options: [
      { value: 'er-one', label: 'One' },
      { value: 'er-only-one', label: 'Exactly one' },
      { value: 'er-zero-or-one', label: 'Zero or one' },
      { value: 'er-many', label: 'Many' },
      { value: 'er-one-or-many', label: 'One or many' },
      { value: 'er-zero-or-many', label: 'Zero or many' },
    ],
  },
];

function ArrowheadSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Arrowhead;
  onChange: (value: Arrowhead) => void;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className="grid gap-1 text-xs text-muted-foreground">
      {label}
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(ArrowheadSchema.parse(event.target.value))}
        className="h-8 w-full rounded-md border bg-transparent px-1 text-sm text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        {ARROWHEAD_GROUPS.map((group) => (
          <optgroup key={group.label} label={group.label}>
            {group.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

const LABEL_SLOT_TITLE: Record<ConnectorLabelSlot, string> = {
  start: 'Start label',
  middle: 'Middle label',
  end: 'End label',
};

function ConnectorLabelInput({
  element,
  slot,
}: {
  element: ConnectorElement;
  slot: ConnectorLabelSlot;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    commitConnectorLabel(element.id, slot, draft);
    setDraft(null);
  };
  return (
    <label htmlFor={id} className="grid gap-1 text-xs text-muted-foreground">
      {LABEL_SLOT_TITLE[slot]}
      <input
        id={id}
        value={draft ?? connectorLabel(element.properties, slot)}
        maxLength={CONNECTOR_LABEL_MAX_LENGTH}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit();
        }}
        className="h-8 w-full rounded-md border bg-transparent px-2 text-sm text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      />
    </label>
  );
}

function StrokeSection({ element }: { element: FreehandElement }) {
  return (
    <Section title="Stroke">
      <StrokeWidthChoice
        tool={element.properties.tool}
        value={element.properties.strokeWidth}
        onChange={(strokeWidth) =>
          updateElements({ [element.id]: { properties: { strokeWidth } } })
        }
      />
    </Section>
  );
}

function TextSection({ element }: { element: TextElement }) {
  return (
    <Section title="Text">
      <TextStyleControls
        value={textAppearance(element.properties)}
        onChange={(patch) => updateTextAppearance([element.id], patch)}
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

function EntitySection({ element }: { element: EntityElement }) {
  return (
    <>
      <Section title="Entity">
        <FontSizeSelect
          value={element.properties.fontSize}
          onChange={(size) => setEntityFontSize(element.id, size)}
        />
      </Section>
      <Section title="Columns">
        <EntityColumns element={element} />
      </Section>
    </>
  );
}

function FontSizeSelect({ value, onChange }: { value: number; onChange: (size: number) => void }) {
  const id = useId();
  const sizes = (FONT_SIZES as readonly number[]).includes(value)
    ? FONT_SIZES
    : [...FONT_SIZES, value].sort((a, b) => a - b);
  return (
    <label htmlFor={id} className="grid gap-1 text-xs text-muted-foreground">
      Font size
      <Select
        id={id}
        value={String(value)}
        className="h-9 text-foreground"
        onChange={(event) => onChange(Number(event.target.value))}
      >
        {sizes.map((size) => (
          <option key={size} value={size}>
            {size}
          </option>
        ))}
      </Select>
    </label>
  );
}

function StereotypeField({ element }: { element: UmlClassElement }) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    setUmlClassStereotype(element.id, draft);
  };
  return (
    <label htmlFor={id} className="grid gap-1 text-xs text-muted-foreground">
      Stereotype
      <input
        id={id}
        value={draft ?? element.properties.stereotype}
        placeholder="e.g. interface"
        maxLength={UML_STEREOTYPE_MAX_LENGTH}
        spellCheck={false}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit();
          if (event.key === 'Escape') setDraft(null);
        }}
        className="h-8 w-full rounded-md border bg-transparent px-2 text-sm text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      />
    </label>
  );
}

function UmlClassSection({ element }: { element: UmlClassElement }) {
  return (
    <>
      <Section title="Class">
        <StereotypeField key={element.id} element={element} />
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={element.properties.abstract}
            onChange={(event) => setUmlClassAbstract(element.id, event.target.checked)}
            className="accent-primary"
          />
          Abstract (name in italics)
        </label>
        <FontSizeSelect
          value={element.properties.fontSize}
          onChange={(size) => setUmlClassFontSize(element.id, size)}
        />
      </Section>
      <Section title="Attributes">
        <UmlClassMembers key={`${element.id}:a`} element={element} section="attributes" />
      </Section>
      <Section title="Methods">
        <UmlClassMembers key={`${element.id}:m`} element={element} section="methods" />
      </Section>
    </>
  );
}

function ActivationRow({ element, bar }: { element: LifelineElement; bar: Activation }) {
  return (
    <div className="flex items-end gap-2">
      <NumberField
        label="Top"
        value={bar.top}
        onCommit={(top) => updateActivation(element.id, bar.id, { top })}
      />
      <NumberField
        label="Height"
        value={bar.height}
        onCommit={(height) => updateActivation(element.id, bar.id, { height })}
      />
      <Button
        variant="ghost"
        size="icon"
        aria-label="Delete activation"
        title="Delete activation"
        onClick={() => deleteActivation(element.id, bar.id)}
      >
        <Trash2 />
      </Button>
    </div>
  );
}

function LifelineSection({ element }: { element: LifelineElement }) {
  const p = element.properties;
  return (
    <>
      <Section title="Lifeline">
        <ChoiceGroup
          label="Lifeline head"
          value={p.kind}
          options={[
            { value: 'object', label: 'Object' },
            { value: 'actor', label: 'Actor' },
          ]}
          onChange={(kind) => setLifelineKind(element.id, kind)}
        />
        <FontSizeSelect
          value={p.fontSize}
          onChange={(size) => setLifelineFontSize(element.id, size)}
        />
      </Section>
      <Section title="Activations">
        {p.activations.map((bar) => (
          <ActivationRow key={bar.id} element={element} bar={bar} />
        ))}
        <Button
          variant="outline"
          size="sm"
          disabled={p.activations.length >= LIFELINE_MAX_ACTIVATIONS}
          onClick={() => addActivation(element.id)}
        >
          <Plus /> Add activation
        </Button>
      </Section>
    </>
  );
}

function TypeSection({ element }: { element: CanvasElement }) {
  switch (element.type) {
    case 'CONNECTOR':
      return <ConnectorSection key={element.id} element={element} />;
    case 'FREEHAND':
      return <StrokeSection element={element} />;
    case 'IMAGE':
      return <ImageSection key={element.id} element={element} />;
    case 'LINK':
      return <LinkSection element={element} />;
    case 'FRAME':
      return <FrameSection key={element.id} element={element} />;
    case 'GROUP':
      return <GroupSection element={element} />;
    case 'TEXT':
      return <TextSection element={element} />;
    case 'STICKY_NOTE':
    case 'RECTANGLE':
    case 'ELLIPSE':
    case 'DIAMOND':
    case 'TRIANGLE':
    case 'TERMINATOR':
    case 'PARALLELOGRAM':
    case 'SUBPROCESS':
    case 'PREPARATION':
    case 'FINAL_STATE':
    case 'INTERMEDIATE_EVENT':
    case 'GATEWAY_EXCLUSIVE':
    case 'GATEWAY_PARALLEL':
    case 'GATEWAY_INCLUSIVE':
      return null;
    case 'ENTITY':
      return <EntitySection element={element} />;
    case 'UML_CLASS':
      return <UmlClassSection element={element} />;
    case 'LIFELINE':
      return <LifelineSection element={element} />;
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
  const frame = element.type === 'FRAME';
  // An entity's or class's height is derived from its rows, so only its width is editable.
  const entity = hasDerivedHeight(element.type);
  const neverRotated = isNeverRotated(element.type);
  const resize = (change: { width?: number; height?: number }) => {
    const size = keepRatio
      ? resizeKeepingRatio(element, change, min)
      : { width: change.width ?? element.width, height: change.height ?? element.height };
    updateElements({ [element.id]: size });
    if (frame) refreshFrameMembership();
  };
  // Frames move with their members.
  const move = (x: number, y: number) =>
    translateElements([element.id], x - element.x, y - element.y);

  return (
    <Section title="Position and size">
      <div className="grid grid-cols-2 gap-2">
        <NumberField label="X" value={element.x} onCommit={(x) => move(x, element.y)} />
        <NumberField label="Y" value={element.y} onCommit={(y) => move(element.x, y)} />
        <NumberField label="Width" value={element.width} onCommit={(width) => resize({ width })} />
        {entity ? null : (
          <NumberField
            label="Height"
            value={element.height}
            onCommit={(height) => resize({ height })}
          />
        )}
        {frame || neverRotated ? null : (
          <NumberField
            label="Rotation"
            value={element.rotation}
            onCommit={(rotation) =>
              updateElements({ [element.id]: rotateAroundCenter(toBox(element), rotation) })
            }
          />
        )}
      </div>
      {entity ? null : (
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={keepRatio}
            onChange={(event) => setKeepRatio(event.target.checked)}
            className="accent-primary"
          />
          Keep aspect ratio
        </label>
      )}
    </Section>
  );
}

function FrameSection({ element }: { element: FrameElement }) {
  const { lanes } = element.properties;
  return (
    <>
      <FrameTitleSection element={element} />
      {lanes ? (
        <Section title="Lanes">
          <PoolLanes element={{ ...element, properties: { ...element.properties, lanes } }} />
        </Section>
      ) : null}
    </>
  );
}

function FrameTitleSection({ element }: { element: FrameElement }) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    updateElements({
      [element.id]: { properties: { title: draft.trim().slice(0, FRAME_TITLE_MAX_LENGTH) } },
    });
    setDraft(null);
  };
  return (
    <Section title={element.properties.lanes ? 'Pool' : 'Frame'}>
      <label htmlFor={id} className="grid gap-1 text-xs text-muted-foreground">
        Title
        <input
          id={id}
          value={draft ?? element.properties.title}
          maxLength={FRAME_TITLE_MAX_LENGTH}
          placeholder="Frame"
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

function GroupSection({ element }: { element: GroupElement }) {
  const members = useCanvasStore(
    (s) => Object.values(s.elements).filter((e) => e.parentId === element.id).length,
  );
  return (
    <Section title="Group">
      <p className="text-xs text-muted-foreground">
        {members === 1 ? '1 element' : `${members} elements`} — double-click one to select it.
      </p>
    </Section>
  );
}

/** Grouping, alignment and distribution (spec 10.10). Re-rendered with the selection. */
function StructureSection({ count }: { count: number }) {
  // Recomputed when the selection or its elements change (the panel re-renders then).
  const group = canGroupSelection();
  const ungroup = canUngroupSelection();
  const align = canAlignSelection();
  const distribute = canDistributeSelection();
  if (count === 0 || (!group && !ungroup && !align)) return null;
  return (
    <Section title="Group and align">
      {group || ungroup ? (
        <div className="flex flex-wrap gap-1.5">
          {group ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => groupSelection()}
              title="Group (Ctrl G)"
            >
              <Group aria-hidden />
              Group
            </Button>
          ) : null}
          {ungroup ? (
            <Button
              variant="outline"
              size="sm"
              onClick={ungroupSelection}
              title="Ungroup (Ctrl Shift G)"
            >
              <Ungroup aria-hidden />
              Ungroup
            </Button>
          ) : null}
        </div>
      ) : null}
      {align ? (
        <div className="grid grid-cols-4 gap-1">
          <IconButton label="Align left" onClick={() => alignSelection('left')}>
            <AlignStartVertical />
          </IconButton>
          <IconButton label="Align centre" onClick={() => alignSelection('center')}>
            <AlignCenterVertical />
          </IconButton>
          <IconButton label="Align right" onClick={() => alignSelection('right')}>
            <AlignEndVertical />
          </IconButton>
          <IconButton
            label="Distribute horizontally"
            disabled={!distribute}
            onClick={() => distributeSelection('horizontal')}
          >
            <AlignHorizontalSpaceAround />
          </IconButton>
          <IconButton label="Align top" onClick={() => alignSelection('top')}>
            <AlignStartHorizontal />
          </IconButton>
          <IconButton label="Align middle" onClick={() => alignSelection('middle')}>
            <AlignCenterHorizontal />
          </IconButton>
          <IconButton label="Align bottom" onClick={() => alignSelection('bottom')}>
            <AlignEndHorizontal />
          </IconButton>
          <IconButton
            label="Distribute vertically"
            disabled={!distribute}
            onClick={() => distributeSelection('vertical')}
          >
            <AlignVerticalSpaceAround />
          </IconButton>
        </div>
      ) : null}
    </Section>
  );
}
