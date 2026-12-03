import { cn } from '@board/ui/lib/utils';
import { useEffect, useRef } from 'react';

/**
 * A colour: the palette (theme rainbow + neutrals), a custom colour (committed when the picker closes, so dragging in
 * it is one change) and a button that drops the override — "Theme colour" (pressed while there is no override), or a
 * "Reset" button when `reset` is set.
 */
export function ColorField({
  label,
  value,
  override,
  palette,
  disabled,
  reset = false,
  onChange,
}: {
  label: string;
  /** The colour drawn (override or theme). */
  value: string;
  override: string | null | undefined;
  /** Colours offered as swatches (lower case `#rrggbb`). */
  palette: readonly string[];
  disabled: boolean;
  /** Show "Reset" (disabled without an override) instead of the "Theme colour" toggle. */
  reset?: boolean;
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

  const current = override?.toLowerCase() ?? null;
  return (
    <fieldset className="flex flex-col gap-1.5" disabled={disabled}>
      <legend className="mb-1 text-sm text-muted-foreground">{label}</legend>
      <div className="flex flex-wrap gap-1">
        {palette.map((swatch) => (
          <button
            key={swatch}
            type="button"
            aria-label={`${label} ${swatch}`}
            aria-pressed={current === swatch}
            onClick={() => onChange(swatch)}
            className={cn(
              'size-5 rounded border',
              current === swatch && 'ring-2 ring-primary ring-offset-1',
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
      {reset ? (
        <button
          type="button"
          aria-label={`Reset ${label.toLowerCase()}`}
          disabled={current === null}
          onClick={() => onChange(null)}
          className="self-start rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
        >
          Reset
        </button>
      ) : (
        <button
          type="button"
          aria-pressed={current === null}
          onClick={() => onChange(null)}
          className={cn(
            'self-start rounded px-1.5 py-0.5 text-xs',
            current === null
              ? 'bg-accent text-foreground'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          Theme colour
        </button>
      )}
    </fieldset>
  );
}
