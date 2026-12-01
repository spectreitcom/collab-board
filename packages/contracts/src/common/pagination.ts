import { z } from 'zod';

export const MAX_PAGE_SIZE = 100;

/** Cursor-based pagination query (spec section 19). */
export const CursorPageQuerySchema = z.object({
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(20),
});
export type CursorPageQuery = z.infer<typeof CursorPageQuerySchema>;

export function cursorPageSchema<T extends z.ZodType>(item: T) {
  return z.object({
    items: z.array(item),
    nextCursor: z.string().nullable(),
  });
}
export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
}
