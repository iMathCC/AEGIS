/**
 * Tracker diário de hábitos: regras puras, determinísticas e explicáveis.
 * Datas são locais (AAAA-MM-DD); nenhuma estimativa usa IA.
 */
export const HABIT_MONTH_ALGORITHM = 'habit-month-v1';

/** Dias seguintes em que um dia sem resposta ainda é "pendente"; depois conta como falta. */
export const HABIT_PENDING_DAYS = 2;
/** Folgas justificadas permitidas por mês, somando todos os hábitos. */
export const HABIT_EXCUSED_PER_MONTH = 2;
/** Último dia do mês seguinte em que o mês anterior ainda aceita correção. */
export const HABIT_CLOSE_DAY = 5;
/** Dias exigidos já respondidos, por hábito, antes de projetar o fechamento. */
export const HABIT_PROJECTION_MIN_DAYS = 7;

export type HabitLogState = 'done' | 'missed' | 'excused';
export type HabitDayState =
  'done' | 'missed' | 'excused' | 'rest' | 'pending' | 'open' | 'upcoming' | 'inactive';

export interface HabitRule {
  readonly effectiveFrom: string;
  readonly weight: number;
  /** Dias de folga fixa: 0 = domingo … 6 = sábado. */
  readonly restDays: readonly number[];
}

export interface HabitSpan {
  readonly startDate: string;
  readonly endDate: string | null;
}

export function addLocalDays(date: string, days: number): string {
  const base = new Date(`${date}T00:00:00.000Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export function monthDays(month: string): string[] {
  const [year, mon] = month.split('-').map(Number) as [number, number];
  const count = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

function nextMonth(month: string): string {
  return addLocalDays(`${month}-28`, 4).slice(0, 7);
}

/** O mês aceita registro e correção até o dia 5 do mês seguinte. */
export function isHabitMonthOpen(month: string, today: string): boolean {
  return today <= `${nextMonth(month)}-${String(HABIT_CLOSE_DAY).padStart(2, '0')}`;
}

/** Regra em vigor no mês: a mais recente que já começou; antes dela, a primeira que existir. */
export function habitRuleFor<T extends HabitRule>(
  rules: readonly T[],
  month: string,
): T | undefined {
  const sorted = [...rules].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  return sorted.filter((rule) => rule.effectiveFrom <= month).at(-1) ?? sorted[0];
}

/** Datas de referência calculadas uma vez: o ano inteiro são milhares de dias por consulta. */
export interface HabitClock {
  readonly today: string;
  readonly pendingFrom: string;
}

export function habitClock(today: string): HabitClock {
  return { today, pendingFrom: addLocalDays(today, -HABIT_PENDING_DAYS) };
}

export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00.000Z`).getUTCDay();
}

/** `log` é a resposta do dia, manual ou automática; ela vale mais que a folga fixa. */
export function habitDayState(
  date: string,
  weekday: number,
  clock: HabitClock,
  span: HabitSpan,
  restDays: readonly number[],
  log: HabitLogState | undefined,
): HabitDayState {
  if (date < span.startDate || (span.endDate !== null && date > span.endDate)) return 'inactive';
  if (log !== undefined) return log;
  if (restDays.includes(weekday)) return 'rest';
  if (date > clock.today) return 'upcoming';
  if (date === clock.today) return 'open';
  return date >= clock.pendingFrom ? 'pending' : 'missed';
}

export interface HabitTally {
  readonly weight: number;
  readonly done: number;
  readonly missed: number;
  /** Dias exigidos ainda sem resposta: hoje, pendentes e futuros. */
  readonly remaining: number;
}

export function tallyHabit(weight: number, states: readonly HabitDayState[]): HabitTally {
  const count = (...wanted: HabitDayState[]) => states.filter((s) => wanted.includes(s)).length;
  return {
    weight,
    done: count('done'),
    missed: count('missed'),
    remaining: count('pending', 'open', 'upcoming'),
  };
}

const round1 = (value: number) => Math.round(value * 10 + 1e-9) / 10;

/** Nota de 0 a 10 do hábito: cumpridos ÷ exigidos já respondidos. Sem resposta, não há nota. */
export function habitScore(tally: HabitTally): number | null {
  const due = tally.done + tally.missed;
  return due === 0 ? null : round1((tally.done / due) * 10);
}

function weightedMean(items: ReadonlyArray<{ weight: number; value: number }>): number | null {
  const total = items.reduce((sum, item) => sum + item.weight, 0);
  if (total === 0) return null;
  return items.reduce((sum, item) => sum + item.weight * item.value, 0) / total;
}

export interface HabitMonthScore {
  /** Nota até agora. */
  readonly score: number | null;
  /** Nota se todos os dias restantes forem cumpridos. */
  readonly best: number | null;
  /** Faixa provável do fechamento; nula enquanto o ritmo não é confiável ou sem dias restantes. */
  readonly projected: { readonly low: number; readonly high: number } | null;
}

export function habitMonthScore(tallies: readonly HabitTally[]): HabitMonthScore {
  const answered = tallies.filter((t) => t.done + t.missed > 0);
  const active = tallies.filter((t) => t.done + t.missed + t.remaining > 0);
  const mean = weightedMean(
    answered.map((t) => ({ weight: t.weight, value: t.done / (t.done + t.missed) })),
  );
  const total = (t: HabitTally) => t.done + t.missed + t.remaining;
  const best = weightedMean(
    active.map((t) => ({ weight: t.weight, value: (t.done + t.remaining) / total(t) })),
  );
  const toScore = (value: number | null) => (value === null ? null : round1(value * 10));
  return {
    score: toScore(mean),
    best: toScore(best),
    projected: projectRange(active, best),
  };
}

/**
 * Mantém o ritmo de cada hábito nos dias restantes. A largura é de um desvio-padrão, tratando
 * cada dia como sorteio independente; a taxa do desvio é suavizada (+1/+2) para que um começo
 * perfeito não finja certeza.
 */
function projectRange(
  active: readonly HabitTally[],
  best: number | null,
): HabitMonthScore['projected'] {
  if (best === null || active.every((t) => t.remaining === 0)) return null;
  if (active.some((t) => t.done + t.missed < HABIT_PROJECTION_MIN_DAYS)) return null;
  const weights = active.reduce((sum, t) => sum + t.weight, 0);
  let center = 0;
  let variance = 0;
  let worst = 0;
  for (const t of active) {
    const due = t.done + t.missed;
    const total = due + t.remaining;
    const share = t.weight / weights;
    const smooth = (t.done + 1) / (due + 2);
    center += (share * (t.done + (t.done / due) * t.remaining)) / total;
    worst += (share * t.done) / total;
    variance += (share / total) ** 2 * t.remaining * smooth * (1 - smooth);
  }
  const deviation = Math.sqrt(variance);
  return {
    low: round1(Math.max(worst, center - deviation) * 10),
    high: round1(Math.min(best, center + deviation) * 10),
  };
}
