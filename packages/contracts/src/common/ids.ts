import { z } from 'zod';

/** Business identifiers are UUIDs (spec section 19). */
export const IdSchema = z.uuid();
export type Id = z.infer<typeof IdSchema>;

/**
 * Board revisions are PostgreSQL BigInt values serialized as decimal strings
 * so they survive JSON without precision loss (spec section 19).
 */
export const RevisionSchema = z
  .string()
  .regex(/^(0|[1-9]\d*)$/, 'Revision must be a non-negative decimal integer string');
export type Revision = z.infer<typeof RevisionSchema>;
