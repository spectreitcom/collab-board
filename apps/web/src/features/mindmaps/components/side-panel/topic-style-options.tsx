import {
  type MindMapTopic,
  TOPIC_BORDER_WIDTH_MAX,
  TOPIC_LINE_WIDTH_MAX,
  TOPIC_LINE_WIDTH_MIN,
  type TopicBorderStyle,
  type TopicStyle,
} from '@board/contracts';
import type { ResolvedStyle } from '@board/mindmap-engine';
import { Select } from '@board/ui/components/select';
import { AlignCenter, AlignLeft, AlignRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { BORDER_STYLE_OPTIONS, TEXT_ALIGN_OPTIONS } from '../../model/map-options';
import { ColorField } from './color-palette';
import { Field, ToggleButton } from './panel-controls';

const ALIGN_ICONS = { LEFT: AlignLeft, CENTER: AlignCenter, RIGHT: AlignRight } as const;
const BORDER_WIDTHS = Array.from({ length: TOPIC_BORDER_WIDTH_MAX + 1 }, (_, width) => width);

/** A line width typed in a draft: a multiple of 0.5 within the allowed range (null when it is not a number). */
function parseLineWidth(draft: string): number | null {
  const width = Math.round(Number(draft) * 2) / 2;
  if (!Number.isFinite(width) || draft.trim() === '') return null;
  return Math.min(TOPIC_LINE_WIDTH_MAX, Math.max(TOPIC_LINE_WIDTH_MIN, width));
}

/** Shown width of a branch line (the theme's may be scaled, e.g. 1.5 × 0.6). */
const formatWidth = (width: number): string => String(Math.round(width * 100) / 100);

/**
 * Branch line width as a number field, committed on Enter, blur or unmount (one change per edit), with Reset (null =
 * the inherited / theme width).
 */
function LineWidthField({
  value,
  override,
  disabled,
  onChange,
}: {
  /** The width drawn. */
  value: number;
  override: number | null | undefined;
  disabled: boolean;
  onChange: (width: number | null) => void;
}) {
  const shown = formatWidth(value);
  const [draft, setDraft] = useState(shown);
  const [synced, setSynced] = useState(shown);
  if (shown !== synced) {
    setSynced(shown);
    setDraft(shown);
  }
  const hasOverride = (override ?? null) !== null;
  const changed = (width: number) => override !== width && (hasOverride || width !== value);
  const commit = () => {
    const width = parseLineWidth(draft);
    if (width === null) {
      setDraft(shown);
      return;
    }
    setDraft(formatWidth(width));
    if (changed(width)) onChange(width);
  };
  // A draft still typed when the field goes away (another topic was selected first) is committed to its topics.
  const pending = useRef({ draft, changed, onChange });
  useEffect(() => {
    pending.current = { draft, changed, onChange };
  });
  useEffect(
    () => () => {
      const last = pending.current;
      const width = parseLineWidth(last.draft);
      if (width !== null && last.changed(width)) last.onChange(width);
    },
    [],
  );
  return (
    <div className="flex w-40 items-center gap-1">
      <input
        type="number"
        aria-label="Line width"
        min={TOPIC_LINE_WIDTH_MIN}
        max={TOPIC_LINE_WIDTH_MAX}
        step={0.5}
        value={draft}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit();
        }}
        className="h-8 min-w-0 flex-1 rounded-md border bg-transparent px-2 text-sm disabled:opacity-50"
      />
      <button
        type="button"
        aria-label="Reset line width"
        disabled={disabled || !hasOverride}
        onClick={() => onChange(null)}
        className="rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
      >
        Reset
      </button>
    </div>
  );
}

/** Border, text alignment and branch line options of the selected topics (each change is one undo step). */
export function TopicStyleOptions({
  topic,
  style,
  palette,
  readOnly,
  setStyle,
}: {
  topic: MindMapTopic;
  style: ResolvedStyle;
  palette: readonly string[];
  readOnly: boolean;
  setStyle: (changes: TopicStyle) => void;
}) {
  const borderWidth = topic.style.borderWidth;
  return (
    <>
      <Field label="Border width">
        <Select
          aria-label="Border width"
          value={borderWidth === undefined ? '' : String(borderWidth)}
          disabled={readOnly}
          onChange={(event) => setStyle({ borderWidth: Number(event.target.value) })}
          className="h-8 text-xs"
        >
          {borderWidth === undefined ? (
            <option value="" disabled>
              Theme ({formatWidth(style.borderWidth)} px)
            </option>
          ) : null}
          {BORDER_WIDTHS.map((width) => (
            <option key={width} value={String(width)}>
              {width === 0 ? 'None' : `${width} px`}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Border style">
        <Select
          aria-label="Border style"
          value={style.borderStyle}
          disabled={readOnly}
          onChange={(event) => setStyle({ borderStyle: event.target.value as TopicBorderStyle })}
          className="h-8 text-xs"
        >
          {BORDER_STYLE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      </Field>
      <div role="group" aria-label="Text alignment" className="flex items-center gap-1">
        {TEXT_ALIGN_OPTIONS.map((option) => {
          const Icon = ALIGN_ICONS[option.value];
          return (
            <ToggleButton
              key={option.value}
              label={option.label}
              pressed={style.textAlign === option.value}
              disabled={readOnly}
              onClick={() => {
                if (style.textAlign !== option.value) setStyle({ textAlign: option.value });
              }}
            >
              <Icon className="size-4" aria-hidden />
            </ToggleButton>
          );
        })}
      </div>
      <ColorField
        label="Line colour"
        value={style.lineColor}
        override={topic.style.lineColor}
        palette={palette}
        disabled={readOnly}
        reset
        onChange={(lineColor) => setStyle({ lineColor })}
      />
      <Field label="Line width">
        <LineWidthField
          value={style.lineWidth}
          override={topic.style.lineWidth}
          disabled={readOnly}
          onChange={(lineWidth) => setStyle({ lineWidth })}
        />
      </Field>
    </>
  );
}
