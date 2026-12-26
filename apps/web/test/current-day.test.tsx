// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDefaultPeriod } from '../src/features/life/shared-helpers';
import { useCurrentDay } from '../src/lib/use-current-day';

/** 23:59 de 31/12 em São Paulo; em UTC já é 01/01. */
const LAST_MINUTE = '2027-01-01T02:59:00.000Z';

describe('dia corrente', () => {
  beforeEach(() => {
    vi.stubEnv('TZ', 'America/Sao_Paulo');
    vi.useFakeTimers({ now: new Date(LAST_MINUTE) });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('vira à meia-noite do fuso da conta com a tela aberta', () => {
    const { result } = renderHook(() => useCurrentDay('America/Sao_Paulo'));
    expect(result.current).toBe('2026-12-31');
    act(() => vi.advanceTimersByTime(2 * 60_000));
    expect(result.current).toBe('2027-01-01');
  });

  it('atualiza ao voltar para a aba, mesmo com o relógio parado em segundo plano', () => {
    const { result } = renderHook(() => useCurrentDay('America/Sao_Paulo'));
    vi.setSystemTime(new Date('2027-01-03T12:00:00.000Z'));
    expect(result.current).toBe('2026-12-31');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(result.current).toBe('2027-01-03');
  });

  it('período padrão termina hoje no fuso local e acompanha a virada do dia', () => {
    const { result } = renderHook(() => useDefaultPeriod());
    expect(result.current[0]).toEqual({ from: '2026-10-03', to: '2026-12-31' });
    act(() => vi.advanceTimersByTime(2 * 60_000));
    expect(result.current[0]).toEqual({ from: '2026-10-04', to: '2027-01-01' });
  });

  it('período escolhido não muda sozinho', () => {
    const { result } = renderHook(() => useDefaultPeriod());
    const chosen = { from: '2026-12-01', to: '2026-12-31' };
    act(() => result.current[1](chosen));
    act(() => vi.advanceTimersByTime(2 * 60_000));
    expect(result.current[0]).toEqual(chosen);
  });
});
