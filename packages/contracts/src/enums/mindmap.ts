import { z } from 'zod';

/** MM2 adds `LOGIC_LEFT` and `TREE`. */
export const MindMapLayoutSchema = z.enum(['MAP', 'LOGIC_RIGHT', 'ORG_DOWN']);
export type MindMapLayout = z.infer<typeof MindMapLayoutSchema>;
export const MindMapLayout = MindMapLayoutSchema.enum;

export const TopicSideSchema = z.enum(['LEFT', 'RIGHT']);
export type TopicSide = z.infer<typeof TopicSideSchema>;
export const TopicSide = TopicSideSchema.enum;
