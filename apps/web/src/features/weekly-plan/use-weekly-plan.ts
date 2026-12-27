import { startTransition, useCallback, useEffect, useState } from 'react';
import type { SaveWeeklyPlanRequest, WeeklyPlanDto } from '@personal-os/shared';
import { ApiError, weeklyPlanApi } from '@/lib/api';

export interface WeeklyPlanState {
  readonly status: 'loading' | 'ready' | 'error';
  readonly data: WeeklyPlanDto | null;
  readonly error: string | null;
  readonly reload: () => void;
}

export function weeklyPlanError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'CONFLICT') {
      return 'O plano mudou em outro lugar. Recarregue a semana e refaça a escolha.';
    }
    return error.message;
  }
  return 'Não foi possível concluir a operação.';
}

/** Carrega uma semana (`undefined` = semana corrente do fuso da conta). */
export function useWeeklyPlan(weekStart?: string): WeeklyPlanState {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [data, setData] = useState<WeeklyPlanDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((value) => value + 1), []);

  /* eslint-disable react-hooks/set-state-in-effect -- carregamento assíncrono */
  useEffect(() => {
    const controller = new AbortController();
    setStatus('loading');
    setError(null);
    void weeklyPlanApi
      .get(weekStart, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        startTransition(() => {
          setData(result);
          setStatus('ready');
        });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(weeklyPlanError(cause));
        setStatus('error');
      });
    return () => controller.abort();
  }, [weekStart, attempt]);
  /* eslint-enable react-hooks/set-state-in-effect */

  return { status, data, error, reload };
}

export function saveWeeklyPlan(
  input: SaveWeeklyPlanRequest,
  ifMatch: number | undefined,
): Promise<WeeklyPlanDto> {
  return weeklyPlanApi.save(input, crypto.randomUUID(), ifMatch);
}
