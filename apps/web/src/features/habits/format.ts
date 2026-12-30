import type { HabitDayStateDto, HabitMonthItemDto } from '@personal-os/shared';

export const DAY_LABEL: Record<HabitDayStateDto, string> = {
  done: 'Feito',
  missed: 'Falta',
  excused: 'Folga justificada',
  rest: 'Folga',
  pending: 'Pendente',
  open: 'Hoje, sem resposta',
  upcoming: 'Por vir',
  inactive: 'Fora do período',
};

export const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'] as const;

export const MONTH_NAMES = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
] as const;

export function formatNumber(value: number): string {
  return value.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
}

export function formatScore(value: number | null): string {
  return value === null
    ? '—'
    : value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

export function monthLabel(month: string): string {
  const label = new Intl.DateTimeFormat('pt-BR', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${month}-01T00:00:00.000Z`));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function dayLabel(date: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00.000Z`));
}

export function shiftMonth(month: string, by: number): string {
  const [year, mon] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, mon - 1 + by, 1)).toISOString().slice(0, 7);
}

/** Descrição do mês de um hábito para quem não vê a grade colorida. */
export function describeHabitMonth(habit: Pick<HabitMonthItemDto, 'name' | 'days'>): string {
  const daysIn = (state: HabitDayStateDto) =>
    habit.days.filter((day) => day.state === state).map((day) => Number(day.date.slice(8)));
  const parts = [`${daysIn('done').length} feitos`];
  const missed = daysIn('missed');
  if (missed.length > 0) parts.push(`${missed.length} faltas (dias ${missed.join(', ')})`);
  const pending = daysIn('pending');
  if (pending.length > 0) parts.push(`${pending.length} pendentes (dias ${pending.join(', ')})`);
  const rest = daysIn('rest').length + daysIn('excused').length;
  if (rest > 0) parts.push(`${rest} folgas`);
  return `${habit.name}: ${parts.join('; ')}.`;
}
