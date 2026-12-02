import type {
  BranchColoring,
  LineStyle,
  MindMapLayout,
  ThemeId,
  TopicShape,
} from '@board/contracts';

/** Labels of the map settings and topic shapes shown in the toolbar and the Format tab. */

export const LAYOUT_OPTIONS: readonly { value: MindMapLayout; label: string }[] = [
  { value: 'MAP', label: 'Mind map' },
  { value: 'LOGIC_RIGHT', label: 'Logic chart (right)' },
  { value: 'LOGIC_LEFT', label: 'Logic chart (left)' },
  { value: 'ORG_DOWN', label: 'Org chart' },
  { value: 'TREE', label: 'Tree' },
];

export const THEME_OPTIONS: readonly { value: ThemeId; label: string }[] = [
  { value: 'default', label: 'Default' },
  { value: 'dark', label: 'Dark' },
  { value: 'minimal', label: 'Minimal' },
  { value: 'colourful', label: 'Colourful' },
  { value: 'business', label: 'Business' },
];

export const BRANCH_COLORING_OPTIONS: readonly { value: BranchColoring; label: string }[] = [
  { value: 'NONE', label: 'Theme colours' },
  { value: 'RAINBOW', label: 'Rainbow branches' },
];

export const LINE_STYLE_OPTIONS: readonly { value: LineStyle; label: string }[] = [
  { value: 'CURVED', label: 'Curved' },
  { value: 'STRAIGHT', label: 'Straight' },
  { value: 'ELBOW', label: 'Elbow' },
];

export const SHAPE_OPTIONS: readonly { value: TopicShape; label: string }[] = [
  { value: 'ROUNDED', label: 'Rounded rectangle' },
  { value: 'RECT', label: 'Rectangle' },
  { value: 'ELLIPSE', label: 'Ellipse' },
  { value: 'UNDERLINE', label: 'Underline' },
  { value: 'NONE', label: 'No border' },
];
