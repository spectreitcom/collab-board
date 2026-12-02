import {
  type MindMapTopic,
  TOPIC_FONT_SIZE_MAX,
  TOPIC_FONT_SIZE_MIN,
  type TopicShape,
  type TopicStyle,
} from '@board/contracts';
import { contrastRatio, type ResolvedStyle } from '@board/mindmap-engine';
import { Select } from '@board/ui/components/select';
import { cn } from '@board/ui/lib/utils';
import { Bold, Italic } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { resetTopicStyle, updateMapSettings, updateTopicStyle } from '../../model/mindmap-commands';
import {
  BRANCH_COLORING_OPTIONS,
  LAYOUT_OPTIONS,
  LINE_STYLE_OPTIONS,
  SHAPE_OPTIONS,
  THEME_OPTIONS,
} from '../../model/map-options';
import type { MapAppearance } from '../../model/use-layout';

/** Swatches offered for fill, border and text colours. */
const SWATCHES = [
  '#ffffff',
  '#f1f5f9',
  '#1e293b',
  '#fee2e2',
  '#ffedd5',
  '#fef9c3',
  '#dcfce7',
  '#dbeafe',
  '#ede9fe',
  '#dc2626',
  '#ea580c',
  '#16a34a',
  '#2563eb',
  '#7c3aed',
] as const;

/** WCAG AA for normal text. */
const MIN_CONTRAST = 4.5;

export function PanelSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-b pb-3 last:border-b-0">
      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex items-center justify-between gap-2 text-sm">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <div className="w-40">{children}</div>
    </label>
  );
}

/**
 * A colour: swatches, a custom colour (committed when the picker closes, so dragging in it is one change) and
 * "Theme" (no override).
 */
function ColorField({
  label,
  value,
  override,
  disabled,
  onChange,
}: {
  label: string;
  /** The colour drawn (override or theme). */
  value: string;
  override: string | null | undefined;
  disabled: boolean;
  onChange: (color: string | null) => void;
}) {
  const custom = useRef<HTMLInputElement>(null);
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });
  useEffect(() => {
    const input = custom.current;
    if (!input) return;
    // React's onChange is the `input` event (every move in the picker); `change` fires once it closes.
    const commit = () => latest.current(input.value);
    input.addEventListener('change', commit);
    return () => input.removeEventListener('change', commit);
  }, []);
  useEffect(() => {
    if (custom.current) custom.current.value = value;
  }, [value]);

  return (
    <fieldset className="flex flex-col gap-1.5" disabled={disabled}>
      <legend className="mb-1 text-sm text-muted-foreground">{label}</legend>
      <div className="flex flex-wrap gap-1">
        {SWATCHES.map((swatch) => (
          <button
            key={swatch}
            type="button"
            aria-label={`${label} ${swatch}`}
            aria-pressed={override?.toLowerCase() === swatch}
            onClick={() => onChange(swatch)}
            className={cn(
              'size-5 rounded border',
              override?.toLowerCase() === swatch && 'ring-2 ring-primary ring-offset-1',
            )}
            style={{ background: swatch }}
          />
        ))}
        <input
          ref={custom}
          type="color"
          aria-label={`Custom ${label.toLowerCase()}`}
          defaultValue={value}
          className="size-5 cursor-pointer rounded border p-0"
        />
      </div>
      <button
        type="button"
        aria-pressed={(override ?? null) === null}
        onClick={() => onChange(null)}
        className={cn(
          'self-start rounded px-1.5 py-0.5 text-xs',
          (override ?? null) === null
            ? 'bg-accent text-foreground'
            : 'text-muted-foreground hover:text-foreground',
        )}
      >
        Theme colour
      </button>
    </fieldset>
  );
}

/** The font size typed in a draft, clamped to the allowed range (null when it is not a number). */
function parseFontSize(draft: string): number | null {
  const size = Math.round(Number(draft));
  if (!Number.isFinite(size) || draft.trim() === '') return null;
  return Math.min(TOPIC_FONT_SIZE_MAX, Math.max(TOPIC_FONT_SIZE_MIN, size));
}

/** Font size as a number field, committed on Enter, blur or unmount (one change per edit). */
function FontSizeField({
  value,
  disabled,
  onChange,
}: {
  value: number;
  disabled: boolean;
  onChange: (size: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const [synced, setSynced] = useState(value);
  if (value !== synced) {
    setSynced(value);
    setDraft(String(value));
  }
  const commit = () => {
    const size = parseFontSize(draft);
    if (size === null) {
      setDraft(String(value));
      return;
    }
    setDraft(String(size));
    if (size !== value) onChange(size);
  };
  // A draft still typed when the field goes away (another topic was selected first) is committed to its topics.
  const pending = useRef({ draft, value, onChange });
  useEffect(() => {
    pending.current = { draft, value, onChange };
  });
  useEffect(
    () => () => {
      const last = pending.current;
      const size = parseFontSize(last.draft);
      if (size !== null && size !== last.value) last.onChange(size);
    },
    [],
  );
  return (
    <input
      type="number"
      aria-label="Font size"
      min={TOPIC_FONT_SIZE_MIN}
      max={TOPIC_FONT_SIZE_MAX}
      value={draft}
      disabled={disabled}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit();
      }}
      className="h-8 w-full rounded-md border bg-transparent px-2 text-sm disabled:opacity-50"
    />
  );
}

function ToggleButton({
  label,
  pressed,
  disabled,
  onClick,
  children,
}: {
  label: string;
  pressed: boolean;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'grid size-8 place-items-center rounded-md border disabled:opacity-50',
        pressed ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground',
      )}
    >
      {children}
    </button>
  );
}

/**
 * Format tab (spec "Right panel"): the selected topics' style overrides (shape, colours, font) with Reset style, and
 * the map's layout, theme, branch colouring and line style. Topic changes apply to the whole selection, each as one
 * undo step. The topic controls are created again for every selection, so a draft (font size, an open colour picker)
 * always lands on the topics it was started on.
 */
export function FormatTab({
  topic,
  style,
  targets,
  anyStyled,
  appearance,
  canEdit,
}: {
  /** The primary selected topic (its values are shown). */
  topic: MindMapTopic | null;
  style: ResolvedStyle | null;
  /** The selected topics the style controls change. */
  targets: readonly string[];
  /** Some selected topic has style overrides (Reset style is enabled). */
  anyStyled: boolean;
  appearance: MapAppearance;
  canEdit: boolean;
}) {
  const setStyle = (changes: TopicStyle) => updateTopicStyle(targets, changes);
  const readOnly = !canEdit;
  const lowContrast = style ? contrastRatio(style.textColor, style.fill) < MIN_CONTRAST : false;
  return (
    <div className="flex flex-col gap-3">
      {topic && style ? (
        <PanelSection key={targets.join(' ')} title="Topic style">
          <Field label="Shape">
            <Select
              aria-label="Shape"
              value={style.shape}
              disabled={readOnly}
              onChange={(event) => setStyle({ shape: event.target.value as TopicShape })}
              className="h-8 text-xs"
            >
              {SHAPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
          <ColorField
            label="Fill"
            value={style.fill}
            override={topic.style.fill}
            disabled={readOnly}
            onChange={(fill) => setStyle({ fill })}
          />
          <ColorField
            label="Border"
            value={style.borderColor}
            override={topic.style.borderColor}
            disabled={readOnly}
            onChange={(borderColor) => setStyle({ borderColor })}
          />
          <ColorField
            label="Text colour"
            value={style.textColor}
            override={topic.style.textColor}
            disabled={readOnly}
            onChange={(textColor) => setStyle({ textColor })}
          />
          {lowContrast ? (
            <p role="status" className="text-xs text-amber-700 dark:text-amber-400">
              Low contrast between the text and the fill.
            </p>
          ) : null}
          <Field label="Font size">
            <FontSizeField
              value={style.fontSize}
              disabled={readOnly}
              onChange={(fontSize) => setStyle({ fontSize })}
            />
          </Field>
          <div className="flex items-center gap-1">
            <ToggleButton
              label="Bold"
              pressed={style.bold}
              disabled={readOnly}
              onClick={() => setStyle({ bold: !style.bold })}
            >
              <Bold className="size-4" aria-hidden />
            </ToggleButton>
            <ToggleButton
              label="Italic"
              pressed={style.italic}
              disabled={readOnly}
              onClick={() => setStyle({ italic: !style.italic })}
            >
              <Italic className="size-4" aria-hidden />
            </ToggleButton>
            <button
              type="button"
              disabled={readOnly || !anyStyled}
              onClick={() => resetTopicStyle(targets)}
              className="ml-auto rounded-md border px-2 py-1 text-xs disabled:opacity-50"
            >
              Reset style
            </button>
          </div>
        </PanelSection>
      ) : (
        <p className="text-sm text-muted-foreground">Select a topic to format it.</p>
      )}
      <PanelSection title="Map">
        <Field label="Layout">
          <Select
            aria-label="Map layout"
            value={appearance.layout}
            disabled={readOnly}
            onChange={(event) =>
              updateMapSettings({ layout: event.target.value as MapAppearance['layout'] })
            }
            className="h-8 text-xs"
          >
            {LAYOUT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Theme">
          <Select
            aria-label="Map theme"
            value={appearance.theme}
            disabled={readOnly}
            onChange={(event) =>
              updateMapSettings({ theme: event.target.value as MapAppearance['theme'] })
            }
            className="h-8 text-xs"
          >
            {THEME_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Branches">
          <Select
            aria-label="Branch colouring"
            value={appearance.branchColoring}
            disabled={readOnly}
            onChange={(event) =>
              updateMapSettings({
                branchColoring: event.target.value as MapAppearance['branchColoring'],
              })
            }
            className="h-8 text-xs"
          >
            {BRANCH_COLORING_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Lines">
          <Select
            aria-label="Line style"
            value={appearance.lineStyle}
            disabled={readOnly}
            onChange={(event) =>
              updateMapSettings({ lineStyle: event.target.value as MapAppearance['lineStyle'] })
            }
            className="h-8 text-xs"
          >
            {LINE_STYLE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
      </PanelSection>
    </div>
  );
}
