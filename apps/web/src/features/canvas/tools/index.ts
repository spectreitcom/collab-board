import type { ToolId } from '../stores';
import { createTool } from './create-tool';
import { handTool } from './hand-tool';
import { selectTool } from './select-tool';
import type { CanvasTool } from './types';

export type { CanvasTool, ToolContext } from './types';

export const TOOLS: Record<ToolId, CanvasTool> = {
  select: selectTool,
  hand: handTool,
  sticky: createTool('sticky', 'STICKY_NOTE'),
  text: createTool('text', 'TEXT'),
  rectangle: createTool('rectangle', 'RECTANGLE'),
  ellipse: createTool('ellipse', 'ELLIPSE'),
  diamond: createTool('diamond', 'DIAMOND'),
  triangle: createTool('triangle', 'TRIANGLE'),
};
