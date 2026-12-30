import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  INSUFFICIENT_DATA,
  buildPerformanceQuery,
  comparisonFromValue,
  formatCents,
  formatChange,
  formatConfidence,
  formatPercent,
  formatPeriod,
  formatValue,
  isWarningStatus,
  observedPointCount,
  performanceQueryKey,
  periodDays,
  reviewKindFromValue,
} from '@/features/performance/format';
import {
  arrayToLines,
  formatDate,
  formatMinutes,
  linesToArray,
  statusLabel,
} from '@/features/planning/format';
import { failureMessage, hasNextCursor, idempotencyKeyFor } from '@/features/life/shared-helpers';
import { focusQuickCapture } from '@/lib/capture';
import { ApiError } from '@/lib/api';

describe('formatação de desempenho: ausência nunca vira zero', () => {
  it('null, NaN e Infinity mostram "dados insuficientes"', () => {
    for (const fn of [formatValue, formatCents, formatPercent, formatChange, formatConfidence]) {
      expect(fn(null)).toBe(INSUFFICIENT_DATA);
      expect(fn(Number.NaN)).toBe(INSUFFICIENT_DATA);
      expect(fn(Number.POSITIVE_INFINITY)).toBe(INSUFFICIENT_DATA);
    }
  });

  it('zero real é zero (não é ausência)', () => {
    expect(formatValue(0, 'min')).toBe('0 min');
    expect(formatPercent(0)).toBe('0%');
    expect(formatChange(0)).toBe('0%');
  });

  it('formata no padrão pt-BR', () => {
    expect(formatValue(1234.567)).toBe('1.234,57');
    expect(formatValue(5, '')).toBe('5');
    expect(formatPercent(0.256)).toBe('25,6%');
    expect(formatChange(12.34)).toBe('12,3%');
    expect(formatCents(123456).replace(/\s/g, ' ')).toBe('R$ 1.234,56');
    expect(formatCents(-50).replace(/\s/g, ' ')).toBe('-R$ 0,50');
  });

  it('dias do período são inclusivos e inválidos viram 0', () => {
    expect(periodDays({ from: '2026-12-01', to: '2026-12-01' })).toBe(1);
    expect(periodDays({ from: '2026-12-01', to: '2026-12-07' })).toBe(7);
    expect(periodDays({ from: '2026-02-27', to: '2026-03-02' })).toBe(4);
    expect(periodDays({ from: '2026-12-07', to: '2026-12-01' })).toBe(0);
    expect(periodDays({ from: 'x', to: '2026-12-01' })).toBe(0);
    expect(formatPeriod({ from: '2026-12-01', to: '2026-12-07' })).toBe('2026-12-01 a 2026-12-07');
  });

  it('seleção de consulta só envia datas quando as duas existem', () => {
    const base = { comparison: 'week' as const, from: '', to: '', reviewKind: 'monthly' as const };
    expect(buildPerformanceQuery(base)).toEqual({ reviewKind: 'monthly', comparison: 'week' });
    expect(buildPerformanceQuery({ ...base, from: '2026-12-01' })).not.toHaveProperty('from');
    expect(
      buildPerformanceQuery({
        ...base,
        comparison: undefined,
        from: '2026-12-01',
        to: '2026-12-07',
      }),
    ).toEqual({ reviewKind: 'monthly', from: '2026-12-01', to: '2026-12-07' });
    expect(performanceQueryKey(base)).toBe('monthly|week||');
    expect(comparisonFromValue('quarter')).toBe('quarter');
    expect(comparisonFromValue('hack')).toBeUndefined();
    expect(reviewKindFromValue('quarterly')).toBe('quarterly');
    expect(reviewKindFromValue('qualquer')).toBe('monthly');
  });

  it('conta só pontos observados e sinaliza indisponível', () => {
    const indicator = { points: [{ value: 1 }, { value: null }, { value: 0 }] } as never;
    expect(observedPointCount(indicator)).toBe(2);
    expect(isWarningStatus('unavailable')).toBe(true);
    expect(isWarningStatus('observed')).toBe(false);
  });
});

describe('formatação de planejamento', () => {
  it('minutos', () => {
    expect(formatMinutes(null)).toBe('sem estimativa');
    expect(formatMinutes(undefined)).toBe('sem estimativa');
    expect(formatMinutes(0)).toBe('0 min');
    expect(formatMinutes(45)).toBe('45 min');
    expect(formatMinutes(120)).toBe('2 h');
    expect(formatMinutes(135)).toBe('2 h 15 min');
  });

  it('datas locais não mudam de dia por fuso', () => {
    expect(formatDate('2026-12-22')).toBe('22/12/2026');
    expect(formatDate('2026-01-01')).toBe('01/01/2026');
    expect(formatDate(null)).toBe('—');
    expect(formatDate('')).toBe('—');
  });

  it('rótulos de status e linhas', () => {
    expect(statusLabel('active')).toBe('Ativo');
    expect(statusLabel('desconhecido')).toBe('desconhecido');
    expect(linesToArray('  a \n\n b\n  \nc')).toEqual(['a', 'b', 'c']);
    expect(arrayToLines(['a', 'b'])).toBe('a\nb');
  });
});

describe('auxiliares de vida', () => {
  it('mensagens de falha não vazam objetos arbitrários', () => {
    expect(failureMessage(new ApiError(409, 'CONFLICT', 'Versão antiga.'))).toBe('Versão antiga.');
    expect(failureMessage(new ApiError(500, 'INTERNAL', 'x'))).toContain('não grava em dobro');
    expect(failureMessage(new Error('boom'))).toBe('boom');
    expect(failureMessage({ secret: 'token' })).toBe('Não foi possível concluir a operação.');
  });

  it('a chave de idempotência da mesma tentativa é reutilizada', () => {
    expect(idempotencyKeyFor('k1', () => 'novo')).toBe('k1');
    expect(idempotencyKeyFor(null, () => 'novo')).toBe('novo');
  });

  it('cursor ausente não é navegável', () => {
    expect(hasNextCursor(null)).toBe(false);
    expect(hasNextCursor({ items: [], hasMore: false })).toBe(false);
    expect(hasNextCursor({ items: [], hasMore: true, nextCursor: 'c' })).toBe(true);
  });
});

describe('captura rápida', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('foca o campo assim que ele existe e tenta de novo até lá', () => {
    vi.useFakeTimers();
    const doc: { activeElement: unknown; querySelector: () => unknown } = {
      activeElement: null,
      querySelector: () => (present ? input : null),
    };
    const input = { scrollIntoView: vi.fn(), focus: vi.fn(() => void (doc.activeElement = input)) };
    let present = false;
    vi.stubGlobal('document', doc);
    vi.stubGlobal('window', { setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms) });
    focusQuickCapture(1000);
    expect(input.focus).not.toHaveBeenCalled();
    present = true;
    vi.advanceTimersByTime(150);
    expect(input.focus).toHaveBeenCalledTimes(1);
    expect(input.scrollIntoView).toHaveBeenCalled();
    // A troca de tela levou o foco embora: recupera uma vez e para.
    doc.activeElement = null;
    vi.advanceTimersByTime(100);
    expect(input.focus).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(2000);
    expect(input.focus).toHaveBeenCalledTimes(2);
  });

  it('desiste sem erro quando o campo nunca aparece', () => {
    vi.useFakeTimers();
    vi.stubGlobal('document', { querySelector: () => null });
    vi.stubGlobal('window', { setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms) });
    expect(() => {
      focusQuickCapture(500);
      vi.advanceTimersByTime(2000);
    }).not.toThrow();
  });
});
