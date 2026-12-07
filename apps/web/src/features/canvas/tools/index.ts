import type { ToolId } from '../stores';
import { commentTool } from './comment-tool';
import { connectorTool } from './connector-tool';
import { createTool } from './create-tool';
import { eraserTool } from './eraser-tool';
import { frameTool, poolTool } from './frame-tool';
import { freehandTool } from './freehand-tool';
import { handTool } from './hand-tool';
import { selectTool } from './select-tool';
import type { CanvasTool } from './types';
import {
  BPMN_PRESETS,
  type ElementPreset,
  UML_SEQUENCE_PRESETS,
  UML_STATE_PRESETS,
} from '../model/element-model';

const PRESETS = { ...UML_STATE_PRESETS, ...UML_SEQUENCE_PRESETS, ...BPMN_PRESETS };
type PresetToolId = keyof typeof PRESETS;

function presetTools(): Record<PresetToolId, CanvasTool> {
  const entries = Object.entries(PRESETS) as Array<[PresetToolId, ElementPreset]>;
  return Object.fromEntries(
    entries.map(([id, { type, ...preset }]) => [id, createTool(id, type, preset)]),
  ) as Record<PresetToolId, CanvasTool>;
}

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
  pen: freehandTool('pen', 'pen'),
  highlighter: freehandTool('highlighter', 'highlighter'),
  eraser: eraserTool,
  connector: connectorTool,
  frame: frameTool,
  terminator: createTool('terminator', 'TERMINATOR'),
  parallelogram: createTool('parallelogram', 'PARALLELOGRAM'),
  subprocess: createTool('subprocess', 'SUBPROCESS'),
  preparation: createTool('preparation', 'PREPARATION'),
  entity: createTool('entity', 'ENTITY'),
  'uml-class': createTool('uml-class', 'UML_CLASS'),
  ...presetTools(),
  'bpmn-pool': poolTool,
  comment: commentTool,
};
