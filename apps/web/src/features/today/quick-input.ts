import {
  createPersonalObservationRequestSchema,
  createStudySessionRequestSchema,
  createTaskBodySchema,
  type CreatePersonalObservationRequest,
  type CreateStudySessionRequest,
  type CreateTaskBody,
} from '@personal-os/shared';
import type { QuickObservationDraft, QuickStudyDraft, QuickTaskDraft } from './model';

type ParseResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };

function isIssue(value: unknown): value is { path: readonly unknown[]; message: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'message' in value &&
    typeof value.message === 'string' &&
    'path' in value &&
    Array.isArray(value.path)
  );
}

function issueMessage(error: { readonly issues: readonly unknown[] }): string {
  const first = error.issues.find(isIssue);
  if (first === undefined) return 'Registro inválido.';
  const field = first.path.map(String).join('.');
  return field === '' ? first.message : `${field}: ${first.message}`;
}

/** Valida antes de mutar; rascunho inválido permanece no formulário. */
export function buildQuickTaskInput(draft: QuickTaskDraft): ParseResult<CreateTaskBody> {
  const parsed = createTaskBodySchema.safeParse({
    title: draft.title.trim(),
    priority: draft.priority,
    dueDate: draft.dueDate,
    ...(draft.projectId === '' ? {} : { projectId: draft.projectId }),
    ...(draft.goalId === '' ? {} : { goalId: draft.goalId }),
    ...(draft.estimateMinutes.trim() === ''
      ? {}
      : { estimateMinutes: Number(draft.estimateMinutes) }),
    dependencyIds: [],
    status: 'todo',
  });
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, error: issueMessage(parsed.error) };
}

export function buildQuickStudyInput(
  draft: QuickStudyDraft,
  timezone: string,
  now: Date,
): ParseResult<CreateStudySessionRequest> {
  const parsed = createStudySessionRequestSchema.safeParse({
    topic: draft.topic.trim(),
    durationMinutes: Number(draft.durationMinutes),
    startedAt: now.toISOString(),
    timezone,
  });
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, error: issueMessage(parsed.error) };
}

/** Valida a captura rápida pelo mesmo contrato compartilhado da API. */
export function buildQuickObservationInput(
  draft: QuickObservationDraft,
  timezone: string,
  now: Date,
): ParseResult<CreatePersonalObservationRequest> {
  const parsed = createPersonalObservationRequestSchema.safeParse({
    kind: draft.kind,
    title: draft.title.trim(),
    content: draft.content.trim() === '' ? null : draft.content.trim(),
    observedAt: now.toISOString(),
    timezone,
    ...(draft.relatedTaskId === '' ? {} : { relatedTaskId: draft.relatedTaskId }),
    ...(draft.confidence.trim() === '' ? {} : { confidence: Number(draft.confidence) }),
  });
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, error: issueMessage(parsed.error) };
}
