import type { ThemeId } from '@board/contracts';
import { THEMES } from '@board/mindmap-engine';
import { cn } from '@board/ui/lib/utils';

import { THEME_OPTIONS } from '../../model/map-options';

/** Miniature of a theme: its background, a root topic, a main topic and three branch colours. */
function ThemePreview({ theme }: { theme: ThemeId }) {
  const { background, levels, rainbow } = THEMES[theme];
  return (
    <span
      aria-hidden
      className="flex h-9 w-full items-center justify-center gap-1 rounded-sm border"
      style={{ background }}
    >
      <span
        className="h-3 w-5 rounded-sm"
        style={{ background: levels.root.fill, border: `1.5px solid ${levels.root.borderColor}` }}
      />
      <span
        className="h-2.5 w-4 rounded-sm"
        style={{ background: levels.main.fill, border: `1.5px solid ${levels.main.borderColor}` }}
      />
      <span className="flex flex-col gap-0.5">
        {rainbow.slice(0, 3).map((color, index) => (
          <span key={index} className="size-1.5 rounded-full" style={{ background: color }} />
        ))}
      </span>
    </span>
  );
}

/** Grid of the built-in themes with previews; the map's theme is pressed. */
export function ThemePicker({
  value,
  disabled,
  onChange,
}: {
  value: ThemeId;
  disabled: boolean;
  onChange: (theme: ThemeId) => void;
}) {
  return (
    <div role="group" aria-label="Map theme" className="grid grid-cols-3 gap-1.5">
      {THEME_OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          disabled={disabled}
          onClick={() => {
            if (option.value !== value) onChange(option.value);
          }}
          className={cn(
            'flex flex-col items-center gap-1 rounded-md border p-1 text-[11px] leading-tight disabled:opacity-50',
            value === option.value
              ? 'border-primary ring-1 ring-primary'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <ThemePreview theme={option.value} />
          {option.label}
        </button>
      ))}
    </div>
  );
}
