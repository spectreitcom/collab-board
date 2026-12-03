import type {
  BackgroundPattern,
  BranchColoring,
  LineStyle,
  MapFontFamily,
  MapLineWidth,
  MapSpacing,
  MindMapLayout,
  ThemeId,
  TopicBorderStyle,
  TopicShape,
  TopicTextAlign,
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
  { value: 'pastel', label: 'Pastel' },
  { value: 'midnight', label: 'Midnight' },
  { value: 'graphite', label: 'Graphite' },
  { value: 'forest', label: 'Forest' },
  { value: 'ocean', label: 'Ocean' },
  { value: 'sunset', label: 'Sunset' },
  { value: 'contrast', label: 'High contrast' },
];

export const BRANCH_COLORING_OPTIONS: readonly { value: BranchColoring; label: string }[] = [
  { value: 'NONE', label: 'None' },
  { value: 'RAINBOW', label: 'Rainbow' },
  { value: 'MONO', label: 'Single colour' },
  { value: 'LEVEL', label: 'By level' },
  { value: 'RAINBOW_FILL', label: 'Rainbow fill' },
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
  { value: 'DIAMOND', label: 'Diamond' },
  { value: 'HEXAGON', label: 'Hexagon' },
  { value: 'CAPSULE', label: 'Capsule' },
  { value: 'PARALLELOGRAM', label: 'Parallelogram' },
  { value: 'CLOUD', label: 'Cloud' },
];

export const SPACING_OPTIONS: readonly { value: MapSpacing; label: string }[] = [
  { value: 'COMPACT', label: 'Compact' },
  { value: 'NORMAL', label: 'Normal' },
  { value: 'SPACIOUS', label: 'Spacious' },
];

export const LINE_WIDTH_OPTIONS: readonly { value: MapLineWidth; label: string }[] = [
  { value: 'THIN', label: 'Thin' },
  { value: 'NORMAL', label: 'Normal' },
  { value: 'THICK', label: 'Thick' },
];

export const FONT_OPTIONS: readonly { value: MapFontFamily; label: string }[] = [
  { value: 'SANS', label: 'Sans-serif' },
  { value: 'SERIF', label: 'Serif' },
  { value: 'MONO', label: 'Monospace' },
  { value: 'HANDWRITTEN', label: 'Handwritten' },
];

export const BACKGROUND_PATTERN_OPTIONS: readonly { value: BackgroundPattern; label: string }[] = [
  { value: 'NONE', label: 'None' },
  { value: 'DOTS', label: 'Dots' },
  { value: 'GRID', label: 'Grid' },
];

export const BORDER_STYLE_OPTIONS: readonly { value: TopicBorderStyle; label: string }[] = [
  { value: 'SOLID', label: 'Solid' },
  { value: 'DASHED', label: 'Dashed' },
  { value: 'DOTTED', label: 'Dotted' },
];

export const TEXT_ALIGN_OPTIONS: readonly { value: TopicTextAlign; label: string }[] = [
  { value: 'LEFT', label: 'Align left' },
  { value: 'CENTER', label: 'Align centre' },
  { value: 'RIGHT', label: 'Align right' },
];

/** Neutral colours offered after the theme's rainbow in every colour palette. */
export const NEUTRAL_COLORS = ['#ffffff', '#f1f5f9', '#94a3b8', '#1e293b', '#000000'] as const;

/** Palette of a colour input: the theme's eight branch colours, then the neutrals (lower case, no duplicates). */
export function paletteOf(rainbow: readonly string[]): readonly string[] {
  return [...new Set([...rainbow, ...NEUTRAL_COLORS].map((color) => color.toLowerCase()))];
}
