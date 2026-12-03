import { z } from 'zod';

export const MindMapLayoutSchema = z.enum(['MAP', 'LOGIC_RIGHT', 'LOGIC_LEFT', 'ORG_DOWN', 'TREE']);
export type MindMapLayout = z.infer<typeof MindMapLayoutSchema>;
export const MindMapLayout = MindMapLayoutSchema.enum;

export const TopicSideSchema = z.enum(['LEFT', 'RIGHT']);
export type TopicSide = z.infer<typeof TopicSideSchema>;
export const TopicSide = TopicSideSchema.enum;

export const LineStyleSchema = z.enum(['CURVED', 'STRAIGHT', 'ELBOW']);
export type LineStyle = z.infer<typeof LineStyleSchema>;

export const BranchColoringSchema = z.enum(['NONE', 'RAINBOW', 'MONO', 'LEVEL', 'RAINBOW_FILL']);
export type BranchColoring = z.infer<typeof BranchColoringSchema>;

export const TopicShapeSchema = z.enum([
  'RECT',
  'ROUNDED',
  'ELLIPSE',
  'UNDERLINE',
  'NONE',
  'DIAMOND',
  'HEXAGON',
  'CAPSULE',
  'PARALLELOGRAM',
  'CLOUD',
]);
export type TopicShape = z.infer<typeof TopicShapeSchema>;

export const ThemeIdSchema = z.enum([
  'default',
  'dark',
  'minimal',
  'colourful',
  'business',
  'pastel',
  'midnight',
  'graphite',
  'forest',
  'ocean',
  'sunset',
  'contrast',
]);
export type ThemeId = z.infer<typeof ThemeIdSchema>;

export const MapSpacingSchema = z.enum(['COMPACT', 'NORMAL', 'SPACIOUS']);
export type MapSpacing = z.infer<typeof MapSpacingSchema>;

export const MapLineWidthSchema = z.enum(['THIN', 'NORMAL', 'THICK']);
export type MapLineWidth = z.infer<typeof MapLineWidthSchema>;

export const MapFontFamilySchema = z.enum(['SANS', 'SERIF', 'MONO', 'HANDWRITTEN']);
export type MapFontFamily = z.infer<typeof MapFontFamilySchema>;

export const BackgroundPatternSchema = z.enum(['NONE', 'DOTS', 'GRID']);
export type BackgroundPattern = z.infer<typeof BackgroundPatternSchema>;

export const TopicBorderStyleSchema = z.enum(['SOLID', 'DASHED', 'DOTTED']);
export type TopicBorderStyle = z.infer<typeof TopicBorderStyleSchema>;

export const TopicTextAlignSchema = z.enum(['LEFT', 'CENTER', 'RIGHT']);
export type TopicTextAlign = z.infer<typeof TopicTextAlignSchema>;
