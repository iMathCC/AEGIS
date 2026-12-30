import { shift } from '@/features/insights/insights';

/**
 * Estante de leitura: progresso, ritmo e previsão calculados só com sessões registradas.
 * Sem página informada não há progresso inventado; sem ritmo confiável não há previsão.
 */
export const READING_SHELF_VERSION = 'reading-shelf-v1';

export type ReadingStatus = 'planned' | 'reading' | 'finished' | 'paused';

export interface MaterialLike {
  readonly id: string;
  readonly status: ReadingStatus;
  readonly totalPages: number | null;
  /** Páginas lidas fora do AEGIS: somam na posição, não no ritmo. */
  readonly pagesBefore?: number;
}

export interface ReadingSessionLike {
  readonly materialId: string;
  readonly date: string;
  readonly minutes: number | null;
  readonly pagesRead: number | null;
}

export interface MaterialProgress {
  readonly pagesRead: number;
  /** 0–1, truncado em 1; `null` sem total de páginas (progresso desconhecido). */
  readonly ratio: number | null;
  readonly sessions: number;
  readonly minutes: number;
  readonly lastDate: string | null;
  /** Páginas registradas passaram do total: sinaliza dado inconsistente em vez de esconder. */
  readonly overTotal: boolean;
}

export function materialProgress(
  material: MaterialLike,
  sessions: readonly ReadingSessionLike[],
): MaterialProgress {
  const own = sessions.filter((s) => s.materialId === material.id);
  const pagesRead =
    (material.pagesBefore ?? 0) + own.reduce((sum, s) => sum + (s.pagesRead ?? 0), 0);
  const dates = own.map((s) => s.date).sort();
  return {
    pagesRead,
    ratio: material.totalPages === null ? null : Math.min(1, pagesRead / material.totalPages),
    sessions: own.length,
    minutes: own.reduce((sum, s) => sum + (s.minutes ?? 0), 0),
    lastDate: dates[dates.length - 1] ?? null,
    overTotal: material.totalPages !== null && pagesRead > material.totalPages,
  };
}

/** Terminou pelas páginas mas ainda não está marcado como concluído? */
export function suggestsFinished(material: MaterialLike, progress: MaterialProgress): boolean {
  return (
    material.status !== 'finished' &&
    material.totalPages !== null &&
    progress.pagesRead >= material.totalPages
  );
}

export interface Pace {
  readonly pagesPerDay: number;
  readonly pagesPerWeek: number;
  readonly sessions: number;
}

const PACE_WINDOW_DAYS = 28;
const MIN_PACE_SESSIONS = 3;

/** Ritmo médio nos últimos 28 dias, só com 3+ sessões com páginas; senão `null`. */
export function readingPace(sessions: readonly ReadingSessionLike[], today: string): Pace | null {
  const from = shift(today, -(PACE_WINDOW_DAYS - 1));
  const usable = sessions.filter(
    (s) => s.date >= from && s.date <= today && s.pagesRead !== null && s.pagesRead > 0,
  );
  if (usable.length < MIN_PACE_SESSIONS) return null;
  const pages = usable.reduce((sum, s) => sum + (s.pagesRead ?? 0), 0);
  const pagesPerDay = pages / PACE_WINDOW_DAYS;
  return { pagesPerDay, pagesPerWeek: pagesPerDay * 7, sessions: usable.length };
}

/** Data estimada de término no ritmo atual; `null` sem ritmo, sem total ou já concluído. */
export function estimatedFinish(
  material: MaterialLike,
  progress: MaterialProgress,
  pace: Pace | null,
  today: string,
): string | null {
  if (pace === null || material.totalPages === null || material.status !== 'reading') return null;
  const remaining = material.totalPages - progress.pagesRead;
  if (remaining <= 0 || pace.pagesPerDay <= 0) return null;
  const days = Math.ceil(remaining / pace.pagesPerDay);
  return days > 3650 ? null : shift(today, days);
}

/** Estante em ordem útil: lendo (mais recente primeiro), planejado, pausado e concluído. */
export function orderShelf<T extends MaterialLike>(
  materials: readonly T[],
  progressOf: (material: T) => MaterialProgress,
): T[] {
  const rank: Record<ReadingStatus, number> = { reading: 0, planned: 1, paused: 2, finished: 3 };
  return [...materials].sort((a, b) => {
    const byStatus = rank[a.status] - rank[b.status];
    if (byStatus !== 0) return byStatus;
    return (progressOf(b).lastDate ?? '').localeCompare(progressOf(a).lastDate ?? '');
  });
}
