import { z } from 'zod';

/**
 * Machine-readable error codes shared by REST and WebSocket transports (spec section 20).
 * Domain-specific codes are added by their phases.
 */
export const ErrorCodeSchema = z.enum([
  'VALIDATION_FAILED',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'VERSION_CONFLICT',
  'RATE_LIMITED',
  'PAYLOAD_TOO_LARGE',
  'INTERNAL_ERROR',
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;
export const ErrorCode = ErrorCodeSchema.enum;

export const ErrorDetailSchema = z.object({
  path: z.string().optional(),
  message: z.string(),
});
export type ErrorDetail = z.infer<typeof ErrorDetailSchema>;

/** Structured error body returned by every failing REST endpoint and WebSocket acknowledgement. */
export const ErrorResponseSchema = z.object({
  /** Error category — drives client behaviour (retry, re-sync, redirect to login...). */
  code: ErrorCodeSchema,
  /** Optional domain-specific reason, e.g. `BOARD_NOT_FOUND` or `ELEMENT_LOCKED`. */
  reason: z.string().optional(),
  message: z.string(),
  correlationId: z.string().optional(),
  details: z.array(ErrorDetailSchema).optional(),
});
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;
