import { z } from 'zod';

/** Element types supported by the editor (spec section 10.1). */
export const CanvasElementTypeSchema = z.enum([
  'STICKY_NOTE',
  'TEXT',
  'RECTANGLE',
  'ELLIPSE',
  'DIAMOND',
  'TRIANGLE',
  'TERMINATOR',
  'PARALLELOGRAM',
  'SUBPROCESS',
  'PREPARATION',
  'FINAL_STATE',
  'INTERMEDIATE_EVENT',
  'GATEWAY_EXCLUSIVE',
  'GATEWAY_PARALLEL',
  'GATEWAY_INCLUSIVE',
  'LINE',
  'ARROW',
  'CONNECTOR',
  'FREEHAND',
  'IMAGE',
  'FRAME',
  'GROUP',
  'LINK',
  'ENTITY',
  'UML_CLASS',
  'LIFELINE',
]);
export type CanvasElementType = z.infer<typeof CanvasElementTypeSchema>;
export const CanvasElementType = CanvasElementTypeSchema.enum;

/** Operation types applied to canvas elements (spec section 11). */
export const CanvasOperationTypeSchema = z.enum([
  'CREATE_ELEMENT',
  'UPDATE_ELEMENT',
  'MOVE_ELEMENT',
  'RESIZE_ELEMENT',
  'ROTATE_ELEMENT',
  'DELETE_ELEMENT',
  'RESTORE_ELEMENT',
  'REORDER_ELEMENT',
  'GROUP_ELEMENTS',
  'UNGROUP_ELEMENTS',
]);
export type CanvasOperationType = z.infer<typeof CanvasOperationTypeSchema>;
export const CanvasOperationType = CanvasOperationTypeSchema.enum;
