/**
 * Painéis de treino e saúde: agregações determinísticas e explicáveis sobre registros
 * observados. Sem causalidade, sem diagnóstico e sem prescrição.
 */
export const INSIGHTS_VERSION = 'training-health-insights-v1';

export interface SessionLike {
  readonly date: string;
  readonly durationMinutes: number;
  readonly volume: number | null;
  readonly distanceMeters: number | null;
}

export interface ObservationLike {
  readonly date: string;
  readonly value: number;
}

function toDate(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

export function shift(date: string, days: number): string {
  const d = toDate(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Segunda-feira da semana (ISO) que contém a data. */
export function weekStartOf(date: string): string {
  const weekday = toDate(date).getUTCDay(); // 0 = domingo
  return shift(date, -((weekday + 6) % 7));
}

export interface WeekBucket {
  readonly weekStart: string;
  readonly sessions: number;
  readonly minutes: number;
  readonly volume: number;
  readonly distanceMeters: number;
  readonly activeDays: number;
}

/** As `weeks` últimas semanas (a mais antiga primeiro), incluindo a corrente e as vazias. */
export function weeklyBuckets(
  sessions: readonly SessionLike[],
  today: string,
  weeks = 8,
): WeekBucket[] {
  const current = weekStartOf(today);
  const starts = Array.from({ length: weeks }, (_, i) => shift(current, -7 * (weeks - 1 - i)));
  return starts.map((weekStart) => {
    const end = shift(weekStart, 6);
    const inWeek = sessions.filter((s) => s.date >= weekStart && s.date <= end);
    return {
      weekStart,
      sessions: inWeek.length,
      minutes: inWeek.reduce((sum, s) => sum + s.durationMinutes, 0),
      volume: inWeek.reduce((sum, s) => sum + (s.volume ?? 0), 0),
      distanceMeters: inWeek.reduce((sum, s) => sum + (s.distanceMeters ?? 0), 0),
      activeDays: new Set(inWeek.map((s) => s.date)).size,
    };
  });
}

/**
 * Semanas consecutivas com ao menos uma sessão, terminando na semana corrente. Se a semana
 * corrente ainda está vazia, a sequência continua contando a partir da anterior (a semana
 * ainda não acabou), em vez de zerar no domingo à noite.
 */
export function weekStreak(buckets: readonly WeekBucket[]): number {
  let index = buckets.length - 1;
  if ((buckets[index]?.sessions ?? 0) === 0) index -= 1;
  let streak = 0;
  while (index >= 0 && (buckets[index]?.sessions ?? 0) > 0) {
    streak += 1;
    index -= 1;
  }
  return streak;
}

export interface Trend {
  readonly direction: 'up' | 'down' | 'flat';
  readonly recentAverage: number;
  readonly previousAverage: number;
  readonly delta: number;
}

const MIN_POINTS = 3;

/**
 * Compara a média dos últimos 7 dias com a dos 7 anteriores. Só devolve algo com pelo menos
 * 3 registros em cada janela; senão é `null` (desconhecido, nunca um palpite).
 * `flatBand` é a variação relativa tratada como estável.
 */
export function compareWindows(
  observations: readonly ObservationLike[],
  today: string,
  flatBand = 0.02,
): Trend | null {
  const recentFrom = shift(today, -6);
  const previousFrom = shift(today, -13);
  const recent = observations.filter((o) => o.date >= recentFrom && o.date <= today);
  const previous = observations.filter((o) => o.date >= previousFrom && o.date < recentFrom);
  if (recent.length < MIN_POINTS || previous.length < MIN_POINTS) return null;
  const mean = (rows: readonly ObservationLike[]) =>
    rows.reduce((sum, row) => sum + row.value, 0) / rows.length;
  const recentAverage = mean(recent);
  const previousAverage = mean(previous);
  const delta = recentAverage - previousAverage;
  const relative = previousAverage === 0 ? 0 : Math.abs(delta) / Math.abs(previousAverage);
  return {
    direction: relative <= flatBand ? 'flat' : delta > 0 ? 'up' : 'down',
    recentAverage,
    previousAverage,
    delta,
  };
}

/** Quantos dos últimos `days` dias (incluindo hoje) têm ao menos um registro. */
export function checkInDays(dates: readonly string[], today: string, days = 7): number {
  const from = shift(today, -(days - 1));
  return new Set(dates.filter((d) => d >= from && d <= today)).size;
}

/** Último valor por dia (se houver vários no mesmo dia), em ordem cronológica. */
export function dailySeries(observations: readonly ObservationLike[]): ObservationLike[] {
  const byDate = new Map<string, number>();
  for (const o of [...observations].sort((a, b) => a.date.localeCompare(b.date))) {
    byDate.set(o.date, o.value);
  }
  return [...byDate].map(([date, value]) => ({ date, value }));
}
