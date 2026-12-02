import { z } from 'zod';

import { IdSchema } from '../common/ids.js';

/** Per-user view state of a mind map: ids of collapsed topics. */
export const MindMapViewStateSchema = z.object({
  collapsed: z.array(IdSchema).max(10000),
});
export type MindMapViewState = z.infer<typeof MindMapViewStateSchema>;

export const SaveMindMapViewStateRequestSchema = MindMapViewStateSchema;
export type SaveMindMapViewStateRequest = z.infer<typeof SaveMindMapViewStateRequestSchema>;
