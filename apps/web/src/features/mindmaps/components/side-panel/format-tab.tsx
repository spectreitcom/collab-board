import {
  type MindMapTopic,
  TOPIC_FONT_SIZE_MAX,
  TOPIC_FONT_SIZE_MIN,
  type TopicShape,
  type TopicStyle,
} from '@board/contracts';
import { contrastRatio, type ResolvedStyle, THEMES } from '@board/mindmap-engine';
import { Select } from '@board/ui/components/select';
import { Bold, Italic, Strikethrough, Underline } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { resetTopicStyle, updateTopicStyle } from '../../model/mindmap-commands';
import { paletteOf, SHAPE_OPTIONS } from '../../model/map-options';
import type { MapAppearance } from '../../model/use-layout';
import { ColorField } from './color-palette';
import { MapOptionsSection } from './map-options-section';
import { Field, PanelSection, ToggleButton } from './panel-controls';
import { TopicStyleOptions } from './topic-style-options';

export { Field, PanelSection } from './panel-controls';

/** WCAG AA for normal text. */
const MIN_CONTRAST = 4.5;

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

/**
 * Format tab (spec "Right panel", MM2b "styles"): the selected topics' style overrides (shape, colours from the theme
 * palette, font, border, alignment, branch line) with Reset style, and the map's options (`MapOptionsSection`). Topic
 * changes apply to the whole selection, each as one undo step. The topic controls are created again for every
 * selection, so a draft (font size, line width, an open colour picker) always lands on the topics it was started on.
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
  const palette = paletteOf(THEMES[appearance.theme].rainbow);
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
            palette={palette}
            disabled={readOnly}
            onChange={(fill) => setStyle({ fill })}
          />
          <ColorField
            label="Border"
            value={style.borderColor}
            override={topic.style.borderColor}
            palette={palette}
            disabled={readOnly}
            onChange={(borderColor) => setStyle({ borderColor })}
          />
          <ColorField
            label="Text colour"
            value={style.textColor}
            override={topic.style.textColor}
            palette={palette}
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
            <ToggleButton
              label="Underline"
              pressed={style.underline}
              disabled={readOnly}
              onClick={() => setStyle({ underline: !style.underline })}
            >
              <Underline className="size-4" aria-hidden />
            </ToggleButton>
            <ToggleButton
              label="Strikethrough"
              pressed={style.strikethrough}
              disabled={readOnly}
              onClick={() => setStyle({ strikethrough: !style.strikethrough })}
            >
              <Strikethrough className="size-4" aria-hidden />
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
          <TopicStyleOptions
            topic={topic}
            style={style}
            palette={palette}
            readOnly={readOnly}
            setStyle={setStyle}
          />
        </PanelSection>
      ) : (
        <p className="text-sm text-muted-foreground">Select a topic to format it.</p>
      )}
      <MapOptionsSection appearance={appearance} readOnly={readOnly} />
    </div>
  );
}
