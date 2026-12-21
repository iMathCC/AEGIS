import { z } from 'zod';

const localDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data local inválida.')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Data local inválida.');

export const weeklyPlanQuerySchema = z.object({ weekStart: localDate.optional() }).strict();

export const saveWeeklyPlanRequestSchema = z
  .object({
    weekStart: localDate,
    taskIds: z.array(z.string().min(1).max(64)).min(1).max(5),
    intention: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

export const weeklyItemStateSchema = z.enum([
  'completed',
  'open',
  'blocked',
  'cancelled',
  'removed',
]);

export const weeklyPlanItemDtoSchema = z.object({
  taskId: z.string(),
  position: z.number().int(),
  title: z.string(),
  state: weeklyItemStateSchema,
  taskStatus: z.string(),
  priority: z.string(),
  dueDate: z.string().nullable(),
  estimateMinutes: z.number().int().nullable(),
  completedAt: z.string().nullable(),
});

export const weeklyCandidateDtoSchema = z.object({
  taskId: z.string(),
  title: z.string(),
  status: z.string(),
  priority: z.string(),
  dueDate: z.string().nullable(),
  estimateMinutes: z.number().int().nullable(),
  score: z.number(),
  reasons: z.array(z.string()),
});

export const weeklyPlanDtoSchema = z.object({
  algorithm: z.string(),
  weekStart: localDate,
  weekEnd: localDate,
  timezone: z.string(),
  plan: z
    .object({
      id: z.string(),
      intention: z.string().nullable(),
      version: z.number().int(),
      updatedAt: z.string(),
    })
    .nullable(),
  items: z.array(weeklyPlanItemDtoSchema),
  progress: z.object({
    planned: z.number().int(),
    completed: z.number().int(),
    open: z.number().int(),
    blocked: z.number().int(),
    cancelled: z.number().int(),
    removed: z.number().int(),
    completionRate: z.number().nullable(),
  }),
  capacity: z.object({
    weeklyMinutes: z.number().int().nullable(),
    plannedMinutes: z.number().int(),
    unestimatedCount: z.number().int(),
    status: z.enum(['within', 'over', 'unknown']),
  }),
  candidates: z.array(weeklyCandidateDtoSchema),
  limitations: z.array(z.string()),
});

export type WeeklyPlanQuery = z.infer<typeof weeklyPlanQuerySchema>;
export type SaveWeeklyPlanRequest = z.infer<typeof saveWeeklyPlanRequestSchema>;
export type WeeklyPlanItemDto = z.infer<typeof weeklyPlanItemDtoSchema>;
export type WeeklyCandidateDto = z.infer<typeof weeklyCandidateDtoSchema>;
export type WeeklyPlanDto = z.infer<typeof weeklyPlanDtoSchema>;
