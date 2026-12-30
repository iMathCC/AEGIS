/**
 * Metas por período e plano de leitura: regras puras, determinísticas e explicáveis.
 * Projeção linear pelo ritmo do período; nenhuma estimativa usa IA.
 */
export const PROGRESS_ALGORITHM = 'progress-v1';
/** Dias decorridos antes de projetar; antes disso seria ruído. */
export const PROGRESS_MIN_DAYS = 7;

export type TargetStatus = 'met' | 'missed' | 'early' | 'above' | 'on' | 'near' | 'below';

export interface PeriodRange {
  readonly from: string;
  readonly to: string;
}

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

export function quarterOf(month: string): string {
  return `${month.slice(0, 4)}-T${Math.ceil(Number(month.slice(5, 7)) / 3)}`;
}

/** Intervalo de um mês (AAAA-MM) ou trimestre (AAAA-Tn). */
export function periodRange(period: string): PeriodRange {
  const year = Number(period.slice(0, 4));
  const quarter = period[5] === 'T';
  const first = quarter ? (Number(period[6]) - 1) * 3 : Number(period.slice(5, 7)) - 1;
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return {
    from: iso(Date.UTC(year, first, 1)),
    to: iso(Date.UTC(year, first + (quarter ? 3 : 1), 0)),
  };
}

export interface TargetOutlook {
  readonly projected: number | null;
  readonly status: TargetStatus;
  readonly remaining: number | null;
  /** Dias que ainda restam, contando hoje. */
  readonly daysLeft: number;
}

export function targetOutlook(
  value: number,
  target: number,
  range: PeriodRange,
  today: string,
): TargetOutlook {
  const total = daysBetween(range.from, range.to) + 1;
  if (today > range.to) {
    const status = value >= target ? 'met' : 'missed';
    return { projected: null, status, remaining: null, daysLeft: 0 };
  }
  const elapsed = Math.max(0, daysBetween(range.from, today) + 1);
  const daysLeft = today < range.from ? total : total - elapsed + 1;
  if (value >= target) return { projected: null, status: 'met', remaining: null, daysLeft };
  const remaining = target - value;
  if (elapsed < PROGRESS_MIN_DAYS) {
    return { projected: null, status: 'early', remaining, daysLeft };
  }
  const projected = (value / elapsed) * total;
  return { projected, status: paceStatus(projected / target), remaining, daysLeft };
}

function paceStatus(ratio: number): TargetStatus {
  if (ratio >= 1.1) return 'above';
  if (ratio >= 1) return 'on';
  return ratio >= 0.95 ? 'near' : 'below';
}

/**
 * Projeção do ano: quanto do plano já deveria estar pronto hoje, contra o que está. Sem plano,
 * usa os dias do ano. Nula nas quatro primeiras semanas ou fora do ano corrente.
 */
export function projectBooks(
  done: number,
  quarterTargets: readonly number[],
  year: string,
  today: string,
): number | null {
  if (today.slice(0, 4) !== year || daysBetween(`${year}-01-01`, today) < 28) return null;
  const total = quarterTargets.reduce((sum, value) => sum + value, 0);
  let expected = 0;
  let whole = total;
  if (total === 0) {
    expected = daysBetween(`${year}-01-01`, today) + 1;
    whole = daysBetween(`${year}-01-01`, `${year}-12-31`) + 1;
  } else {
    quarterTargets.forEach((target, index) => {
      const range = periodRange(`${year}-T${index + 1}`);
      const days = daysBetween(range.from, range.to) + 1;
      const elapsed = Math.min(days, Math.max(0, daysBetween(range.from, today) + 1));
      expected += (target * elapsed) / days;
    });
  }
  return expected === 0 ? null : (done / expected) * whole;
}
