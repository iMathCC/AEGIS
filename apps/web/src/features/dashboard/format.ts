const LOCALE = 'pt-BR';
const FALLBACK_TIMEZONE = 'America/Sao_Paulo';

function safeTimezone(timezone: string): string {
  try {
    new Intl.DateTimeFormat(LOCALE, { timeZone: timezone }).format(new Date(0));
    return timezone;
  } catch {
    return FALLBACK_TIMEZONE;
  }
}

/** Data local "AAAA-MM-DD" por extenso; quem chama já a obteve no fuso da conta. */
export function formatDay(day: string): string {
  const value = new Intl.DateTimeFormat(LOCALE, {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date(`${day}T12:00:00.000Z`));
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function formatClock(instant: string, timezone: string): string {
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone: safeTimezone(timezone),
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(instant));
}
