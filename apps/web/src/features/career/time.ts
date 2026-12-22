/** Data local (AAAA-MM-DD) de um instante em um fuso IANA. */
export function localDateIn(instant: Date, timezone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

/**
 * Instante (ISO) cujo dia local no fuso informado é exatamente `date`. Usa o meio-dia UTC
 * e desloca de 1 em 1 hora até a data local bater (cobre fusos de -12 a +14).
 */
export function observedAtForLocalDate(date: string, timezone: string): string {
  const noon = Date.parse(`${date}T12:00:00.000Z`);
  for (let shiftHours = 0; shiftHours <= 24; shiftHours += 1) {
    for (const sign of [1, -1]) {
      const candidate = new Date(noon + sign * shiftHours * 3_600_000);
      if (localDateIn(candidate, timezone) === date) return candidate.toISOString();
    }
  }
  return new Date(noon).toISOString();
}
