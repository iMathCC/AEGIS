import { ApiError, lifeApi } from '@/lib/api';
import { failureMessage, formatMinutes } from '@/features/life/shared-helpers';
import { formatHealthValue, HEALTH_DEFS } from './health-metrics';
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

/** Registro do mesmo dia que já existe com outro valor. */
export interface CurrentRecord {
  readonly id: string;
  readonly version: number;
  readonly description: string;
}

export type SaveOutcome =
  | { readonly status: 'saved' }
  | { readonly status: 'duplicate' }
  | { readonly status: 'different'; readonly current: CurrentRecord }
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
    if (cause instanceof ApiError && cause.status === 409) {
      return explainConflict(entry, metrics).catch((error: unknown) => ({
        status: 'failed',
        message: failureMessage(error),
      }));
    }
    return { status: 'failed', message: failureMessage(cause) };
  }
}

/**
 * O 409 só diz que a anotação já foi importada um dia. Compara com o registro ativo: a versão
 * corrigida perde o identificador externo, então a nota (treino) ou a métrica (saúde) a identifica.
 */
async function explainConflict(
  entry: NotebookEntry,
  metrics: ReadonlyMap<string, string>,
): Promise<SaveOutcome> {
  const day = { from: entry.date, to: entry.date };
  const externalId = externalIdFor(entry);
  if (entry.kind === 'health') {
    const metricId = metrics.get(entry.key);
    const { items } = await lifeApi.list('health_observations', day);
    const candidates = items.filter((item) => item.metricId === metricId);
    if (candidates.some((item) => item.value === entry.value)) return { status: 'duplicate' };
    const found =
      candidates.find((item) => item.externalId === externalId) ??
      candidates.find((item) => item.correctsId !== null);
    if (found !== undefined) {
      const description = formatHealthValue(entry.key, found.value);
      return {
        status: 'different',
        current: { id: found.id, version: found.version, description },
      };
    }
  } else {
    const { items } = await lifeApi.list('training_sessions', day);
    const note = entry.note.slice(0, 1000);
    const found = items.find((item) => item.externalId === externalId || item.note === note);
    if (found?.durationMinutes === entry.durationMinutes) return { status: 'duplicate' };
    if (found !== undefined) {
      const description = formatMinutes(found.durationMinutes);
      return {
        status: 'different',
        current: { id: found.id, version: found.version, description },
      };
    }
  }
  return {
    status: 'failed',
    message: 'esta anotação já foi importada, mas o registro foi arquivado ou alterado depois.',
  };
}

/** Troca o valor já registrado pelo do caderno; a versão anterior fica no histórico. */
export async function replaceEntry(
  entry: NotebookEntry,
  current: CurrentRecord,
  idempotencyKey: string,
): Promise<SaveOutcome> {
  try {
    if (entry.kind === 'health') {
      const { value, note } = observationBody(entry, '');
      const change = { value, note };
      await lifeApi.correct(
        'health_observations',
        current.id,
        change,
        idempotencyKey,
        current.version,
      );
    } else {
      if (entry.durationMinutes === null)
        return { status: 'failed', message: 'Informe a duração em minutos.' };
      const { durationMinutes, volume, distanceMeters, intensity, note } = trainingBody({
        ...entry,
        durationMinutes: entry.durationMinutes,
      });
      const change = { durationMinutes, volume, distanceMeters, intensity, note };
      await lifeApi.correct(
        'training_sessions',
        current.id,
        change,
        idempotencyKey,
        current.version,
      );
    }
    return { status: 'saved' };
  } catch (cause) {
    return { status: 'failed', message: failureMessage(cause) };
  }
}
