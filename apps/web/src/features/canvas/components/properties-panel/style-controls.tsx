import type { FreehandTool, TextStyle } from '@board/contracts';
import { Select } from '@board/ui/components/select';
import { cn } from '@board/ui/lib/utils';
import { Bold, Italic } from 'lucide-react';
import { type ReactNode, useEffect, useId, useRef } from 'react';

import {
  FONT_SIZES,
  STROKE_WIDTHS,
  TEXT_STYLE_PRESETS,
  TEXT_STYLES,
  type TextAppearance,
} from '../../model/element-model';

/*
 * Style controls shared by the properties panel (selected elements) and the tool options (new elements).
 */

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid min-w-0 gap-2">
      <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
      {children}
    </section>
  );
}

export function ChoiceGroup<T extends string | number>({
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

/**
 * Colour swatches with an optional custom colour picker. The picker commits when the native dialog closes (`change`),
 * not on every intermediate colour, so picking a colour is one change and one undo step.
 */
export function ColorSwatches({
  label,
  palette,
  value,
  onChange,
  custom = true,
}: {
  label: string;
  palette: readonly string[];
  value: string | null;
  onChange: (color: string) => void;
  custom?: boolean;
}) {
  const pickerRef = useRef<HTMLInputElement>(null);
  const isCustom = value !== null && value !== 'transparent' && !palette.includes(value);

  useEffect(() => {
    const picker = pickerRef.current;
    if (!picker) return;
    // The picker needs a #rrggbb value; alpha is dropped.
    picker.value = value?.startsWith('#') ? value.slice(0, 7) : '#000000';
    const commit = () => onChange(picker.value);
    picker.addEventListener('change', commit);
    return () => picker.removeEventListener('change', commit);
  }, [value, onChange]);

  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      {palette.map((color) => (
        <button
          key={color}
          type="button"
          role="radio"
          aria-checked={value === color}
          aria-label={color === 'transparent' ? 'No fill' : color}
          onClick={() => onChange(color)}
          className={cn(
            'size-6 rounded-full border outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
            value === color && 'ring-2 ring-primary ring-offset-1',
            color === 'transparent' &&
              'bg-[linear-gradient(135deg,transparent_45%,#ef4444_45%,#ef4444_55%,transparent_55%)]',
          )}
          style={color === 'transparent' ? undefined : { background: color }}
        />
      ))}
      {custom ? (
        <label
          title="Custom colour"
          className={cn(
            'relative size-6 cursor-pointer rounded-full border bg-[conic-gradient(#ef4444,#eab308,#22c55e,#3b82f6,#a855f7,#ef4444)] focus-within:ring-[3px] focus-within:ring-ring/50',
            isCustom && 'ring-2 ring-primary ring-offset-1',
          )}
          style={isCustom ? { background: value } : undefined}
        >
          <input
            ref={pickerRef}
            type="color"
            aria-label="Custom colour"
            className="absolute inset-0 size-full cursor-pointer opacity-0"
          />
        </label>
      ) : null}
    </div>
  );
}

export function StrokeWidthChoice({
  tool,
  value,
  onChange,
}: {
  tool: FreehandTool;
  value: number;
  onChange: (width: number) => void;
}) {
  return (
    <ChoiceGroup
      label="Stroke width"
      value={value}
      options={STROKE_WIDTHS[tool]}
      onChange={onChange}
    />
  );
}

function ToggleButton({
  label,
  pressed,
  onClick,
  children,
}: {
  label: string;
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        'grid size-9 shrink-0 place-items-center rounded-md border outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 [&_svg]:size-4',
        pressed && 'border-primary bg-primary/10 text-primary',
      )}
    >
      {children}
    </button>
  );
}

/**
 * Text style (heading levels, paragraph, small text), font size, bold and italic. Picking a style applies its size
 * and weight; the size and weight can then be changed independently.
 */
export function TextStyleControls({
  value,
  onChange,
}: {
  value: Omit<TextAppearance, 'color'>;
  onChange: (patch: Partial<TextAppearance>) => void;
}) {
  const styleId = useId();
  const sizeId = useId();
  const sizes = (FONT_SIZES as readonly number[]).includes(value.fontSize)
    ? FONT_SIZES
    : [...FONT_SIZES, value.fontSize].sort((a, b) => a - b);
  return (
    <div className="grid gap-2">
      <label htmlFor={styleId} className="grid gap-1 text-xs text-muted-foreground">
        Text style
        <Select
          id={styleId}
          value={value.textStyle}
          className="h-8 text-foreground"
          onChange={(event) => {
            const textStyle = event.target.value as TextStyle;
            const preset = TEXT_STYLE_PRESETS[textStyle];
            onChange({ textStyle, fontSize: preset.fontSize, fontWeight: preset.fontWeight });
          }}
        >
          {TEXT_STYLES.map((style) => (
            <option key={style} value={style}>
              {TEXT_STYLE_PRESETS[style].label}
            </option>
          ))}
        </Select>
      </label>
      <div className="flex items-end gap-1.5">
        <label htmlFor={sizeId} className="grid flex-1 gap-1 text-xs text-muted-foreground">
          Font size
          <Select
            id={sizeId}
            value={String(value.fontSize)}
            className="h-9 text-foreground"
            onChange={(event) => onChange({ fontSize: Number(event.target.value) })}
          >
            {sizes.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </Select>
        </label>
        <ToggleButton
          label="Bold"
          pressed={value.fontWeight === 'bold'}
          onClick={() => onChange({ fontWeight: value.fontWeight === 'bold' ? 'normal' : 'bold' })}
        >
          <Bold />
        </ToggleButton>
        <ToggleButton
          label="Italic"
          pressed={value.fontStyle === 'italic'}
          onClick={() =>
            onChange({ fontStyle: value.fontStyle === 'italic' ? 'normal' : 'italic' })
          }
        >
          <Italic />
        </ToggleButton>
      </div>
    </div>
  );
}
