import { z } from 'zod';

export const HealthStatusSchema = z.enum(['ok', 'error']);

export const HealthCheckResponseSchema = z.object({
  status: HealthStatusSchema,
  checks: z.record(z.string(), HealthStatusSchema).optional(),
});
export type HealthCheckResponse = z.infer<typeof HealthCheckResponseSchema>;
