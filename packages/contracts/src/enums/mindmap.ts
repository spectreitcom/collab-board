import { z } from 'zod';

export const MindMapLayoutSchema = z.enum(['MAP', 'LOGIC_RIGHT', 'LOGIC_LEFT', 'ORG_DOWN', 'TREE']);
export type MindMapLayout = z.infer<typeof MindMapLayoutSchema>;
export const MindMapLayout = MindMapLayoutSchema.enum;

export const TopicSideSchema = z.enum(['LEFT', 'RIGHT']);
export type TopicSide = z.infer<typeof TopicSideSchema>;
export const TopicSide = TopicSideSchema.enum;

export const LineStyleSchema = z.enum(['CURVED', 'STRAIGHT', 'ELBOW']);
export type LineStyle = z.infer<typeof LineStyleSchema>;

export const BranchColoringSchema = z.enum(['NONE', 'RAINBOW']);
export type BranchColoring = z.infer<typeof BranchColoringSchema>;

export const TopicShapeSchema = z.enum(['RECT', 'ROUNDED', 'ELLIPSE', 'UNDERLINE', 'NONE']);
export type TopicShape = z.infer<typeof TopicShapeSchema>;

export const ThemeIdSchema = z.enum(['default', 'dark', 'minimal', 'colourful', 'business']);
export type ThemeId = z.infer<typeof ThemeIdSchema>;
