import { z } from 'zod';

export const healthCheckStatusSchema = z.enum(['ok', 'degraded', 'unavailable']);

export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  db: z.enum(['ok', 'unavailable']),
  version: z.string().min(1),
  time: z.iso.datetime(),
  ready: z.boolean(),
  checks: z.object({
    process: healthCheckStatusSchema,
    app: healthCheckStatusSchema,
    db: healthCheckStatusSchema,
  }),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
