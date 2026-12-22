import { ApiError, lifeApi } from '@/lib/api';
import { failureMessage } from '@/features/life/shared-helpers';
import { HEALTH_DEFS } from './health-metrics';
import type { HealthEntry, NotebookEntry, TrainingEntry } from './parse';

/** Hash estável (djb2) só para compor o identificador de deduplicação. */
export function stableHash(text: string): string {
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) hash = ((hash << 5) + hash + text.charCodeAt(i)) >>> 0;
  return hash.toString(36);
}

/**
 * Identificador determinístico: importar de novo a mesma anotação no mesmo dia não duplica.
 * Para saúde a chave é por métrica+dia (um valor por dia); para treino, pelo conteúdo.
 */
export function externalIdFor(entry: NotebookEntry): string {
  if (entry.kind === 'health') return `nb:h:${entry.date}:${entry.key}`;
  return `nb:t:${entry.date}:${stableHash(`${entry.activityType}|${entry.sourceText}`)}`;
}

export function trainingBody(entry: TrainingEntry & { durationMinutes: number }) {
  return {
    activityType: entry.activityType,
    date: entry.date,
    durationMinutes: entry.durationMinutes,
    volume: entry.volume,
    distanceMeters: entry.distanceMeters,
    intensity: entry.intensity,
    note: entry.note.slice(0, 1000),
    externalId: externalIdFor(entry),
  };
}

export function observationBody(entry: HealthEntry, metricId: string) {
  return {
    metricId,
    date: entry.date,
    value: entry.value,
    note: `Caderno: ${entry.sourceText}`.slice(0, 1000),
    externalId: externalIdFor(entry),
  };
}

/** Entrada pronta para gravar? Treino exige duração; saúde exige valor inteiro positivo. */
export function isSavable(entry: NotebookEntry): boolean {
  if (entry.kind === 'training') {
    return (
      entry.durationMinutes !== null && entry.durationMinutes >= 1 && entry.durationMinutes <= 1440
    );
  }
  return Number.isInteger(entry.value) && entry.value > 0;
}

export type SaveOutcome =
  | { readonly status: 'saved' }
  | { readonly status: 'duplicate' }
  | { readonly status: 'failed'; readonly message: string };

const ALL_TIME = { from: '1970-01-01', to: '2999-12-31' } as const;

/** Garante as métricas padrão e devolve `chave → id`. */
export async function ensureHealthMetrics(
  keys: readonly string[],
  signal?: AbortSignal,
): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  let cursor: string | undefined;
  for (let page = 0; page < 20; page += 1) {
    const result = await lifeApi.list('health_metrics', ALL_TIME, cursor, signal);
    for (const metric of result.items) found.set(metric.key, metric.id);
    if (result.nextCursor === undefined) break;
    cursor = result.nextCursor;
  }
  for (const key of keys) {
    if (found.has(key)) continue;
    const def = HEALTH_DEFS[key as keyof typeof HEALTH_DEFS];
    if (def === undefined) continue;
    const created = await lifeApi.create(
      'health_metrics',
      {
        key: def.key,
        label: def.label,
        unit: def.unit,
        valueKind: def.valueKind,
        externalId: `default:health:${def.key}`,
      },
      crypto.randomUUID(),
    );
    found.set(def.key, created.id);
  }
  return found;
}

export async function saveEntry(
  entry: NotebookEntry,
  metrics: ReadonlyMap<string, string>,
  idempotencyKey: string,
): Promise<SaveOutcome> {
  try {
    if (entry.kind === 'training') {
      if (!isSavable(entry) || entry.durationMinutes === null)
        return { status: 'failed', message: 'Informe a duração em minutos.' };
      await lifeApi.create(
        'training_sessions',
        trainingBody({ ...entry, durationMinutes: entry.durationMinutes }),
        idempotencyKey,
      );
    } else {
      const metricId = metrics.get(entry.key);
      if (metricId === undefined) return { status: 'failed', message: 'Métrica indisponível.' };
      await lifeApi.create('health_observations', observationBody(entry, metricId), idempotencyKey);
    }
    return { status: 'saved' };
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 409) return { status: 'duplicate' };
    return { status: 'failed', message: failureMessage(cause) };
  }
}
