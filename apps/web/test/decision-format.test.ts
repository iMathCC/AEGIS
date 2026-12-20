import { describe, expect, it } from 'vitest';
import {
  buildAlertsQuery,
  comparisonFromValue,
  EMPTY_ALERT_FILTERS,
  formatCents,
  formatDuration,
  formatNumber,
  formatPercent,
  formatPriority,
  INSUFFICIENT_DATA,
  versionForMutation,
} from '@/features/decision/format';

describe('filtros de alertas de decisão', () => {
  it('omite filtros vazios e envia somente parâmetros preenchidos', () => {
    expect(buildAlertsQuery(EMPTY_ALERT_FILTERS)).toEqual({});
    expect(
      buildAlertsQuery({
        severity: 'attention',
        area: ' finance ',
        state: 'open',
        comparison: 'week',
        from: '2026-11-16',
        to: '2026-11-22',
      }),
    ).toEqual({
      severity: 'attention',
      area: 'finance',
      state: 'open',
      comparison: 'week',
      from: '2026-11-16',
      to: '2026-11-22',
    });
  });

  it('descarta período incompleto para não gerar consulta inválida', () => {
    const query = buildAlertsQuery({ ...EMPTY_ALERT_FILTERS, from: '2026-11-16' });
    expect(query).toEqual({});
    expect(buildAlertsQuery(EMPTY_ALERT_FILTERS, 'alert:next')).toEqual({ cursor: 'alert:next' });
  });

  it('aceita apenas comparações declaradas no contrato', () => {
    expect(comparisonFromValue('month')).toBe('month');
    expect(comparisonFromValue('year')).toBeUndefined();
  });
});

describe('formatação honesta de valores de decisão', () => {
  it('usa versão 1 para alerta sem versão persistida', () => {
    expect(versionForMutation(null)).toBe(1);
    expect(versionForMutation(7)).toBe(7);
  });

  it('não transforma null em zero', () => {
    expect(formatNumber(null)).toBe(INSUFFICIENT_DATA);
    expect(formatPercent(null)).toBe(INSUFFICIENT_DATA);
    expect(formatCents(null)).toBe(INSUFFICIENT_DATA);
    expect(formatDuration(null)).toBe(INSUFFICIENT_DATA);
    expect(formatPriority(null)).toBe(INSUFFICIENT_DATA);
  });

  it('formata valores observados com unidade', () => {
    expect(formatNumber(12)).toBe('12');
    expect(formatPercent(0.8)).toBe('80%');
    expect(formatDuration(90)).toBe('90 min');
    expect(formatCents(20000)).toContain('200,00');
    expect(formatPriority(3)).toBe('3 de 5');
  });
});
