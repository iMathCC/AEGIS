import { describe, expect, it } from 'vitest';
import { localDateIn, observedAtForLocalDate } from '../src/features/career/time';

describe('observedAtForLocalDate', () => {
  it.each([
    ['America/Sao_Paulo', '2026-12-22'],
    ['UTC', '2026-12-22'],
    ['Pacific/Kiritimati', '2026-12-22'],
    ['Pacific/Pago_Pago', '2026-12-22'],
    ['Asia/Kolkata', '2027-01-01'],
    ['America/Sao_Paulo', '2024-02-29'],
  ])('o instante cai no dia local pedido em %s (%s)', (tz, date) => {
    const iso = observedAtForLocalDate(date, tz);
    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(localDateIn(new Date(iso), tz)).toBe(date);
  });
});
