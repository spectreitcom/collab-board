import { Select } from '@board/ui/components/select';

import { updateMapSettings } from '../../model/mindmap-commands';
import {
  BACKGROUND_PATTERN_OPTIONS,
  BRANCH_COLORING_OPTIONS,
  FONT_OPTIONS,
  LAYOUT_OPTIONS,
  LINE_STYLE_OPTIONS,
  LINE_WIDTH_OPTIONS,
  SPACING_OPTIONS,
} from '../../model/map-options';
import type { MapAppearance } from '../../model/use-layout';
import { Field, PanelSection, SegmentedField } from './panel-controls';
import { ThemePicker } from './theme-picker';

/** A select of one map setting; every choice is one `UPDATE_MAP` (one undo step). */
function SettingSelect<K extends keyof MapAppearance>({
  label,
  ariaLabel,
  setting,
  value,
  options,
  disabled,
}: {
  label: string;
  ariaLabel: string;
  setting: K;
  value: MapAppearance[K] & string;
  options: readonly { value: MapAppearance[K] & string; label: string }[];
  disabled: boolean;
}) {
  return (
    <Field label={label}>
      <Select
        aria-label={ariaLabel}
        value={value}
        disabled={disabled}
        // The value is one of `options` (typed above).
        onChange={(event) => updateMapSettings({ [setting]: event.target.value })}
        className="h-8 text-xs"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
    </Field>
  );
}

/** Map section of the Format tab: layout, theme, branch colouring, lines, spacing, font and background. */
export function MapOptionsSection({
  appearance,
  readOnly,
}: {
  appearance: MapAppearance;
  readOnly: boolean;
}) {
  return (
    <PanelSection title="Map">
      <SettingSelect
        label="Layout"
        ariaLabel="Map layout"
        setting="layout"
        value={appearance.layout}
        options={LAYOUT_OPTIONS}
        disabled={readOnly}
      />
      <span className="text-sm text-muted-foreground">Theme</span>
      <ThemePicker
        value={appearance.theme}
        disabled={readOnly}
        onChange={(theme) => updateMapSettings({ theme })}
      />
      <SettingSelect
        label="Branches"
        ariaLabel="Branch colouring"
        setting="branchColoring"
        value={appearance.branchColoring}
        options={BRANCH_COLORING_OPTIONS}
        disabled={readOnly}
      />
      <SettingSelect
        label="Lines"
        ariaLabel="Line style"
        setting="lineStyle"
        value={appearance.lineStyle}
        options={LINE_STYLE_OPTIONS}
        disabled={readOnly}
      />
      <SegmentedField
        label="Line width"
        groupLabel="Map line width"
        options={LINE_WIDTH_OPTIONS}
        value={appearance.lineWidth}
        disabled={readOnly}
        onChange={(lineWidth) => updateMapSettings({ lineWidth })}
      />
      <label className="flex items-center justify-between gap-2 text-sm">
        <span className="text-muted-foreground">Tapered branches</span>
        <input
          type="checkbox"
          checked={appearance.taperedBranches}
          disabled={readOnly}
          onChange={(event) => updateMapSettings({ taperedBranches: event.target.checked })}
          className="size-4"
        />
      </label>
      <SegmentedField
        label="Spacing"
        options={SPACING_OPTIONS}
        value={appearance.spacing}
        disabled={readOnly}
        onChange={(spacing) => updateMapSettings({ spacing })}
      />
      <SettingSelect
        label="Font"
        ariaLabel="Font"
        setting="fontFamily"
        value={appearance.fontFamily}
        options={FONT_OPTIONS}
        disabled={readOnly}
      />
      <SettingSelect
        label="Background"
        ariaLabel="Background pattern"
        setting="backgroundPattern"
        value={appearance.backgroundPattern}
        options={BACKGROUND_PATTERN_OPTIONS}
        disabled={readOnly}
      />
    </PanelSection>
  );
}
