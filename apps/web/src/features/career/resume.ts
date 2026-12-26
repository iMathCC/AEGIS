import { shift } from '@/features/insights/insights';

/**
 * Diário de conquistas: agrupamento e texto para currículo, sempre com as palavras do usuário.
 * Nada é inventado nem "melhorado": o texto exportado é o que foi escrito.
 */
export const CAREER_RESUME_VERSION = 'career-resume-v1';

export interface AchievementLike {
  readonly id: string;
  readonly kind: 'executed' | 'confirmed_result';
  readonly title: string;
  readonly content: string | null;
  readonly localDate: string;
  readonly valueNum: number | null;
  readonly unit: string | null;
}

const decimal = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

/** "30 %" / "12 pessoas"; sem número não há impacto (a unidade sozinha não vale). */
export function impactText(valueNum: number | null, unit: string | null): string | null {
  if (valueNum === null) return null;
  const value = decimal.format(valueNum);
  const trimmed = unit?.trim() ?? '';
  return trimmed === '' ? value : `${value} ${trimmed}`;
}

export function monthYear(localDate: string): string {
  return `${localDate.slice(5, 7)}/${localDate.slice(0, 4)}`;
}

/** Mais recentes primeiro; empate de data pelo id para ordem estável. */
export function sortAchievements<T extends AchievementLike>(items: readonly T[]): T[] {
  return [...items].sort(
    (a, b) => b.localDate.localeCompare(a.localDate) || b.id.localeCompare(a.id),
  );
}

export function groupByYear<T extends AchievementLike>(items: readonly T[]): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const item of sortAchievements(items)) {
    const year = item.localDate.slice(0, 4);
    groups.set(year, [...(groups.get(year) ?? []), item]);
  }
  return [...groups];
}

export interface ResumeOptions {
  /** Ano inicial (inclusive); vazio = tudo. */
  readonly fromYear?: number;
  /** Só resultados confirmados (com evidência), sem as realizações não confirmadas. */
  readonly confirmedOnly?: boolean;
}

/** Texto em marcadores, pronto para colar: "- Título (mm/aaaa): resultado — impacto". */
export function buildResumeText(
  items: readonly AchievementLike[],
  options: ResumeOptions = {},
): string {
  const selected = sortAchievements(items).filter(
    (item) =>
      (options.fromYear === undefined || Number(item.localDate.slice(0, 4)) >= options.fromYear) &&
      (options.confirmedOnly !== true || item.kind === 'confirmed_result'),
  );
  return selected
    .map((item) => {
      const detail = (item.content ?? '')
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '')
        .join(' ');
      const impact = impactText(item.valueNum, item.unit);
      const parts = [`- ${item.title.trim()} (${monthYear(item.localDate)})`];
      if (detail !== '') parts[0] += `: ${detail}`;
      if (impact !== null) parts.push(`impacto: ${impact}`);
      return parts.join(' — ');
    })
    .join('\n');
}

/** Dias desde a última conquista; `null` quando não há nenhuma (não é "zero dias"). */
export function daysSinceLast(items: readonly AchievementLike[], today: string): number | null {
  const last = sortAchievements(items)[0]?.localDate;
  if (last === undefined) return null;
  let days = 0;
  let cursor = last;
  while (cursor < today && days < 36500) {
    cursor = shift(cursor, 1);
    days += 1;
  }
  return days;
}
